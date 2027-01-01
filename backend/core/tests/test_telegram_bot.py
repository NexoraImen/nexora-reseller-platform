"""Comprehensive adversarial & regression test suite for the Telegram Bot subsystem,
security hardening, concurrency, and v0.8+ remediation fixes."""

from __future__ import annotations

import json
import logging
import uuid
from datetime import timedelta
from unittest.mock import patch

import httpx
import pytest
from django.test import RequestFactory, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from core import services, sub_guard
from core import telegram as tg
from core.db import tenant_context
from core.models import (
    AuditLog,
    Customer,
    CustomerSubDevice,
    PurchaseOrder,
    TelegramBot,
    TelegramConversationState,
    User,
)
from core.services import (
    create_customer,
    create_reseller,
    post_wallet_adjustment,
    resolve_unknown_order,
)

pytestmark = pytest.mark.django_db(transaction=True, databases=["default", "control", "migration"])
PASSWORD = "Local-Only-Test!56xQ9"
PLAN_A = "f6064afb-9547-438c-8ced-6359356cf230"
PLAN_B = "b5e1f0d2-8c47-4a0f-9a55-0f6b8e1d2c3a"
CATALOG = [
    {
        "id": PLAN_A,
        "title": "(1x) 30GB-1M",
        "sell_price": 80000,
        "net_profit": 20000,
        "traffic_amount": 30,
        "full_period_text": "1 Months",
        "type": "Premium",
        "count_of_devices": 1,
    },
    {
        "id": PLAN_B,
        "title": "(2x) 100GB-1M",
        "sell_price": 150000,
        "net_profit": 35000,
        "traffic_amount": 100,
        "full_period_text": "1 Months",
        "type": "Premium",
        "count_of_devices": 2,
    },
]


def _client_for(user):
    c = APIClient()
    c.force_login(user)
    return c


def _assert_all_callbacks_within_64_bytes(reply_markup: dict | None):
    if not isinstance(reply_markup, dict):
        return
    for row in reply_markup.get("inline_keyboard") or []:
        for btn in row:
            cb = btn.get("callback_data")
            if cb is not None:
                raw = str(cb).encode("utf-8")
                assert 1 <= len(raw) <= 64, f"Telegram callback_data exceeded 64 bytes: {cb!r} ({len(raw)}B)"


@pytest.fixture
def bot_env():
    admin = User(username="tg-audit-admin", is_superuser=True, is_staff=True)
    admin.set_password(PASSWORD)
    admin.save(using="control")
    r0 = create_reseller(
        admin, {"name": "نماینده ربات الف", "username": "tg-r0", "password": PASSWORD, "profile": "standard"}
    )
    r1 = create_reseller(
        admin, {"name": "نماینده ربات ب", "username": "tg-r1", "password": PASSWORD, "profile": "standard"}
    )
    u0 = User.objects.using("control").get(reseller=r0)
    u1 = User.objects.using("control").get(reseller=r1)
    post_wallet_adjustment(
        admin, r0.id, direction="credit", amount=500000, reason="شارژ", reference="tg-init-0"
    )
    return admin, (r0, r1), (u0, u1)


def test_telegram_renewal_64byte_cap_two_step_confirmation_and_double_tap_protection(bot_env):
    admin, (r0, _), (u0, _) = bot_env
    c0 = _client_for(u0)
    anon = APIClient()

    fake_token = "555111:FAKE-RENEW-BOT-TOKEN-12345"
    with patch(
        "core.services.tg.get_me",
        return_value=(True, {"id": 555111, "username": "renew_bot", "first_name": "Renew"}, ""),
    ):
        cfg = c0.put("/api/v1/bot", {"bot_token": fake_token, "owner_telegram_id": 777}, format="json")
        assert cfg.status_code == 200
        secret = cfg.json()["data"]["webhook_secret"]
        bot_id = cfg.json()["data"]["bot"]["id"]

    with tenant_context(r0.id):
        cust = create_customer(u0, {"name": "مشتری تمدید"})
    cx_id = str(uuid.uuid4())
    Customer.objects.using("control").filter(pk=cust.id).update(
        connectix_client_id=cx_id, connectix_username="renew_user"
    )

    sent: list[tuple[int, str, dict | None]] = []

    def fake_send(token, chat_id, text, *, reply_markup=None):
        _assert_all_callbacks_within_64_bytes(reply_markup)
        sent.append((chat_id, text, reply_markup))
        return True, {"message_id": len(sent)}, ""

    with (
        patch("core.bot_handlers.tg.send_message", side_effect=fake_send),
        patch("core.bot_handlers.tg.send_photo", return_value=(True, {"message_id": 99}, "")),
        patch("core.bot_handlers.tg.answer_callback_query", return_value=(True, {}, "")),
        patch("core.bot_handlers.tg.edit_message_reply_markup", return_value=(True, {}, "")),
        patch("core.services.cx.is_configured", return_value=True),
        patch("core.services.cx.get_enabled_plans", return_value=CATALOG),
        patch("core.services.cx.get_balance", return_value={"is_blocked_by_unpaid_invoice": False}),
        patch(
            "core.services.cx.add_plan_to_client",
            return_value={"outcome": "succeeded", "status_code": 200, "data": {}, "message": "ok"},
        ) as mock_add_plan,
        patch(
            "core.bot_handlers.cx.show_client",
            return_value={
                "id": cx_id,
                "username": "renew_user",
                "is_active": True,
                "is_expired": False,
                "subscription_link": "https://sub.example.invalid/renew-tok",
            },
        ),
    ):
        # Step 1: Tap nx:renew:<cid> -> must emit <= 64 byte nx:rp:<plan_id> buttons
        r_pick = anon.post(
            f"/api/v1/telegram/webhook/{bot_id}",
            {
                "update_id": 10,
                "callback_query": {
                    "id": "cb1",
                    "from": {"id": 777},
                    "message": {"chat": {"id": 777}, "message_id": 1},
                    "data": f"nx:renew:{cust.id}",
                },
            },
            format="json",
            HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
        )
        assert r_pick.status_code == 200
        pick_markup = sent[-1][2]
        assert pick_markup is not None
        first_cb = pick_markup["inline_keyboard"][0][0]["callback_data"]
        assert first_cb == f"nx:rp:{PLAN_A}"
        assert len(first_cb.encode("utf-8")) <= 64

        # Step 2: Tap nx:rp:<plan_id> -> must show confirmation with compact nx:rc:<nonce>
        r_conf = anon.post(
            f"/api/v1/telegram/webhook/{bot_id}",
            {
                "update_id": 11,
                "callback_query": {
                    "id": "cb2",
                    "from": {"id": 777},
                    "message": {"chat": {"id": 777}, "message_id": 2},
                    "data": first_cb,
                },
            },
            format="json",
            HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
        )
        assert r_conf.status_code == 200
        assert mock_add_plan.call_count == 0  # Not charged yet!
        confirm_cb = sent[-1][2]["inline_keyboard"][0][0]["callback_data"]
        assert confirm_cb.startswith("nx:rc:")
        assert len(confirm_cb.encode("utf-8")) <= 64

        # Step 3: Tap confirm TWICE with DIFFERENT update_ids (double-tap attack!)
        for uid in (12, 13):
            r_exec = anon.post(
                f"/api/v1/telegram/webhook/{bot_id}",
                {
                    "update_id": uid,
                    "callback_query": {
                        "id": f"cb_{uid}",
                        "from": {"id": 777},
                        "message": {"chat": {"id": 777}, "message_id": 3},
                        "data": confirm_cb,
                    },
                },
                format="json",
                HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
            )
            assert r_exec.status_code == 200

        # MUST execute upstream add_plan_to_client ONCE and debit wallet ONCE
        assert mock_add_plan.call_count == 1
        assert PurchaseOrder.objects.using("control").filter(reseller=r0).count() == 1
        assert c0.get("/api/v1/wallet").json()["data"]["summary"]["available"] == 420000


def test_telegram_security_killswitch_edited_message_lockout_and_malformed_payloads(bot_env):
    admin, (r0, r1), (u0, _) = bot_env
    ac = _client_for(admin)
    c0 = _client_for(u0)
    anon = APIClient()

    fake_token = "666222:FAKE-SEC-BOT-TOKEN-99999"
    with patch(
        "core.services.tg.get_me",
        return_value=(True, {"id": 666222, "username": "sec_bot", "first_name": "Sec"}, ""),
    ):
        cfg = c0.put("/api/v1/bot", {"bot_token": fake_token}, format="json")
        assert cfg.status_code == 200
        secret = cfg.json()["data"]["webhook_secret"]
        bot_id = cfg.json()["data"]["bot"]["id"]

    # 1. Duplicate bot_id registration by another reseller is blocked (409)
    u1 = User.objects.using("control").get(reseller=r1)
    c1 = _client_for(u1)
    with patch(
        "core.services.tg.get_me",
        return_value=(True, {"id": 666222, "username": "sec_bot", "first_name": "Sec"}, ""),
    ):
        dup_bot = c1.put("/api/v1/bot", {"bot_token": fake_token}, format="json")
        assert dup_bot.status_code == 409

    # 2. Invalid support_username (CRLF / header injection) rejected at serializer
    bad_sup = c0.put("/api/v1/bot", {"support_username": "good\r\nX-Evil: 1"}, format="json")
    assert bad_sup.status_code == 400

    # 3. Malformed ui_config URL rejected
    bad_url = c0.put(
        "/api/v1/bot",
        {"ui_config": {"channel_url": "https://"}},
        format="json",
    )
    assert bad_url.status_code == 400

    # 4. Pairing code lockout after 5 wrong guesses + audit log on valid pairing
    pair = ac.post(f"/api/v1/admin/resellers/{r0.id}/bot/pairing-code", {}, format="json")
    assert pair.status_code == 200
    pair_code = pair.json()["data"]["code"]
    assert pair_code.startswith("NX-") and len(pair_code) >= 18

    sent: list[tuple[int, str]] = []
    with patch(
        "core.bot_handlers.tg.send_message",
        side_effect=lambda t, cid, txt, **kw: (sent.append((cid, txt)), (True, {}, ""))[1],
    ):
        for i in range(5):
            r = anon.post(
                f"/api/v1/telegram/webhook/{bot_id}",
                {
                    "update_id": 200 + i,
                    "message": {"chat": {"id": 9001}, "from": {"id": 9001}, "text": "/link WRONG"},
                },
                format="json",
                HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
            )
            assert r.status_code == 200
        assert "باطل شد" in sent[-1][1]

        # Even the previously valid code is now invalidated!
        r_late = anon.post(
            f"/api/v1/telegram/webhook/{bot_id}",
            {
                "update_id": 210,
                "message": {"chat": {"id": 9001}, "from": {"id": 9001}, "text": f"/link {pair_code}"},
            },
            format="json",
            HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
        )
        assert r_late.status_code == 200
        assert TelegramBot.objects.using("control").get(pk=bot_id).owner_telegram_id is None

        # Generate fresh code and pair legitimately -> creates AuditLog
        pair2 = c0.post("/api/v1/bot/pairing-code", {}, format="json").json()["data"]["code"]
        anon.post(
            f"/api/v1/telegram/webhook/{bot_id}",
            {
                "update_id": 211,
                "message": {"chat": {"id": 777}, "from": {"id": 777}, "text": f"/link {pair2}"},
            },
            format="json",
            HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
        )
        assert TelegramBot.objects.using("control").get(pk=bot_id).owner_telegram_id == 777
        assert AuditLog.objects.using("control").filter(reseller=r0, action="bot.owner_paired").exists()

        # 5. Malformed callbacks & non-UUIDs & BigInt overflow & edited_message never HTTP-500 or purchase
        for idx, bad_cb in enumerate(
            ["nx:cust:not-a-uuid", "nx:toggle:bad", "nx:link:bad", "nx:renew_plan:x:y"]
        ):
            resp = anon.post(
                f"/api/v1/telegram/webhook/{bot_id}",
                {
                    "update_id": 220 + idx,
                    "callback_query": {
                        "id": f"bad{idx}",
                        "from": {"id": 777},
                        "message": {"chat": {"id": 777}},
                        "data": bad_cb,
                    },
                },
                format="json",
                HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
            )
            assert resp.status_code == 200

        # Boolean update_id / overflow BigInt -> 400 (never 500)
        assert (
            anon.post(
                f"/api/v1/telegram/webhook/{bot_id}",
                {"update_id": True, "message": {"chat": {"id": 777}, "from": {"id": 777}, "text": "/start"}},
                format="json",
                HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
            ).status_code
            == 400
        )
        assert (
            anon.post(
                f"/api/v1/telegram/webhook/{bot_id}",
                {
                    "update_id": 10**25,
                    "message": {"chat": {"id": 777}, "from": {"id": 777}, "text": "/start"},
                },
                format="json",
                HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
            ).status_code
            == 400
        )

        # Oversized payload (>64KB) -> 413
        assert (
            anon.post(
                f"/api/v1/telegram/webhook/{bot_id}",
                {"update_id": 250, "junk": "A" * 70000},
                format="json",
                HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
            ).status_code
            == 413
        )

        # Uniform 403 for unknown bot_id (kills active-bot enumeration oracle)
        assert (
            anon.post(
                f"/api/v1/telegram/webhook/{uuid.uuid4()}",
                {"update_id": 251},
                format="json",
                HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN="anything",
            ).status_code
            == 403
        )

        # edited_message during buy_pwd must NEVER execute a purchase
        TelegramConversationState.objects.using("control").create(
            bot_id=bot_id,
            reseller=r0,
            chat_id=777,
            step="buy_pwd",
            payload={"plan_id": PLAN_A, "customer_name": "Ali", "order_nonce": "edit-guard"},
        )
        with patch("core.services.cx.create_client") as mock_create:
            r_edit = anon.post(
                f"/api/v1/telegram/webhook/{bot_id}",
                {
                    "update_id": 260,
                    "edited_message": {"chat": {"id": 777}, "from": {"id": 777}, "text": "pass99"},
                },
                format="json",
                HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
            )
            assert r_edit.status_code == 200
            assert mock_create.call_count == 0

    # 6. Admin disables bot -> reseller CANNOT bypass DISABLED kill-switch via PUT /api/v1/bot
    assert (
        ac.post(
            f"/api/v1/admin/resellers/{r0.id}/bot/status", {"status": "disabled"}, format="json"
        ).status_code
        == 200
    )
    with patch(
        "core.services.tg.get_me",
        return_value=(True, {"id": 666222, "username": "sec_bot", "first_name": "Sec"}, ""),
    ):
        bypass = c0.put("/api/v1/bot", {"bot_token": fake_token}, format="json")
        assert bypass.status_code == 403
    assert TelegramBot.objects.using("control").get(pk=bot_id).status == TelegramBot.Status.DISABLED


def test_telegram_revoked_user_archived_and_suspended_customers_blocked(bot_env):
    admin, (r0, _), (u0, _) = bot_env
    c0 = _client_for(u0)
    anon = APIClient()

    fake_token = "777333:FAKE-STATE-BOT-TOKEN-1234"
    with patch(
        "core.services.tg.get_me",
        return_value=(True, {"id": 777333, "username": "state_bot", "first_name": "State"}, ""),
    ):
        cfg = c0.put("/api/v1/bot", {"bot_token": fake_token, "owner_telegram_id": 777}, format="json")
        secret = cfg.json()["data"]["webhook_secret"]
        bot_id = cfg.json()["data"]["bot"]["id"]

    with tenant_context(r0.id):
        archived_cust = create_customer(u0, {"name": "بایگانی"})
        suspended_cust = create_customer(u0, {"name": "تعلیق", "telegram_id": "888"})
    Customer.objects.using("control").filter(pk=archived_cust.id).update(
        status=Customer.Status.ARCHIVED, connectix_client_id=str(uuid.uuid4())
    )
    Customer.objects.using("control").filter(pk=suspended_cust.id).update(
        status=Customer.Status.SUSPENDED, connectix_client_id=str(uuid.uuid4())
    )

    sent: list[str] = []
    with (
        patch(
            "core.bot_handlers.tg.send_message",
            side_effect=lambda t, cid, txt, **kw: (sent.append(txt), (True, {}, ""))[1],
        ),
        patch("core.bot_handlers.tg.answer_callback_query", return_value=(True, {}, "")),
        patch("core.bot_handlers.cx.set_client_active") as mock_toggle,
    ):
        # Cached toggle callback on ARCHIVED customer must NOT hit upstream Connectix
        anon.post(
            f"/api/v1/telegram/webhook/{bot_id}",
            {
                "update_id": 301,
                "callback_query": {
                    "id": "arch1",
                    "from": {"id": 777},
                    "message": {"chat": {"id": 777}},
                    "data": f"nx:toggle:{archived_cust.id}:1",
                },
            },
            format="json",
            HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
        )
        assert mock_toggle.call_count == 0

        # SUSPENDED end-customer tapping /status must NOT receive subscription link/QR
        anon.post(
            f"/api/v1/telegram/webhook/{bot_id}",
            {"update_id": 302, "message": {"chat": {"id": 888}, "from": {"id": 888}, "text": "/status"}},
            format="json",
            HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
        )
        assert "اشتراک فعالی" in sent[-1]

        # Deactivated reseller User must be denied operator commands
        User.objects.using("control").filter(pk=u0.pk).update(is_active=False)
        anon.post(
            f"/api/v1/telegram/webhook/{bot_id}",
            {"update_id": 303, "message": {"chat": {"id": 777}, "from": {"id": 777}, "text": "/wallet"}},
            format="json",
            HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
        )
        assert "500,000" not in sent[-1]


def test_telegram_client_retry_chunking_and_log_redaction():
    from config.settings import TelegramTokenRedactionFilter

    # 1. Redaction filter scrubs literal & URL-encoded bot tokens from logs
    rec = logging.LogRecord(
        "httpx",
        logging.INFO,
        __file__,
        1,
        "POST https://api.telegram.org/bot123456:SECRET_TOKEN_ABC/sendMessage %s",
        ("bot987654%3AOTHER_SECRET/getMe",),
        None,
    )
    TelegramTokenRedactionFilter().filter(rec)
    assert "SECRET_TOKEN_ABC" not in str(rec.msg)
    assert "OTHER_SECRET" not in str(rec.args)

    # 2. 429 retry_after retries cleanly and succeeds
    calls = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        if calls["n"] == 1:
            return httpx.Response(
                429,
                json={"ok": False, "description": "Too Many Requests", "parameters": {"retry_after": 0.01}},
            )
        return httpx.Response(200, json={"ok": True, "result": {"message_id": 7}})

    ok, res, err = tg.send_message(
        "123456:TEST-TOKEN-99999",
        100,
        "A" * 5000,  # > 4096 chars -> chunked into 2 messages!
        transport=httpx.MockTransport(handler),
    )
    assert ok is True
    assert err == ""
    assert calls["n"] == 3  # 1st chunk failed 429 + retried ok + 2nd chunk ok


def test_backend_remediation_backup_uuid_sub_guard_and_stale_dispatching(bot_env):
    admin, (r0, _), (u0, _) = bot_env
    ac = _client_for(admin)
    c0 = _client_for(u0)

    # 1. Create linked customer + PurchaseOrder with UUIDs -> backup-export MUST NOT 500
    with tenant_context(r0.id):
        cust = create_customer(u0, {"name": "مشتری بکاپ"})
    cx_id = uuid.uuid4()
    Customer.objects.using("control").filter(pk=cust.id).update(
        connectix_client_id=cx_id,
        subscription_token="tok-backup-1234567890",
        upstream_subscription_url="https://sub.example.invalid/raw",
    )
    stale_order = PurchaseOrder.objects.using("control").create(
        reseller=r0,
        actor=u0,
        customer=cust,
        operation=PurchaseOrder.Operation.ADD_PLAN,
        status=PurchaseOrder.Status.DISPATCHING,
        plan_id=uuid.UUID(PLAN_A),
        plan_title="Stale Plan",
        amount_toman=0,
        wholesale_price_toman=80000,
        retail_price_toman=100000,
        profit_toman=20000,
        idempotency_key="stale-dispatch-key",
        request_fingerprint="a" * 64,
        connectix_client_id=cx_id,
        dispatched_at=timezone.now() - timedelta(minutes=5),
    )

    exp = ac.get("/api/v1/admin/system/backup-export")
    assert exp.status_code == 200
    exp_body = exp.json()
    assert exp_body["meta"]["sha256"]
    assert "truncated" in exp_body["meta"]
    assert exp_body["data"]["purchase_orders"][0]["plan_id"] == PLAN_A

    # 2. Stale DISPATCHING order (>2 min old) can now be resolved cleanly (no permanent trap)
    resolved = resolve_unknown_order(
        admin, stale_order.id, outcome="failed", reason="تایم‌اوت سرور مرکزی بررسی شد"
    )
    assert resolved.status == PurchaseOrder.Status.FAILED

    # 3. sub_guard anti-spoofing, IPv4-mapped IPv6 unwrap, and last_seen_at update
    factory = RequestFactory()
    spoof_req = factory.get(
        "/sub/tok",
        REMOTE_ADDR="127.0.0.1",
        HTTP_CF_CONNECTING_IP="1.1.1.1",  # must be IGNORED when NEXORA_TRUST_CF_HEADER=False
        HTTP_X_FORWARDED_FOR="2.2.2.2, 5.200.44.88",  # must take RIGHTMOST non-proxy IP!
    )
    assert sub_guard.extract_client_ip(spoof_req) == "5.200.44.88"
    cf_req = factory.get(
        "/sub/tok",
        REMOTE_ADDR="127.0.0.1",
        HTTP_CF_CONNECTING_IP="1.1.1.1",
        HTTP_X_FORWARDED_FOR="2.2.2.2, 173.245.48.10",  # real Cloudflare peer
    )
    with override_settings(NEXORA_TRUST_CF_HEADER=True):
        # Non-Cloudflare peer still cannot spoof CF-Connecting-IP; real Cloudflare peer is honored
        assert sub_guard.extract_client_ip(spoof_req) == "5.200.44.88"
        assert sub_guard.extract_client_ip(cf_req) == "1.1.1.1"

    assert sub_guard.normalize_ip_identifier("::ffff:203.0.113.45", "subnet24") == "203.0.113.0/24"
    assert sub_guard.normalize_ip_identifier("[2001:db8::1]:443", "exact") == "2001:db8::1"

    # Evaluate IP lock -> hits must update last_seen_at
    policy = {
        "guard_enabled": True,
        "guard_hwid_enabled": False,
        "guard_ip_lock_enabled": True,
        "guard_default_max_devices": 1,
    }
    d1 = sub_guard.evaluate_subscription_access(cust, spoof_req, policy)
    assert d1.allowed is True
    dev_before = CustomerSubDevice.objects.using("control").get(customer=cust)
    old_seen = dev_before.last_seen_at - timedelta(minutes=10)
    CustomerSubDevice.objects.using("control").filter(pk=dev_before.pk).update(last_seen_at=old_seen)
    d2 = sub_guard.evaluate_subscription_access(cust, spoof_req, policy)
    assert d2.allowed is True
    dev_after = CustomerSubDevice.objects.using("control").get(customer=cust)
    assert dev_after.last_seen_at > old_seen

    # 4. Raw /sub/<token>?raw=1 forces safe Content-Type + CSP sandbox even if upstream sends text/html
    html_upstream = httpx.Response(
        200,
        headers={"content-type": "text/html; charset=utf-8"},
        content=b"<script>alert(1)</script>",
    )
    with (
        patch("core.sub_proxy.is_safe_upstream_url", return_value=True),
        patch("core.sub_proxy._fetch_upstream_subscription", return_value=html_upstream),
    ):
        raw_res = APIClient().get("/sub/tok-backup-1234567890?raw=1", HTTP_USER_AGENT="v2rayNG/1.8.23")
        assert raw_res.status_code == 200
        assert raw_res["Content-Type"].startswith("text/plain")
        assert "sandbox" in raw_res["Content-Security-Policy"]
        assert raw_res["X-Content-Type-Options"] == "nosniff"

    # 5. CustomerConnectixExtend rejects foreign client_plan_id not belonging to customer
    foreign_plan_id = str(uuid.uuid4())
    with patch(
        "core.views.cx.show_client",
        return_value={"id": str(cx_id), "active_plan": {"id": str(uuid.uuid4())}, "plans": []},
    ):
        ext_res = c0.post(
            f"/api/v1/customers/{cust.id}/connectix/extend",
            {"client_plan_id": foreign_plan_id, "extend_days": 5},
            format="json",
        )
        assert ext_res.status_code == 400

    # 6. Admin lock_resellers=True prevents reseller raising max_sub_devices via sub-guard
    ac.put(
        "/api/v1/branding",
        {
            "subscription_filter": {
                "guard_enabled": True,
                "guard_default_max_devices": 1,
                "lock_resellers": True,
            }
        },
        format="json",
    )
    bypass_limit = c0.post(
        f"/api/v1/customers/{cust.id}/sub-guard",
        {"action": "set_limit", "max_sub_devices": 10},
        format="json",
    )
    assert bypass_limit.status_code == 400
    # Verify non-superuser cannot read admin OpenAPI schema
    assert c0.get("/api/v1/schema").status_code == 403
    assert ac.get("/api/v1/schema").status_code == 200


def test_round2_defects_d1_d2_d3_d4_d5_regressions(bot_env, settings):
    """Regression proofs for Round-2 Champion Verifier defects D1, D2, D3, D4, D5."""
    settings.NEXORA_DOMAIN = "panel.example.com"
    admin, (r0, _), (u0, _) = bot_env
    ac = _client_for(admin)
    c0 = _client_for(u0)

    fake_token = "888444:FAKE-ROUND2-BOT-TOKEN-9999"
    with (
        patch(
            "core.services.tg.get_me",
            return_value=(True, {"id": 888444, "username": "r2_bot", "first_name": "R2"}, ""),
        ),
        patch("core.services.tg.set_webhook", return_value=(True, True, "")) as mock_set_wh,
        patch("core.services.tg.set_my_commands", return_value=(True, True, "")),
    ):
        cfg = c0.put("/api/v1/bot", {"bot_token": fake_token}, format="json")
        assert cfg.status_code == 200
        bot_id = cfg.json()["data"]["bot"]["id"]
        assert mock_set_wh.call_count == 1

    # D1: Admin disables bot -> reseller CANNOT call /bot/test or /bot/pairing-code, and
    # even admin /bot/test failing get_me must NEVER flip DISABLED -> ERROR!
    with patch("core.services.tg.delete_webhook", return_value=(True, True, "")) as mock_del_wh:
        dis = ac.post(f"/api/v1/admin/resellers/{r0.id}/bot/status", {"status": "disabled"}, format="json")
        assert dis.status_code == 200
        assert mock_del_wh.call_count == 1

    assert c0.post("/api/v1/bot/test", format="json").status_code == 403
    assert c0.post("/api/v1/bot/pairing-code", format="json").status_code == 403
    with patch("core.services.tg.get_me", return_value=(False, None, "Unauthorized")):
        adm_test = ac.post(f"/api/v1/admin/resellers/{r0.id}/bot/test", format="json")
        assert adm_test.status_code == 200
        assert TelegramBot.objects.using("control").get(pk=bot_id).status == TelegramBot.Status.DISABLED

    # D2: Admin re-enables bot -> webhook MUST be re-registered with fresh secret!
    with patch("core.services.tg.set_webhook", return_value=(True, True, "")) as mock_rehook:
        old_hash = TelegramBot.objects.using("control").get(pk=bot_id).webhook_secret_hash
        ena = ac.post(f"/api/v1/admin/resellers/{r0.id}/bot/status", {"status": "active"}, format="json")
        assert ena.status_code == 200
        assert mock_rehook.call_count == 1
        new_hash = TelegramBot.objects.using("control").get(pk=bot_id).webhook_secret_hash
        assert new_hash and new_hash != old_hash

    # D3: normalize_bot_ui_config colliding 22-char IDs & multibyte Unicode must terminate & stay <=64B ASCII
    ui = services.normalize_bot_ui_config(
        {
            "custom_buttons": [
                {"id": "aaaaaaaaaaaaaaaaaaaa_2", "label": "Btn1", "type": "text", "value": "v1"},
                {"id": "aaaaaaaaaaaaaaaaaaaa_2", "label": "Btn2", "type": "text", "value": "v2"},
                {"id": "فارسی_中文_تست_دکمه", "label": "Btn3", "type": "text", "value": "v3"},
            ]
        },
        strict=True,
    )
    ids = [b["id"] for b in ui["custom_buttons"]]
    assert len(set(ids)) == 3
    for cid in ids:
        assert cid.isascii()
        assert len(f"nx:custom:{cid}".encode("utf-8")) <= 64

    # D4: AdminCustomerConnectixDelete atomically clears subscription_token, sub_guard_locked & devices
    with tenant_context(r0.id):
        cust = create_customer(u0, {"name": "حذف ادمین"})
    cx_id = uuid.uuid4()
    Customer.objects.using("control").filter(pk=cust.id).update(
        connectix_client_id=cx_id,
        subscription_token="tok-admin-delete-123456",
        sub_guard_locked=True,
    )
    CustomerSubDevice.objects.using("control").create(
        reseller=r0,
        customer=cust,
        lock_type=CustomerSubDevice.LockType.IP,
        identifier="198.51.100.44",
        last_ip="198.51.100.44",
    )
    with patch(
        "core.views.cx.delete_client",
        return_value={"outcome": "succeeded", "message": "deleted", "refund_message": ""},
    ):
        del_res = ac.post(f"/api/v1/admin/customers/{cust.id}/connectix/delete", format="json")
        assert del_res.status_code == 200
    cust.refresh_from_db(using="control")
    assert cust.connectix_client_id is None
    assert cust.subscription_token is None
    assert cust.sub_guard_locked is False
    assert CustomerSubDevice.objects.using("control").filter(customer=cust).count() == 0

    # D5: Admin direct provisioning applies extra_users_count -> customer.max_sub_devices
    with (
        patch("core.services.cx.is_configured", return_value=True),
        patch("core.services.cx.get_enabled_plans", return_value=CATALOG),
        patch("core.services._upstream_plan_metadata_map", return_value={}),
        patch("core.services.cx.get_balance", return_value={"balance": 9_000_000}),
        patch(
            "core.services.cx.create_client",
            return_value={
                "outcome": "succeeded",
                "status_code": 200,
                "data": {"client_id": str(uuid.uuid4())},
            },
        ),
    ):
        order, _, _ = services.provision_admin_direct_subscription(
            admin,
            operation="create_client",
            plan_id=PLAN_A,
            idempotency_key="adm-direct-extra-users-1",
            customer_name="مشتری مستقیم ادمین",
            vpn_password="pass1234",
            extra_users_count=3,
        )
        assert order.status == PurchaseOrder.Status.SUCCEEDED
        assert order.customer is not None
        assert order.customer.max_sub_devices == 4  # base 1 + 3 extra


def test_telegram_webhook_ip_override_passes_ip_address_and_syncs_bots(settings):
    """Official setWebhook ip_address allows DNS on an Iran relay while Telegram posts directly to origin VPS."""
    captured: list[dict] = []

    def handler(req: httpx.Request) -> httpx.Response:
        captured.append(json.loads(req.content.decode("utf-8")))
        return httpx.Response(200, json={"ok": True, "result": True})

    settings.TELEGRAM_WEBHOOK_IP = "65.109.177.83"
    ok, _, err = tg.set_webhook(
        "987654321:FAKE-WEBHOOK-IP-TOKEN",
        "https://panel.example.com/api/v1/telegram/webhook/11111111-1111-1111-1111-111111111111",
        secret_token="sec123",
        transport=httpx.MockTransport(handler),
    )
    assert ok and not err
    assert captured[-1]["ip_address"] == "65.109.177.83"
    assert captured[-1]["secret_token"] == "sec123"

    # Private / invalid IPv4 values are ignored safely
    settings.TELEGRAM_WEBHOOK_IP = "127.0.0.1"
    assert tg.get_webhook_ip() == ""
    settings.TELEGRAM_WEBHOOK_IP = "not-an-ip"
    assert tg.get_webhook_ip() == ""


def test_admin_system_relay_status_and_sync_webhooks_endpoint(bot_env, settings):
    admin, (r0, _), (u0, _) = bot_env
    ac = _client_for(admin)
    c0 = _client_for(u0)

    settings.NEXORA_DOMAIN = "panel.example.com"
    settings.TELEGRAM_WEBHOOK_IP = "65.109.177.83"

    # Admin system status includes ready-to-copy Iran Relay agent command with pinned origin IP
    st = ac.get("/api/v1/admin/system/status")
    assert st.status_code == 200
    relay = st.json()["data"]["relay"]
    assert relay["telegram_webhook_pinned"] is True
    assert relay["telegram_webhook_ip"] == "65.109.177.83"
    assert "--origin 65.109.177.83 --domain panel.example.com" in relay["command_iran_agent"]
    assert "scripts/iran-relay.sh" in relay["command_iran_agent"]

    # Non-admin reseller cannot call admin webhook sync endpoint
    assert c0.post("/api/v1/admin/system/sync-webhooks", {}, format="json").status_code == 403

    # Configure one active bot and verify bulk webhook sync passes ip_address cleanly
    with (
        patch("core.services.tg.get_me", return_value=(True, {"id": 9911, "username": "relay_sync_bot"}, "")),
        patch("core.services.tg.set_webhook", return_value=(True, True, "")),
        patch("core.services.tg.set_my_commands", return_value=(True, True, "")),
    ):
        cfg = c0.put("/api/v1/bot", {"bot_token": "991100:FAKE-RELAY-SYNC-TOKEN"}, format="json")
        assert cfg.status_code == 200

    called_urls: list[str] = []
    with patch(
        "core.services.tg.set_webhook",
        side_effect=lambda tok, url, **kw: (called_urls.append(url), (True, True, ""))[1],
    ):
        sync_res = ac.post("/api/v1/admin/system/sync-webhooks", {}, format="json")
        assert sync_res.status_code == 200
        body = sync_res.json()["data"]
        assert body["synced"] == 1 and body["failed"] == 0
        assert body["telegram_webhook_ip"] == "65.109.177.83"
        assert len(called_urls) == 1 and called_urls[0].startswith(
            "https://panel.example.com/api/v1/telegram/webhook/"
        )
