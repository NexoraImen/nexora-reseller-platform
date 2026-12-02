import uuid
from unittest.mock import patch

import pytest
from rest_framework.test import APIClient

from core import telegram as tg
from core.db import tenant_context
from core.models import Customer, TelegramBot, User
from core.services import create_customer, create_reseller, post_wallet_adjustment

pytestmark = pytest.mark.django_db(transaction=True, databases=["default", "control", "migration"])
PASSWORD = "Local-Only-Test!56xQ9"
PLAN_ID = "f6064afb-9547-438c-8ced-6359356cf230"
PLAN_CATALOG = [
    {
        "id": PLAN_ID,
        "title": "(1x) 30GB-1M",
        "sell_price": 80000,
        "traffic_amount": 30,
        "full_period_text": "1 Months",
        "type": "Premium",
        "count_of_devices": 1,
    }
]


@pytest.fixture
def setup_phase4():
    admin = User(username="p4-admin", is_superuser=True, is_staff=True)
    admin.set_password(PASSWORD)
    admin.save(using="control")
    r0 = create_reseller(
        admin, {"name": "R0", "username": "r0-p4", "password": PASSWORD, "profile": "standard"}
    )
    r1 = create_reseller(
        admin, {"name": "R1", "username": "r1-p4", "password": PASSWORD, "profile": "standard"}
    )
    u0 = User.objects.using("control").get(reseller=r0)
    u1 = User.objects.using("control").get(reseller=r1)
    post_wallet_adjustment(
        admin, r0.id, direction="credit", amount=250000, reason="init", reference="p4-init"
    )
    return admin, (r0, r1), (u0, u1)


def client_for(user):
    c = APIClient()
    c.force_login(user)
    return c


def test_plan_policies_enforce_reseller_pricing_and_enabled_flags(setup_phase4):
    admin, (r0, r1), (u0, u1) = setup_phase4
    admin_client = client_for(admin)
    c0 = client_for(u0)

    with (
        patch("core.services.cx.is_configured", return_value=True),
        patch("core.services.cx.get_enabled_plans", return_value=PLAN_CATALOG),
        patch("core.views.cx.is_configured", return_value=True),
        patch("core.services.cx.get_balance", return_value={"is_blocked_by_unpaid_invoice": False}),
    ):
        # Reseller cannot update plan policies
        assert (
            c0.put(f"/api/v1/admin/resellers/{r0.id}/plan-policies", {"plans": []}, format="json").status_code
            == 403
        )

        # Admin assigns custom wholesale price (95,000 IRT) and retail price (125,000 IRT)
        saved = admin_client.put(
            f"/api/v1/admin/resellers/{r0.id}/plan-policies",
            {
                "plans": [
                    {
                        "plan_id": PLAN_ID,
                        "enabled": True,
                        "reseller_price_toman": 95000,
                        "retail_price_toman": 125000,
                        "custom_title": "پلن اختصاصی R0",
                    }
                ]
            },
            format="json",
        )
        assert saved.status_code == 200
        assert saved.json()["data"][0]["reseller_price_toman"] == 95000

        # Purchase debits custom 95,000 IRT wholesale rate instead of upstream 80,000
        with patch(
            "core.services.cx.create_client",
            return_value={
                "outcome": "succeeded",
                "status_code": 200,
                "data": {"client_id": str(uuid.uuid4()), "text_to_copy": "ok"},
                "message": "ok",
            },
        ):
            ord_res = c0.post(
                "/api/v1/orders",
                {
                    "operation": "create_client",
                    "plan_id": PLAN_ID,
                    "idempotency_key": "p4-price-check",
                    "customer_name": "Customer Price",
                    "vpn_password": "12345",
                },
                format="json",
            )
            assert ord_res.status_code == 201
            assert ord_res.json()["data"]["order"]["amount_toman"] == 95000
            assert ord_res.json()["data"]["order"]["plan_title"] == "پلن اختصاصی R0"

        # Now admin disables the plan for r0 -> reseller sees 0 plans and purchase is blocked
        admin_client.put(
            f"/api/v1/admin/resellers/{r0.id}/plan-policies",
            {
                "plans": [
                    {
                        "plan_id": PLAN_ID,
                        "enabled": False,
                        "reseller_price_toman": 95000,
                        "retail_price_toman": 125000,
                    }
                ]
            },
            format="json",
        )
        assert c0.get("/api/v1/plans").json()["data"] == []
        blocked = c0.post(
            "/api/v1/orders",
            {
                "operation": "create_client",
                "plan_id": PLAN_ID,
                "idempotency_key": "p4-disabled-check",
                "customer_name": "Disabled",
                "vpn_password": "12345",
            },
            format="json",
        )
        assert blocked.status_code == 400


def test_telegram_bot_encryption_webhook_security_dedup_and_commands(setup_phase4):
    admin, (r0, _), (u0, u1) = setup_phase4
    c0 = client_for(u0)
    c1 = client_for(u1)
    admin_client = client_for(admin)
    anon = APIClient()

    fake_token = "123456:FAKE-BOT-TOKEN-NEVER-EXPOSED-9876"

    # Connect bot via mocked getMe -> encrypted at rest, plaintext never leaked in GET or audit
    with patch(
        "core.services.tg.get_me",
        return_value=(True, {"id": 999111, "username": "nexora_demo_bot", "first_name": "Nexora Demo"}, ""),
    ):
        cfg = c0.put(
            "/api/v1/bot",
            {
                "bot_token": fake_token,
                "welcome_message": "سلام به ربات R0!",
                "support_username": "@support_r0",
            },
            format="json",
        )
        assert cfg.status_code == 200
        body = cfg.json()["data"]
        assert body["bot"]["status"] == "active"
        assert body["bot"]["bot_username"] == "nexora_demo_bot"
        assert body["bot"]["support_username"] == "support_r0"
        assert fake_token not in str(cfg.json())
        secret = body["webhook_secret"]
        bot_id = body["bot"]["id"]

    # Token is encrypted on DB row and never returned by GET /api/v1/bot
    db_bot = TelegramBot.objects.using("control").get(pk=bot_id)
    assert fake_token not in db_bot.encrypted_token
    assert tg.decrypt_token(db_bot.encrypted_token) == fake_token
    get_res = c0.get("/api/v1/bot").json()["data"]
    assert fake_token not in str(get_res)
    assert c1.get("/api/v1/bot").json()["data"]["bot"]["status"] == "unconfigured"

    # Webhook security: wrong secret -> 403
    bad = anon.post(
        f"/api/v1/telegram/webhook/{bot_id}",
        {"update_id": 1, "message": {"chat": {"id": 555}, "from": {"id": 555}, "text": "/start"}},
        format="json",
        HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN="wrong-secret",
    )
    assert bad.status_code == 403

    # Link a customer with telegram_id=555 to r0 and test /start, /plans, /status, /support + replay dedup
    with tenant_context(r0.id):
        cust = create_customer(u0, {"name": "TG User", "telegram_id": "555"})
    Customer.objects.using("control").filter(pk=cust.id).update(connectix_client_id=str(uuid.uuid4()))

    sent_replies: list[tuple[int, str]] = []

    def fake_send(token, chat_id, text):
        sent_replies.append((chat_id, text))
        return True, {"message_id": len(sent_replies)}, ""

    with (
        patch("core.services.tg.send_message", side_effect=fake_send),
        patch("core.services.cx.get_enabled_plans", return_value=PLAN_CATALOG),
        patch(
            "core.services.cx.show_client",
            return_value={
                "username": "tg_vpn_user",
                "is_active": True,
                "is_expired": False,
                "active_plan": {"title": "30GB VIP", "used_traffic": 3.2},
            },
        ),
    ):
        for uid, text in [(101, "/start"), (102, "/plans"), (103, "/status"), (104, "/support")]:
            resp = anon.post(
                f"/api/v1/telegram/webhook/{bot_id}",
                {"update_id": uid, "message": {"chat": {"id": 555}, "from": {"id": 555}, "text": text}},
                format="json",
                HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
            )
            assert resp.status_code == 200
            assert resp.json().get("duplicate") is not True

        # Duplicate update_id=101 must NOT send a duplicate reply
        dup = anon.post(
            f"/api/v1/telegram/webhook/{bot_id}",
            {"update_id": 101, "message": {"chat": {"id": 555}, "from": {"id": 555}, "text": "/start"}},
            format="json",
            HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
        )
        assert dup.status_code == 200
        assert dup.json()["duplicate"] is True

    assert len(sent_replies) == 4
    assert "سلام به ربات R0!" in sent_replies[0][1]
    assert "80,000 تومان" in sent_replies[1][1]
    assert "tg_vpn_user" in sent_replies[2][1]
    assert "@support_r0" in sent_replies[3][1]

    # Admin disables bot -> webhook returns 404
    assert (
        admin_client.post(
            f"/api/v1/admin/resellers/{r0.id}/bot/status", {"status": "disabled"}, format="json"
        ).status_code
        == 200
    )
    assert (
        anon.post(
            f"/api/v1/telegram/webhook/{bot_id}",
            {"update_id": 105, "message": {"chat": {"id": 555}, "text": "/start"}},
            format="json",
            HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
        ).status_code
        == 404
    )
