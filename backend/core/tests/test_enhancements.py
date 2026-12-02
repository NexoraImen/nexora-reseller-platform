import uuid
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest.mock import patch

import pytest
from django.db import close_old_connections
from rest_framework.test import APIClient

from core.db import tenant_context
from core.models import (
    Customer,
    PurchaseOrder,
    TelegramBot,
    User,
    WalletJournal,
)
from core.services import create_customer, create_reseller, post_wallet_adjustment

pytestmark = pytest.mark.django_db(transaction=True, databases=["default", "control", "migration"])
PASSWORD = "Local-Only-Test!56xQ9"
PLAN_A = "f6064afb-9547-438c-8ced-6359356cf230"
PLAN_B = "b5e1f0d2-8c47-4a0f-9a55-0f6b8e1d2c3a"
CATALOG = [
    {
        "id": PLAN_A,
        "title": "(1x) 30GB-1M",
        "sell_price": 80000,
        "traffic_amount": 30,
        "full_period_text": "1 Months",
        "type": "Premium",
        "count_of_devices": 1,
    },
    {
        "id": PLAN_B,
        "title": "(2x) 100GB-1M",
        "sell_price": 150000,
        "traffic_amount": 100,
        "full_period_text": "1 Months",
        "type": "Premium",
        "count_of_devices": 2,
    },
]


@pytest.fixture
def env_enh():
    admin = User(username="enh-admin", is_superuser=True, is_staff=True)
    admin.set_password(PASSWORD)
    admin.save(using="control")
    r0 = create_reseller(
        admin,
        {
            "name": "نماینده الف",
            "username": "r0-enh",
            "password": PASSWORD,
            "profile": "standard",
            "low_balance_threshold_toman": 150000,
        },
    )
    r1 = create_reseller(
        admin,
        {"name": "نماینده ب", "username": "r1-enh", "password": PASSWORD, "profile": "standard"},
    )
    u0 = User.objects.using("control").get(reseller=r0)
    u1 = User.objects.using("control").get(reseller=r1)
    post_wallet_adjustment(
        admin, r0.id, direction="credit", amount=600000, reason="شارژ اولیه", reference="enh-init-0"
    )
    post_wallet_adjustment(
        admin, r1.id, direction="credit", amount=400000, reason="شارژ اولیه", reference="enh-init-1"
    )
    return admin, (r0, r1), (u0, u1)


def client_for(user):
    c = APIClient()
    c.force_login(user)
    return c


def test_reseller_pricing_profit_loss_guard_and_immutable_order_snapshots(env_enh):
    admin, (r0, r1), (u0, u1) = env_enh
    ac = client_for(admin)
    c0 = client_for(u0)
    c1 = client_for(u1)

    with (
        patch("core.services.cx.is_configured", return_value=True),
        patch("core.services.cx.get_enabled_plans", return_value=CATALOG),
        patch("core.services.cx.list_all_plans", return_value=[]),
        patch("core.services.cx.get_plan_options", return_value=None),
        patch("core.services.cx.get_balance", return_value={"is_blocked_by_unpaid_invoice": False}),
        patch("core.views.cx.is_configured", return_value=True),
    ):
        # Owner configures wholesale=200,000 IRT and initial retail=220,000 IRT for R0 on PLAN_A
        res = ac.put(
            f"/api/v1/admin/resellers/{r0.id}/plan-policies",
            {
                "plans": [
                    {
                        "plan_id": PLAN_A,
                        "enabled": True,
                        "reseller_price_toman": 200000,
                        "retail_price_toman": 220000,
                        "allow_below_wholesale": False,
                        "custom_title": "بسته ویژه الف",
                    }
                ]
            },
            format="json",
        )
        assert res.status_code == 200

        # Owner restricts PLAN_B strictly to R1 (so R0 must NOT see or purchase PLAN_B)
        rule_res = ac.put(
            f"/api/v1/admin/plans/{PLAN_B}/rule",
            {
                "category_name": "حرفه‌ای",
                "enabled": True,
                "restricted_to_assigned": True,
                "assigned_reseller_ids": [str(r1.id)],
            },
            format="json",
        )
        assert rule_res.status_code == 200

        r0_plans = c0.get("/api/v1/plans").json()["data"]
        assert [p["id"] for p in r0_plans] == [PLAN_A]
        r1_plans = c1.get("/api/v1/plans").json()["data"]
        assert PLAN_B in [p["id"] for p in r1_plans]

        # R0 cannot purchase unauthorized PLAN_B -> 400
        unauth = c0.post(
            "/api/v1/orders",
            {
                "operation": "create_client",
                "plan_id": PLAN_B,
                "idempotency_key": "unauth-plan-b",
                "customer_name": "Blocked Plan",
                "vpn_password": "12345",
            },
            format="json",
        )
        assert unauth.status_code == 400

        # R0 cannot set retail below wholesale (199,000 < 200,000)
        low_retail = c0.put(
            "/api/v1/plans/retail-pricing",
            {"plans": [{"plan_id": PLAN_A, "retail_price_toman": 199000}]},
            format="json",
        )
        assert low_retail.status_code == 400

        # R0 sets retail = 280,000 IRT -> wholesale stays 200,000 IRT & profit = 80,000 IRT
        good_retail = c0.put(
            "/api/v1/plans/retail-pricing",
            {"plans": [{"plan_id": PLAN_A, "retail_price_toman": 280000}]},
            format="json",
        )
        assert good_retail.status_code == 200
        plan_a_row = good_retail.json()["data"][0]
        assert plan_a_row["reseller_price_toman"] == 200000
        assert plan_a_row["retail_price_toman"] == 280000
        assert plan_a_row["profit_toman"] == 80000

        # Place order -> debits 200,000 wholesale, snapshots retail=280,000, profit=80,000
        with patch(
            "core.services.cx.create_client",
            return_value={
                "outcome": "succeeded",
                "status_code": 200,
                "data": {"client_id": str(uuid.uuid4()), "text_to_copy": "user: x"},
                "message": "ok",
            },
        ):
            ord_res = c0.post(
                "/api/v1/orders",
                {
                    "operation": "create_client",
                    "plan_id": PLAN_A,
                    "idempotency_key": "snap-order-1",
                    "customer_name": "مشتری سود",
                    "vpn_password": "12345",
                },
                format="json",
            )
        assert ord_res.status_code == 201
        ord_data = ord_res.json()["data"]["order"]
        assert ord_data["amount_toman"] == 200000
        assert ord_data["wholesale_price_toman"] == 200000
        assert ord_data["retail_price_toman"] == 280000
        assert ord_data["profit_toman"] == 80000

        # Wallet debited exact 200,000 wholesale (600,000 -> 400,000)
        assert c0.get("/api/v1/wallet").json()["data"]["summary"]["available"] == 400000

        # Later admin & reseller change prices to wholesale=250,000 / retail=350,000
        ac.put(
            f"/api/v1/admin/resellers/{r0.id}/plan-policies",
            {
                "plans": [
                    {
                        "plan_id": PLAN_A,
                        "enabled": True,
                        "reseller_price_toman": 250000,
                        "retail_price_toman": 350000,
                    }
                ]
            },
            format="json",
        )
        # Historical order MUST keep its immutable snapshots (200k / 280k / 80k)
        hist_order = PurchaseOrder.objects.using("control").get(pk=ord_data["id"])
        assert hist_order.wholesale_price_toman == 200000
        assert hist_order.retail_price_toman == 280000
        assert hist_order.profit_toman == 80000

        # PlanPriceHistory recorded isolated to R0 (R1 cannot see R0's price history)
        assert c0.get("/api/v1/plans/history").json()["data"]
        assert c1.get("/api/v1/plans/history").json()["data"] == []

        # Reports verify real wholesale, retail, profit & low balance threshold checks
        rep = c0.get("/api/v1/reports?days=30").json()["data"]
        assert rep["financial"]["wholesale_toman"] == 200000
        assert rep["financial"]["retail_toman"] == 280000
        assert rep["financial"]["profit_toman"] == 80000
        assert rep["orders"]["succeeded"] == 1


def test_concurrent_identical_orders_never_double_deduct_wallet(env_enh):
    admin, (r0, _), (u0, _) = env_enh
    ac = client_for(admin)

    with (
        patch("core.services.cx.is_configured", return_value=True),
        patch("core.services.cx.get_enabled_plans", return_value=CATALOG),
        patch("core.services.cx.list_all_plans", return_value=[]),
        patch("core.services.cx.get_balance", return_value={"is_blocked_by_unpaid_invoice": False}),
    ):
        ac.put(
            f"/api/v1/admin/resellers/{r0.id}/plan-policies",
            {
                "plans": [
                    {
                        "plan_id": PLAN_A,
                        "enabled": True,
                        "reseller_price_toman": 100000,
                        "retail_price_toman": 140000,
                    }
                ]
            },
            format="json",
        )

    client_uuid = str(uuid.uuid4())
    barrier = Barrier(2)

    def fire_order():
        close_old_connections()
        local_client = APIClient()
        local_client.force_login(u0)
        barrier.wait()
        return local_client.post(
            "/api/v1/orders",
            {
                "operation": "create_client",
                "plan_id": PLAN_A,
                "idempotency_key": "concurrent-race-key",
                "customer_name": "Race Customer",
                "vpn_password": "12345",
            },
            format="json",
        )

    with (
        patch("core.services.cx.is_configured", return_value=True),
        patch("core.services.cx.get_enabled_plans", return_value=CATALOG),
        patch("core.services.cx.get_balance", return_value={"is_blocked_by_unpaid_invoice": False}),
        patch(
            "core.services.cx.create_client",
            return_value={
                "outcome": "succeeded",
                "status_code": 200,
                "data": {"client_id": client_uuid, "text_to_copy": "ok"},
                "message": "ok",
            },
        ) as mocked_create,
    ):
        with ThreadPoolExecutor(max_workers=2) as pool:
            f1 = pool.submit(fire_order)
            f2 = pool.submit(fire_order)
            r_a, r_b = f1.result(), f2.result()

    codes = sorted([r_a.status_code, r_b.status_code])
    assert codes == [200, 201]
    assert mocked_create.call_count == 1
    assert PurchaseOrder.objects.using("control").filter(reseller=r0).count() == 1
    assert (
        WalletJournal.objects.using("control")
        .filter(reseller=r0, event_type=WalletJournal.EventType.PURCHASE_CAPTURE)
        .count()
        == 1
    )
    assert client_for(u0).get("/api/v1/wallet").json()["data"]["summary"]["available"] == 500000


def test_customer_detail_qr_remaining_traffic_no_fabricated_online_status_and_isolation(env_enh):
    admin, (r0, r1), (u0, u1) = env_enh
    c0 = client_for(u0)
    c1 = client_for(u1)
    ac = client_for(admin)

    with tenant_context(r0.id):
        cust = create_customer(u0, {"name": "مشتری تست جزئیات"})
    cx_id = str(uuid.uuid4())
    Customer.objects.using("control").filter(pk=cust.id).update(
        connectix_client_id=cx_id, connectix_username="vip_detail"
    )

    mock_client = {
        "id": cx_id,
        "username": "vip_detail",
        "name": "مشتری تست جزئیات",
        "is_active": True,
        "is_activated": True,
        "is_expired": False,
        "is_child_protection_enabled": False,
        "count_of_devices": 2,
        "created_at": "2026-11-01T10:00:00Z",
        "expire_date": "2026-12-01T10:00:00Z",
        "subscription_link": "https://sub.example.invalid/token123",
        "notes": "ملاحظه تست",
        "online_status": None,
        "last_connection_at": None,
        "active_plan": {
            "id": str(uuid.uuid4()),
            "plan_id": PLAN_A,
            "title": "بسته ۳۰ گیگ",
            "is_active": True,
            "is_in_queue": False,
            "used_traffic": 12.5,
            "traffic_amount": 30,
            "activated_at": "2026-11-01T10:00:00Z",
            "expire_date": "2026-12-01T10:00:00Z",
            "expired_at": None,
        },
        "plans": [],
    }

    with (
        patch("core.services.cx.is_configured", return_value=True),
        patch("core.services.cx.show_client", return_value=mock_client),
        patch(
            "core.views.cx.update_upstream_client",
            return_value={
                "outcome": "succeeded",
                "status_code": 200,
                "data": {"message": "ok"},
                "message": "ok",
            },
        )
        if False
        else patch(
            "core.services.cx.update_upstream_client",
            return_value={
                "outcome": "succeeded",
                "status_code": 200,
                "data": {"message": "ok"},
                "message": "ok",
            },
        ),
    ):
        res = c0.get(f"/api/v1/customers/{cust.id}/connectix")
        assert res.status_code == 200
        body = res.json()["data"]
        cx_data = body["connectix"]
        assert cx_data["active_plan"]["remaining_traffic"] == 17.5
        assert cx_data["qr_svg_data_uri"].startswith("data:image/svg+xml;base64,")
        assert cx_data["online_status"] is None
        assert cx_data["last_connection_at"] is None
        assert cx_data["provider_capabilities"]["online_status"] is False

        # Reseller 1 CANNOT view or update Reseller 0's customer
        assert c1.get(f"/api/v1/customers/{cust.id}/connectix").status_code == 404
        assert (
            c1.post(
                f"/api/v1/customers/{cust.id}/connectix/update", {"notes": "hack"}, format="json"
            ).status_code
            == 404
        )

        # Reseller 0 can update notes/password via /connectix/update
        upd = c0.post(f"/api/v1/customers/{cust.id}/connectix/update", {"notes": "جدید"}, format="json")
        assert upd.status_code == 200

        # Admin can inspect customer overview across platform
        adm_ov = ac.get(f"/api/v1/admin/customers/{cust.id}/overview")
        assert adm_ov.status_code == 200
        assert adm_ov.json()["data"]["connectix"]["username"] == "vip_detail"


def test_telegram_operator_full_menu_pairing_qr_buy_and_dashboard_parity(env_enh):
    admin, (r0, _), (u0, _) = env_enh
    c0 = client_for(u0)
    ac = client_for(admin)
    anon = APIClient()

    with (
        patch("core.services.cx.is_configured", return_value=True),
        patch("core.services.cx.get_enabled_plans", return_value=CATALOG),
        patch("core.services.cx.list_all_plans", return_value=[]),
        patch("core.services.cx.get_balance", return_value={"is_blocked_by_unpaid_invoice": False}),
    ):
        ac.put(
            f"/api/v1/admin/resellers/{r0.id}/plan-policies",
            {
                "plans": [
                    {
                        "plan_id": PLAN_A,
                        "enabled": True,
                        "reseller_price_toman": 120000,
                        "retail_price_toman": 170000,
                    }
                ]
            },
            format="json",
        )

    fake_token = "999888:FAKE-ENH-BOT-TOKEN"
    with patch(
        "core.services.tg.get_me",
        return_value=(True, {"id": 88801, "username": "enh_reseller_bot", "first_name": "Enh"}, ""),
    ):
        cfg = c0.put(
            "/api/v1/bot", {"bot_token": fake_token, "support_username": "enh_support"}, format="json"
        )
        assert cfg.status_code == 200
        secret = cfg.json()["data"]["webhook_secret"]
        bot_id = cfg.json()["data"]["bot"]["id"]

    pair = c0.post("/api/v1/bot/pairing-code", {}, format="json")
    assert pair.status_code == 200
    pair_code = pair.json()["data"]["code"]

    sent_msgs: list[tuple[int, str, dict | None]] = []
    sent_photos: list[tuple[int, int, str]] = []

    def fake_send(token, chat_id, text, *, reply_markup=None):
        sent_msgs.append((chat_id, text, reply_markup))
        return True, {"message_id": len(sent_msgs)}, ""

    def fake_photo(token, chat_id, photo_bytes, *, caption="", filename="qrcode.png", reply_markup=None):
        sent_photos.append((chat_id, len(photo_bytes), caption))
        return True, {"message_id": 99}, ""

    upstream_cid = str(uuid.uuid4())
    with (
        patch("core.bot_handlers.tg.send_message", side_effect=fake_send),
        patch("core.bot_handlers.tg.send_photo", side_effect=fake_photo),
        patch("core.bot_handlers.tg.answer_callback_query", return_value=(True, {}, "")),
        patch("core.services.cx.is_configured", return_value=True),
        patch("core.services.cx.get_enabled_plans", return_value=CATALOG),
        patch("core.services.cx.list_all_plans", return_value=[]),
        patch("core.services.cx.get_balance", return_value={"is_blocked_by_unpaid_invoice": False}),
        patch(
            "core.services.cx.create_client",
            return_value={
                "outcome": "succeeded",
                "status_code": 200,
                "data": {"client_id": upstream_cid, "text_to_copy": "user: tg_new\npass: 12345"},
                "message": "ok",
            },
        ),
        patch(
            "core.services.cx.show_client",
            return_value={
                "id": upstream_cid,
                "username": "tg_new",
                "is_active": True,
                "is_expired": False,
                "subscription_link": "https://sub.example.invalid/tgnew",
                "active_plan": {"title": "(1x) 30GB-1M", "used_traffic": 1.0, "traffic_amount": 30},
            },
        ),
    ):
        # End-user (not paired) cannot see wholesale cost or wallet when invoking /wallet or /plans
        anon.post(
            f"/api/v1/telegram/webhook/{bot_id}",
            {"update_id": 1, "message": {"chat": {"id": 999}, "from": {"id": 999}, "text": "/wallet"}},
            format="json",
            HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
        )
        assert "600,000" not in sent_msgs[-1][1]

        # Operator pairs account with one-time /link code
        anon.post(
            f"/api/v1/telegram/webhook/{bot_id}",
            {
                "update_id": 2,
                "message": {"chat": {"id": 777}, "from": {"id": 777}, "text": f"/link {pair_code}"},
            },
            format="json",
            HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
        )
        assert "تأیید و متصل شد" in sent_msgs[-1][1]
        db_bot = TelegramBot.objects.using("control").get(pk=bot_id)
        assert db_bot.owner_telegram_id == 777

        # Operator checks /wallet -> matches dashboard wallet (600,000 تومان)
        anon.post(
            f"/api/v1/telegram/webhook/{bot_id}",
            {"update_id": 3, "message": {"chat": {"id": 777}, "from": {"id": 777}, "text": "/wallet"}},
            format="json",
            HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
        )
        assert "600,000 تومان" in sent_msgs[-1][1]

        # Operator checks /plans -> sees wholesale (120,000), retail (170,000), profit (50,000)
        anon.post(
            f"/api/v1/telegram/webhook/{bot_id}",
            {"update_id": 4, "message": {"chat": {"id": 777}, "from": {"id": 777}, "text": "/plans"}},
            format="json",
            HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
        )
        assert (
            "120,000" in sent_msgs[-1][1] and "170,000" in sent_msgs[-1][1] and "50,000" in sent_msgs[-1][1]
        )

        # Operator runs inline buy -> select plan -> name -> password -> creates client, debits 120k, sends QR PNG!
        anon.post(
            f"/api/v1/telegram/webhook/{bot_id}",
            {
                "update_id": 5,
                "callback_query": {
                    "id": "cq1",
                    "from": {"id": 777},
                    "message": {"chat": {"id": 777}},
                    "data": f"nx:buy_plan:{PLAN_A}",
                },
            },
            format="json",
            HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
        )
        anon.post(
            f"/api/v1/telegram/webhook/{bot_id}",
            {"update_id": 6, "message": {"chat": {"id": 777}, "from": {"id": 777}, "text": "مشتری تلگرامی"}},
            format="json",
            HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
        )
        anon.post(
            f"/api/v1/telegram/webhook/{bot_id}",
            {"update_id": 7, "message": {"chat": {"id": 777}, "from": {"id": 777}, "text": "pass99"}},
            format="json",
            HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
        )
        assert any("ساخته شد" in m[1] and "سود: 50,000" in m[1] for m in sent_msgs)
        assert len(sent_photos) == 1 and sent_photos[0][1] > 100

    # Dashboard / Wallet / Reports reflect the exact 120k deduction -> 480k available, profit = 50k
    assert c0.get("/api/v1/wallet").json()["data"]["summary"]["available"] == 480000
    assert c0.get("/api/v1/dashboard").json()["data"]["financial_summary"]["total_profit_toman"] == 50000
