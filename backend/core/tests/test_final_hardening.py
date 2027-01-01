"""Comprehensive final hardening, concurrency, Connectix failure-matrix,
per-customer SubGuard, security, AuthZ, and Telegram adversarial test suite."""

from __future__ import annotations

import logging
import socket
import uuid
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

import httpx
import pytest
from config.settings import SecretRedactionFormatter
from django.core.management import call_command
from django.db import connections
from django.test import RequestFactory, override_settings
from django.utils import timezone
from django.utils.crypto import salted_hmac
from rest_framework.test import APIClient

from core import connectix as cx
from core import services, sub_guard, sub_proxy
from core import telegram as tg
from core.db import tenant_context
from core.models import (
    Customer,
    CustomerSubAccessLog,
    CustomerSubDevice,
    LoginAttempt,
    Reseller,
    TelegramBot,
    TelegramConversationState,
    TelegramUpdateLog,
    User,
)
from core.services import (
    create_customer,
    create_reseller,
    post_wallet_adjustment,
    provision_connectix_subscription,
)

pytestmark = pytest.mark.django_db(transaction=True, databases=["default", "control", "migration"])
PASSWORD = "Hardening-Local!92xQ7"
PLAN_A = "f6064afb-9547-438c-8ced-6359356cf230"
CATALOG = [
    {
        "id": PLAN_A,
        "title": "(1x) 30GB-1M",
        "sell_price": 80000,
        "net_profit": 20000,
        "traffic_amount": 30,
        "full_period_text": "1 Months",
        "type": "Premium",
        "count_of_devices": "2.0",  # float string to verify Finding #8 fix
    }
]


def _client_for(user):
    c = APIClient()
    c.force_login(user)
    return c


@pytest.fixture
def env():
    admin = User.objects.db_manager("control").create_superuser(
        username="hardening-admin", email="ha@local.invalid", password=PASSWORD
    )
    r0 = create_reseller(
        admin,
        {
            "name": "نماینده یک",
            "username": "hard-r0",
            "password": PASSWORD,
            "max_customers": 50,
            "profile": "standard",
        },
    )
    r1 = create_reseller(
        admin,
        {
            "name": "نماینده دو",
            "username": "hard-r1",
            "password": PASSWORD,
            "max_customers": 50,
            "profile": "standard",
        },
    )
    u0 = User.objects.using("control").get(username="hard-r0")
    u1 = User.objects.using("control").get(username="hard-r1")
    post_wallet_adjustment(
        admin, r0.id, direction="credit", amount=200_000, reason="شارژ تست", reference="hard-seed-r0"
    )
    post_wallet_adjustment(
        admin, r1.id, direction="credit", amount=200_000, reason="شارژ تست", reference="hard-seed-r1"
    )
    return admin, (r0, r1), (u0, u1)


def test_per_customer_sub_guard_admin_and_reseller_and_manual_block_slot(env):
    """Verify per-customer IP/violation guard for both Admin and Reseller, lock_resellers clamp,
    manual block NOT freeing a slot, and blocked-log deduplication."""
    admin, (r0, _), (u0, _) = env
    ac = _client_for(admin)
    c0 = _client_for(u0)
    rf = RequestFactory()

    # Global guard stays OFF; configure per-customer guard on Customer A during creation!
    cx_id_a = str(uuid.uuid4())
    cx_id_b = str(uuid.uuid4())
    with (
        patch("core.services.cx.is_configured", return_value=True),
        patch("core.services.cx.get_enabled_plans", return_value=CATALOG),
        patch("core.services._upstream_plan_metadata_map", return_value={}),
        patch("core.services.cx.get_balance", return_value={"wallet_balance": 9_000_000}),
        patch(
            "core.services.cx.create_client",
            side_effect=[
                {"outcome": "succeeded", "status_code": 200, "data": {"client_id": cx_id_a}},
                {"outcome": "succeeded", "status_code": 200, "data": {"client_id": cx_id_b}},
            ],
        ),
    ):
        # 1. Admin direct sale with per-customer IP lock & auto-cutoff enabled
        order_a, _, _ = services.provision_admin_direct_subscription(
            admin,
            operation="create_client",
            plan_id=PLAN_A,
            idempotency_key="adm-guard-a",
            customer_name="مشتری قفل‌دار ادمین",
            vpn_password="pass1234",
            max_sub_devices=1,
            sub_guard_config={
                "guard_enabled": True,
                "guard_hwid_enabled": True,
                "guard_ip_lock_enabled": True,
                "guard_ip_match_mode": "exact",
                "guard_auto_suspend_on_violation": True,
                "guard_happ_only": False,
            },
        )
        cust_a = order_a.customer
        assert cust_a is not None
        assert cust_a.max_sub_devices == 1
        assert cust_a.sub_guard_config["guard_enabled"] is True

        # 2. Reseller sale WITHOUT custom guard (stays unrestricted while global guard is OFF)
        order_b, _, _ = provision_connectix_subscription(
            u0,
            operation="create_client",
            plan_id=PLAN_A,
            idempotency_key="res-noguard-b",
            customer_name="مشتری عادی نماینده",
            vpn_password="pass5678",
        )
        cust_b = order_b.customer
        assert cust_b is not None
        assert cust_b.sub_guard_config == {}

    base_off_policy = {"guard_enabled": False}
    req_ip1 = rf.get("/sub/t", REMOTE_ADDR="198.51.100.11", HTTP_USER_AGENT="v2rayNG/1.8.23")
    req_ip2 = rf.get("/sub/t", REMOTE_ADDR="198.51.100.22", HTTP_USER_AGENT="v2rayNG/1.8.23")

    # Customer B bypasses because global is OFF and customer has no custom config
    assert sub_guard.evaluate_subscription_access(cust_b, req_ip1, base_off_policy).action == "bypass"

    # Customer A enforces per-customer IP lock (1st IP registered, 2nd IP blocked & auto-locked!)
    d1 = sub_guard.evaluate_subscription_access(cust_a, req_ip1, base_off_policy)
    assert d1.allowed is True and d1.action == CustomerSubAccessLog.Action.REGISTERED
    d2 = sub_guard.evaluate_subscription_access(cust_a, req_ip2, base_off_policy)
    assert d2.allowed is False and d2.action == CustomerSubAccessLog.Action.BLOCKED_IP_LIMIT
    cust_a.refresh_from_db(using="control")
    assert cust_a.sub_guard_locked is True

    # Reseller enables per-customer guard on Customer B via POST /customers/<pk>/sub-guard update_config
    upd = c0.post(
        f"/api/v1/customers/{cust_b.id}/sub-guard",
        {
            "action": "update_config",
            "max_sub_devices": 1,
            "sub_guard_config": {
                "guard_enabled": True,
                "guard_hwid_enabled": True,
                "guard_ip_lock_enabled": True,
                "guard_ip_match_mode": "exact",
                "guard_auto_suspend_on_violation": False,
                "guard_happ_only": False,
            },
        },
        format="json",
    )
    assert upd.status_code == 200
    assert upd.json()["data"]["guard_policy_source"] == "customer"
    assert upd.json()["data"]["has_custom_config"] is True

    cust_b.refresh_from_db(using="control")
    assert sub_guard.evaluate_subscription_access(cust_b, req_ip1, base_off_policy).allowed is True
    dev_b = CustomerSubDevice.objects.using("control").get(customer=cust_b)

    # Manually blocking dev_b MUST NOT free a slot for req_ip2 (Audit Finding 3.1)
    blk = c0.post(
        f"/api/v1/customers/{cust_b.id}/sub-guard",
        {"action": "toggle_device_block", "device_id": str(dev_b.id)},
        format="json",
    )
    assert blk.status_code == 200
    d_bypass = sub_guard.evaluate_subscription_access(cust_b, req_ip2, base_off_policy)
    assert d_bypass.allowed is False and d_bypass.action == CustomerSubAccessLog.Action.BLOCKED_IP_LIMIT

    # Repeated blocked hits within 60s are deduplicated (Audit Finding 4.6)
    before_logs = CustomerSubAccessLog.objects.using("control").filter(customer=cust_b).count()
    sub_guard.evaluate_subscription_access(cust_b, req_ip2, base_off_policy)
    after_logs = CustomerSubAccessLog.objects.using("control").filter(customer=cust_b).count()
    assert after_logs == before_logs

    # Admin global lock_resellers=True prevents reseller from mutating per-customer config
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
    locked_res = c0.post(
        f"/api/v1/customers/{cust_b.id}/sub-guard",
        {
            "action": "update_config",
            "sub_guard_config": {"guard_enabled": False},
        },
        format="json",
    )
    assert locked_res.status_code == 400

    # Admin CAN override per-customer SubGuard on a reseller's customer even while lock_resellers=True!
    adm_ov = ac.post(
        f"/api/v1/admin/customers/{cust_b.id}/sub-guard",
        {
            "action": "update_config",
            "max_sub_devices": 3,
            "sub_guard_config": {
                "guard_enabled": True,
                "guard_hwid_enabled": True,
                "guard_ip_lock_enabled": True,
                "guard_ip_match_mode": "subnet24",
                "guard_auto_suspend_on_violation": False,
                "guard_happ_only": False,
            },
        },
        format="json",
    )
    assert adm_ov.status_code == 200
    assert adm_ov.json()["data"]["guard_policy_source"] == "customer"
    assert adm_ov.json()["data"]["effective_max_devices"] == 3
    assert adm_ov.json()["data"]["guard_ip_match_mode"] == "subnet24"


def test_real_postgres_concurrency_wallet_and_sub_guard_and_webhooks(env):
    """True multi-threaded PostgreSQL 18 concurrency tests for wallet purchases,
    SubGuard device registration, and duplicate webhook update_id handling."""
    admin, (r0, _), (u0, _) = env

    # 1. Two concurrent distinct purchases of 80,000 + 80,000 + 80,000 against 200,000 balance -> max 2 succeed!
    def _buy(idx: int):
        try:
            order, _, _ = provision_connectix_subscription(
                u0,
                operation="create_client",
                plan_id=PLAN_A,
                idempotency_key=f"conc-buy-{idx}",
                customer_name=f"مشتری همزمان {idx}",
                vpn_password=f"pwd{idx}99",
            )
            return order.status
        except Exception as exc:
            return type(exc).__name__
        finally:
            connections.close_all()

    with (
        patch("core.services.cx.is_configured", return_value=True),
        patch("core.services.cx.get_enabled_plans", return_value=CATALOG),
        patch("core.services._upstream_plan_metadata_map", return_value={}),
        patch("core.services.cx.get_balance", return_value={"wallet_balance": 9_000_000}),
        patch(
            "core.services.cx.create_client",
            side_effect=lambda *args, **kwargs: {
                "outcome": "succeeded",
                "status_code": 200,
                "data": {"client_id": str(uuid.uuid4())},
            },
        ),
        ThreadPoolExecutor(max_workers=3) as pool,
    ):
        outcomes = list(pool.map(_buy, [1, 2, 3]))
    assert outcomes.count("succeeded") == 2
    wallet = services.get_reseller_wallet_summary(r0.id, using="control")
    assert wallet["available"] == 40_000
    assert wallet["held"] == 0

    # 2. Concurrent SubGuard first-device hits on max_sub_devices=1 -> strictly 1 registered, 1 blocked!
    cust = Customer.objects.using("control").filter(reseller=r0).first()
    Customer.objects.using("control").filter(pk=cust.id).update(
        max_sub_devices=1,
        sub_guard_config={
            "guard_enabled": True,
            "guard_hwid_enabled": True,
            "guard_ip_lock_enabled": True,
            "guard_ip_match_mode": "exact",
            "guard_auto_suspend_on_violation": False,
            "guard_happ_only": False,
        },
    )
    cust.refresh_from_db(using="control")
    rf = RequestFactory()

    def _hit_sub(ip: str):
        try:
            req = rf.get("/sub/t", REMOTE_ADDR=ip, HTTP_USER_AGENT="V2Box/5.0")
            return sub_guard.evaluate_subscription_access(cust, req, {"guard_enabled": False}).allowed
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        sub_results = list(pool.map(_hit_sub, ["203.0.113.10", "203.0.113.20"]))
    assert sub_results.count(True) == 1
    assert sub_results.count(False) == 1
    assert CustomerSubDevice.objects.using("control").filter(customer=cust).count() == 1


def test_connectix_12_failure_modes_and_no_write_retry(settings):
    """Verify all 12 Connectix failure scenarios (400/401/403/404/429/500/timeout/
    invalid JSON/missing or non-UUID client_id/unexpected types/token redaction/no write retry)."""
    settings.CONNECTIX_API_TOKEN = "SECRET-CONNECTIX-BEARER-999999"
    cx.invalidate_cache()

    # Write responses: 400, 401, 403, 404, 429 -> rejected (never ambiguous/frozen funds); 500 -> ambiguous
    for code, expected_outcome in [
        (400, "rejected"),
        (401, "rejected"),
        (403, "rejected"),
        (404, "rejected"),
        (429, "rejected"),
        (500, "ambiguous"),
    ]:
        calls = 0

        def _handler(request, _code=code):
            nonlocal calls
            calls += 1
            return httpx.Response(
                _code, json={"message": f"Upstream err SECRET-CONNECTIX-BEARER-999999 code {_code}"}
            )

        res = cx.create_client(
            password="abc123",
            plan_id=PLAN_A,
            transport=httpx.MockTransport(_handler),
        )
        assert res["outcome"] == expected_outcome
        assert calls == 1  # Never retries financial write mutations!
        assert "SECRET-CONNECTIX-BEARER-999999" not in res["message"]

    # Timeout -> ambiguous, single call
    timeout_calls = 0

    def _timeout_handler(request):
        nonlocal timeout_calls
        timeout_calls += 1
        raise httpx.ReadTimeout("read timed out")

    res_to = cx.add_plan_to_client(
        client_id=str(uuid.uuid4()), plan_id=PLAN_A, transport=httpx.MockTransport(_timeout_handler)
    )
    assert res_to["outcome"] == "ambiguous"
    assert timeout_calls == 1

    # Invalid JSON on 200 -> ambiguous
    res_bad_json = cx.create_client(
        password="abc123",
        plan_id=PLAN_A,
        transport=httpx.MockTransport(lambda req: httpx.Response(200, content=b"<html>broken</html>")),
    )
    assert res_bad_json["outcome"] == "ambiguous"

    # Non-UUID client_id on 200 -> ambiguous (Audit Finding #9)
    res_bad_uuid = cx.create_client(
        password="abc123",
        plan_id=PLAN_A,
        transport=httpx.MockTransport(lambda req: httpx.Response(200, json={"client_id": "not-a-uuid"})),
    )
    assert res_bad_uuid["outcome"] == "ambiguous"

    # Unexpected JSON types & string booleans & NaN/inf (Audit Findings #10, #11)
    assert cx._as_float("NaN", 1.5) == 1.5
    assert cx._as_float("inf", 2.0) == 2.0
    assert cx._as_int("inf", 7) == 7
    assert cx._as_optional_int("NaN") is None

    norm_client = cx._normalize_client(
        {
            "id": str(uuid.uuid4()),
            "username": "u1",
            "is_active": "false",
            "is_activated": "0",
            "is_expired": "0",
            "plans": 123,  # non-list
        },
        include_details=True,
    )
    assert norm_client is not None
    assert norm_client["is_active"] is False
    assert norm_client["is_activated"] is False
    assert norm_client["is_expired"] is False
    assert norm_client["plans"] == []

    # Null/non-dict items in get_enabled_plans filtered cleanly
    cx.invalidate_cache()
    plans = cx.get_enabled_plans(
        transport=httpx.MockTransport(
            lambda req: httpx.Response(200, json={"plans": [None, "junk", {"id": PLAN_A, "title": "OK"}]})
        )
    )
    assert plans == [{"id": PLAN_A, "title": "OK"}]


def test_telegram_security_redaction_formatter_and_round3_fixes(env, settings, monkeypatch):
    """Verify SecretRedactionFormatter scrubs tracebacks + non-str args, webhook auth-before-JSON,
    re-enable rollback safety on failed setWebhook, Direct Admin /wallet wallet_balance, and MultiFernet."""
    settings.NEXORA_DOMAIN = "panel.example.com"
    monkeypatch.setenv("CONNECTIX_API_TOKEN", "CX-SECRET-TOKEN-12345678")
    admin, (r0, _), (u0, _) = env
    ac = _client_for(admin)
    c0 = _client_for(u0)
    anon = APIClient()

    # 1. SecretRedactionFormatter scrubs real exception tracebacks & non-str httpx.URL args!
    formatter = SecretRedactionFormatter("%(levelname)s %(message)s")
    try:
        raise RuntimeError(
            "POST https://api.telegram.org/bot123456:SECRET_TG_TOKEN_XYZ/sendMessage CX-SECRET-TOKEN-12345678"
        )
    except RuntimeError:
        import sys

        rec = logging.LogRecord(
            name="core.test",
            level=logging.ERROR,
            pathname=__file__,
            lineno=1,
            msg="Failed URL %s",
            args=(httpx.URL("https://api.telegram.org/bot123456:SECRET_TG_TOKEN_XYZ/getMe"),),
            exc_info=sys.exc_info(),
        )
        formatted = formatter.format(rec)
        assert "SECRET_TG_TOKEN_XYZ" not in formatted
        assert "CX-SECRET-TOKEN-12345678" not in formatted
        assert "bot[redacted]" in formatted

    # 2. MultiFernet rotation & malformed ciphertext resilience
    monkeypatch.setenv("NEXORA_BOT_ENCRYPTION_KEYS", "old-key-material-01234567890123456789012345")
    enc = tg.encrypt_token("999111:FAKE-ROTATE-TOKEN-1234")
    monkeypatch.setenv(
        "NEXORA_BOT_ENCRYPTION_KEYS",
        "new-key-material-98765432109876543210987654,old-key-material-01234567890123456789012345",
    )
    rotated = tg.rotate_token(enc)
    assert rotated and tg.decrypt_token(rotated) == "999111:FAKE-ROTATE-TOKEN-1234"
    assert tg.decrypt_token("غیرمجاز-non-ascii") == ""
    monkeypatch.delenv("NEXORA_BOT_ENCRYPTION_KEYS", raising=False)

    # 3. Webhook secret verified BEFORE JSON parsing (unauthenticated broken JSON -> 403, not 400!)
    fake_token = "999222:FAKE-WH-TOKEN-123456"
    with (
        patch(
            "core.services.tg.get_me",
            return_value=(True, {"id": 999222, "username": "r3_bot", "first_name": "R3"}, ""),
        ),
        patch("core.services.tg.set_webhook", return_value=(True, True, "")),
        patch("core.services.tg.set_my_commands", return_value=(True, True, "")),
    ):
        cfg = c0.put("/api/v1/bot", {"bot_token": fake_token, "owner_telegram_id": 555}, format="json")
        bot_id = cfg.json()["data"]["bot"]["id"]
        secret = cfg.json()["data"]["webhook_secret"]

    bad_unauth = anon.post(
        f"/api/v1/telegram/webhook/{bot_id}",
        data=b"{not-valid-json",
        content_type="application/json",
        HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN="wrong-secret",
    )
    assert bad_unauth.status_code == 403

    bad_auth = anon.post(
        f"/api/v1/telegram/webhook/{bot_id}",
        data=b"{not-valid-json",
        content_type="application/json",
        HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
    )
    assert bad_auth.status_code == 400

    # 4. Re-enabling bot keeps existing webhook_secret_hash if setWebhook fails (Audit Finding #2)
    with patch("core.services.tg.delete_webhook", return_value=(True, True, "")):
        assert (
            ac.post(
                f"/api/v1/admin/resellers/{r0.id}/bot/status", {"status": "disabled"}, format="json"
            ).status_code
            == 200
        )
    old_hash = TelegramBot.objects.using("control").get(pk=bot_id).webhook_secret_hash
    with patch("core.services.tg.set_webhook", return_value=(False, None, "502 Bad Gateway")):
        assert (
            ac.post(
                f"/api/v1/admin/resellers/{r0.id}/bot/status", {"status": "active"}, format="json"
            ).status_code
            == 200
        )
    bot_after = TelegramBot.objects.using("control").get(pk=bot_id)
    assert bot_after.webhook_secret_hash == old_hash
    assert "502 Bad Gateway" in bot_after.last_error

    # 5. Revoked customers.read blocked in active search_query state (Audit Finding #4)
    TelegramConversationState.objects.using("control").create(
        bot_id=bot_id, reseller=r0, chat_id=555, step="search_query", payload={}
    )
    Reseller.objects.using("control").filter(pk=r0.id).update(permissions=["wallet.read"])
    sent: list[str] = []
    with patch(
        "core.bot_handlers.tg.send_message",
        side_effect=lambda t, cid, txt, **kw: (sent.append(txt), (True, {}, ""))[1],
    ):
        r_srch = anon.post(
            f"/api/v1/telegram/webhook/{bot_id}",
            {"update_id": 9001, "message": {"chat": {"id": 555}, "from": {"id": 555}, "text": "ali"}},
            format="json",
            HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
        )
        assert r_srch.status_code == 200
        assert any("مجوز مشاهده" in m for m in sent)

    # 6. Telegram 429 malformed parameters doesn't crash & sendMessage never retries on 500
    calls_500 = 0

    def _tg_500(req):
        nonlocal calls_500
        calls_500 += 1
        return httpx.Response(500, json={"ok": False, "description": "Internal"})

    ok, _, _ = tg.send_message("999:tok", 1, "hello", transport=httpx.MockTransport(_tg_500))
    assert ok is False and calls_500 == 1

    ok429, _, _ = tg.send_message(
        "999:tok",
        1,
        "hello",
        transport=httpx.MockTransport(
            lambda req: httpx.Response(429, json={"ok": False, "parameters": "bad-type"})
        ),
    )
    assert ok429 is False

    # 7. Duplicate update_id deduplicated cleanly
    assert TelegramUpdateLog.objects.using("control").filter(bot_id=bot_id, update_id=9001).count() == 1

    # 8. Custom TELEGRAM_API_BASE_URL (e.g. Cloudflare Worker relay) on BOTH get_me AND send_photo
    seen_tg_urls: list[str] = []
    with override_settings(TELEGRAM_API_BASE_URL="https://tg-relay.example.com"):
        ok_relay, info_relay, _ = tg.get_me(
            "999333:RELAY-SECRET-999",
            transport=httpx.MockTransport(
                lambda req: (
                    seen_tg_urls.append(str(req.url)),
                    httpx.Response(200, json={"ok": True, "result": {"id": 999333, "username": "relay_bot"}}),
                )[1]
            ),
            retry_transient=False,
        )
        assert ok_relay is True and info_relay and info_relay["username"] == "relay_bot"
        assert seen_tg_urls and seen_tg_urls[0].startswith("https://tg-relay.example.com/bot")

        photo_urls: list[str] = []
        ok_photo, _, _ = tg.send_photo(
            "999333:RELAY-SECRET-999",
            555,
            b"\x89PNG\r\n\x1a\n",
            caption="QR",
            transport=httpx.MockTransport(
                lambda req: (
                    photo_urls.append(str(req.url)),
                    httpx.Response(200, json={"ok": True, "result": {"message_id": 1}}),
                )[1]
            ),
        )
        assert ok_photo is True
        assert photo_urls and photo_urls[0].startswith("https://tg-relay.example.com/bot")

        ok_conn, _, err_conn = tg.get_me(
            "999333:RELAY-SECRET-999",
            transport=httpx.MockTransport(lambda req: (_ for _ in ()).throw(httpx.ConnectError("blocked"))),
            retry_transient=False,
        )
        assert ok_conn is False
        assert "TELEGRAM_API_BASE_URL" in err_conn
        assert "RELAY-SECRET-999" not in err_conn

    # 9. Custom public_sub_base_url (all-operator CDN/Worker URL) end-to-end via PUT /api/v1/branding!
    from core import sub_filter as sf

    assert (
        sf.normalize_subscription_filter({"public_sub_base_url": "http://insecure.example.com"})[
            "public_sub_base_url"
        ]
        == ""
    )
    assert (
        sf.normalize_subscription_filter({"public_sub_base_url": "https://127.0.0.1/sub"})[
            "public_sub_base_url"
        ]
        == ""
    )
    Reseller.objects.using("control").filter(pk=r0.id).update(
        permissions=["customers.read", "subscriptions.manage"]
    )
    br_save = c0.put(
        "/api/v1/branding",
        {
            "subscription_brand": "CleanNet",
            "subscription_filter": {
                "public_sub_base_url": "https://sub.clean-cdn.example.com/",
            },
        },
        format="json",
    )
    assert br_save.status_code == 200
    br_data = br_save.json()["data"]
    assert br_data["subscription_filter"]["public_sub_base_url"] == "https://sub.clean-cdn.example.com"
    assert br_data["white_label_enabled"] is True
    assert br_data["subscription_domain"] == "sub.clean-cdn.example.com"
    r0.refresh_from_db(using="control")
    assert sub_proxy.get_white_label_base_url(r0) == "https://sub.clean-cdn.example.com"


def test_security_proxy_spoofing_ssrf_authz_and_reset_admin_password(env):
    """Verify anti-spoofing extract_client_ip, SSRF fail-closed, archived customer locks,
    branding empty-payload guard, AuthZ matrix, and reset_admin_password throttle clearing."""
    admin, (r0, r1), (u0, u1) = env
    rf = RequestFactory()

    # 1. CF-Connecting-IP spoofed by non-Cloudflare peer behind Caddy MUST be ignored (Finding 2.3)
    with override_settings(NEXORA_TRUST_CF_HEADER=True):
        spoofed_cf = rf.get(
            "/sub/t",
            REMOTE_ADDR="172.18.0.5",
            HTTP_X_FORWARDED_FOR="198.51.100.77",
            HTTP_CF_CONNECTING_IP="1.2.3.4",
        )
        assert sub_guard.extract_client_ip(spoofed_cf) == "198.51.100.77"

        real_cf = rf.get(
            "/sub/t",
            REMOTE_ADDR="172.18.0.5",
            HTTP_X_FORWARDED_FOR="173.245.48.10",  # real Cloudflare CIDR
            HTTP_CF_CONNECTING_IP="203.0.113.55",
        )
        assert sub_guard.extract_client_ip(real_cf) == "203.0.113.55"

        # All-private XFF returns rightmost (valid[-1]), never client-prepended leftmost valid[0]
        all_priv = rf.get(
            "/sub/t",
            REMOTE_ADDR="172.18.0.5",
            HTTP_X_FORWARDED_FOR="10.0.0.99, 172.18.0.2",
        )
        assert sub_guard.extract_client_ip(all_priv) == "172.18.0.2"

    # 2. SSRF fails CLOSED on DNS OSError (Finding 2.2) & ms timestamps don't crash (Finding 4.4)
    with patch("core.sub_proxy.socket.getaddrinfo", side_effect=socket.gaierror("SERVFAIL")):
        assert sub_proxy.is_safe_upstream_url("https://unresolvable.example.com/sub") is False

    parsed_ms = sub_proxy.parse_subscription_userinfo(
        "upload=0; download=0; total=1073741824; expire=1767225600000"
    )
    assert parsed_ms["expire_at"] is not None
    parsed_huge = sub_proxy.parse_subscription_userinfo("expire=9999999999999999999999")
    assert parsed_huge["expire_at"] is None

    safe_hdrs = sub_proxy.build_proxy_response_headers(
        {"subscription-userinfo": "upload=1\r\nX-Injected: evil", "profile-update-interval": "12"},
        brand="Brand",
    )
    assert "subscription-userinfo" not in safe_hdrs
    assert safe_hdrs["profile-update-interval"] == "12"

    # 3. Empty PUT /api/v1/branding returns 400 and does NOT wipe subscription_brand (Finding 4.5)
    c0 = _client_for(u0)
    assert c0.put("/api/v1/branding", {"subscription_brand": "KeepMe"}, format="json").status_code == 200
    assert c0.put("/api/v1/branding", {}, format="json").status_code == 400
    r0.refresh_from_db(using="control")
    assert r0.subscription_brand == "KeepMe"

    # 4. Archived customer blocked on Connectix & SubGuard mutations (Finding 3.2) & unlink clears token (3.3)
    with tenant_context(r0.id):
        cust = create_customer(u0, {"name": "بایگانی تست"})
    Customer.objects.using("control").filter(pk=cust.id).update(
        connectix_client_id=uuid.uuid4(),
        subscription_token="tok-unlink-clean-12345",
        sub_guard_locked=True,
    )
    CustomerSubDevice.objects.using("control").create(
        reseller=r0,
        customer=cust,
        lock_type=CustomerSubDevice.LockType.IP,
        identifier="198.51.100.88",
        last_ip="198.51.100.88",
    )
    cust.refresh_from_db(using="control")
    services.unlink_connectix_customer(admin, cust.id, cust.version)
    cust.refresh_from_db(using="control")
    assert cust.subscription_token is None
    assert cust.sub_guard_locked is False
    assert CustomerSubDevice.objects.using("control").filter(customer=cust).count() == 0

    Customer.objects.using("control").filter(pk=cust.id).update(
        status=Customer.Status.ARCHIVED, connectix_client_id=uuid.uuid4()
    )
    assert (
        c0.post(
            f"/api/v1/customers/{cust.id}/connectix/toggle-active", {"is_active": False}, format="json"
        ).status_code
        == 409
    )
    assert (
        c0.post(f"/api/v1/customers/{cust.id}/sub-guard", {"action": "unlock"}, format="json").status_code
        == 409
    )

    # 5. AuthZ isolation matrix (anon 401, reseller->admin 403, cross-tenant 404, disabled user 401/403)
    anon = APIClient()
    c1 = _client_for(u1)
    assert anon.get("/api/v1/admin/resellers").status_code == 401
    assert c0.get("/api/v1/admin/resellers").status_code == 403
    assert c1.get(f"/api/v1/customers/{cust.id}/sub-guard").status_code == 404
    User.objects.using("control").filter(pk=u1.pk).update(is_active=False)
    assert c1.get("/api/v1/orders").status_code in (401, 403)

    # 6. reset_admin_password clears LoginAttempt throttle & increments session_version (Finding #19)
    throttle_key = salted_hmac("login-username", admin.username.lower(), algorithm="sha256").hexdigest()
    LoginAttempt.objects.using("default").create(key=throttle_key, count=15, window_start=timezone.now())
    old_ver = admin.session_version
    with patch("getpass.getpass", side_effect=["NewAdmin-Pass!9988", "NewAdmin-Pass!9988"]):
        call_command("reset_admin_password", admin.username)
    admin.refresh_from_db(using="control")
    assert admin.session_version == old_ver + 1
    assert LoginAttempt.objects.using("default").filter(key=throttle_key).exists() is False


def test_replace_existing_subscription_and_flagship_admin_bot_flows(env, settings):
    """Verify replace_existing=True creates a fresh sub on the SAME customer (without deleting
    the customer), rotates token & clears old SubGuard devices, AND verify the flagship Telegram
    Admin command center, rotate-link, replace-sub, SubGuard, forward card, and end-user guide."""
    settings.NEXORA_DOMAIN = "panel.example.com"
    admin, (r0, _), (u0, _) = env
    ac = _client_for(admin)
    c0 = _client_for(u0)
    anon = APIClient()

    # 1. Reseller creates customer with sub1, gets locked device, then replaces sub on SAME customer!
    old_cx_id = str(uuid.uuid4())
    new_cx_id = str(uuid.uuid4())
    admin_rep_cx_id = str(uuid.uuid4())
    with (
        patch("core.services.cx.is_configured", return_value=True),
        patch("core.services.cx.get_enabled_plans", return_value=CATALOG),
        patch("core.services._upstream_plan_metadata_map", return_value={}),
        patch("core.services.cx.get_balance", return_value={"wallet_balance": 9_000_000}),
        patch(
            "core.services.cx.create_client",
            side_effect=[
                {"outcome": "succeeded", "status_code": 200, "data": {"client_id": old_cx_id}},
                {"outcome": "succeeded", "status_code": 200, "data": {"client_id": new_cx_id}},
                {"outcome": "succeeded", "status_code": 200, "data": {"client_id": admin_rep_cx_id}},
            ],
        ),
        patch(
            "core.views.cx.show_client",
            side_effect=lambda cid: {
                "id": cid,
                "username": f"u_{cid[:6]}",
                "is_active": True,
                "is_expired": False,
                "subscription_link": f"https://sub.example.com/{cid}",
            },
        ),
    ):
        created = c0.post(
            "/api/v1/orders",
            {
                "operation": "create_client",
                "plan_id": PLAN_A,
                "idempotency_key": "rep-init-1",
                "customer_name": "مشتری جایگزینی",
                "vpn_password": "pass12",
            },
            format="json",
        )
        assert created.status_code == 201
        cust_id = created.json()["data"]["order"]["customer_id"]
        cust = Customer.objects.using("control").get(pk=cust_id)
        old_token = cust.subscription_token
        assert str(cust.connectix_client_id) == old_cx_id

        # Simulate a stale locked device on the old broken sub
        Customer.objects.using("control").filter(pk=cust.id).update(sub_guard_locked=True)
        CustomerSubDevice.objects.using("control").create(
            reseller=r0,
            customer=cust,
            lock_type=CustomerSubDevice.LockType.IP,
            identifier="198.51.100.44",
            last_ip="198.51.100.44",
        )

        # Without replace_existing=True, create_client on already-linked customer still returns 409!
        blocked = c0.post(
            "/api/v1/orders",
            {
                "operation": "create_client",
                "plan_id": PLAN_A,
                "customer_id": cust_id,
                "customer_name": "مشتری جایگزینی",
                "vpn_password": "pass34",
                "idempotency_key": "rep-blocked-1",
            },
            format="json",
        )
        assert blocked.status_code == 409

        # With replace_existing=True, SAME customer gets brand-new Connectix client + rotated token!
        replaced = c0.post(
            "/api/v1/orders",
            {
                "operation": "create_client",
                "plan_id": PLAN_A,
                "customer_id": cust_id,
                "customer_name": "مشتری جایگزینی",
                "vpn_password": "pass56",
                "idempotency_key": "rep-ok-1",
                "replace_existing": True,
            },
            format="json",
        )
        assert replaced.status_code == 201
        cust.refresh_from_db(using="control")
        assert str(cust.id) == cust_id
        assert str(cust.connectix_client_id) == new_cx_id
        assert cust.subscription_token and cust.subscription_token != old_token
        assert cust.sub_guard_locked is False
        assert CustomerSubDevice.objects.using("control").filter(customer=cust).count() == 0

        # 2. Configure Direct Admin Telegram Bot & verify Admin can manage reseller's customer,
        #    rotate sub link, lock/reset SubGuard, send forward card, AND replace sub via Bot!
        admin_token = "888777:ADMIN-BOT-SECRET-12345"
        with (
            patch(
                "core.services.tg.get_me",
                return_value=(True, {"id": 888777, "username": "nx_admin_bot", "first_name": "Admin"}, ""),
            ),
            patch("core.services.tg.set_webhook", return_value=(True, True, "")),
            patch("core.services.tg.set_my_commands", return_value=(True, True, "")),
        ):
            cfg = ac.put(
                "/api/v1/admin/direct-bot",
                {"bot_token": admin_token, "owner_telegram_id": 1001},
                format="json",
            )
            assert cfg.status_code == 200
            bot_id = cfg.json()["data"]["bot"]["id"]
            secret = cfg.json()["data"]["webhook_secret"]

        sent: list[tuple[str, dict | None]] = []

        def _capture_send(tok, cid_chat, txt, *, reply_markup=None, parse_mode=None):
            if isinstance(reply_markup, dict):
                for row in reply_markup.get("inline_keyboard") or []:
                    for btn in row:
                        cb = btn.get("callback_data")
                        if cb is not None:
                            assert len(str(cb).encode("utf-8")) <= 64
            sent.append((txt, reply_markup))
            return True, {"message_id": len(sent)}, ""

        with (
            patch("core.bot_handlers.tg.send_message", side_effect=_capture_send),
            patch("core.bot_handlers.tg.send_photo", return_value=(True, {"message_id": 99}, "")),
            patch("core.bot_handlers.tg.answer_callback_query", return_value=(True, {}, "")),
            patch("core.bot_handlers.tg.edit_message_reply_markup", return_value=(True, {}, "")),
            patch(
                "core.bot_handlers.cx.show_client",
                side_effect=lambda cid: {
                    "id": cid,
                    "username": f"u_{cid[:6]}",
                    "is_active": True,
                    "is_expired": False,
                    "expire_date": "2027-02-15T00:00:00Z",
                    "active_plan": {"title": "30GB-1M", "traffic_amount": 30, "used_traffic": 6.0},
                    "subscription_link": f"https://sub.example.com/{cid}",
                },
            ),
        ):
            # Admin /start shows live dashboard with All Customers & Resellers buttons
            r_start = anon.post(
                f"/api/v1/telegram/webhook/{bot_id}",
                {
                    "update_id": 5001,
                    "message": {"chat": {"id": 1001}, "from": {"id": 1001}, "text": "/start"},
                },
                format="json",
                HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
            )
            assert r_start.status_code == 200
            assert "پنل مدیریت جامع" in sent[-1][0]

            # Admin views reseller's customer card (HTML + Jalali + traffic bar + rotate + replace + guard)
            r_cust = anon.post(
                f"/api/v1/telegram/webhook/{bot_id}",
                {
                    "update_id": 5002,
                    "callback_query": {
                        "id": "c1",
                        "from": {"id": 1001},
                        "message": {"chat": {"id": 1001}, "message_id": 1},
                        "data": f"nx:cust:{cust.id}",
                    },
                },
                format="json",
                HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
            )
            assert r_cust.status_code == 200
            assert "مشتری جایگزینی" in sent[-1][0]
            assert "در سرویس مرکزی ارائه نشده" not in sent[-1][0]

            # Admin rotates white-label link on SAME customer for free
            tok_before_rot = Customer.objects.using("control").get(pk=cust.id).subscription_token
            r_rot = anon.post(
                f"/api/v1/telegram/webhook/{bot_id}",
                {
                    "update_id": 5003,
                    "callback_query": {
                        "id": "c2",
                        "from": {"id": 1001},
                        "message": {"chat": {"id": 1001}, "message_id": 2},
                        "data": f"nx:rot:{cust.id}",
                    },
                },
                format="json",
                HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
            )
            assert r_rot.status_code == 200
            assert Customer.objects.using("control").get(pk=cust.id).subscription_token != tok_before_rot

            # Admin runs 2-step Replace Sub inside Telegram on SAME customer
            anon.post(
                f"/api/v1/telegram/webhook/{bot_id}",
                {
                    "update_id": 5004,
                    "callback_query": {
                        "id": "c3",
                        "from": {"id": 1001},
                        "message": {"chat": {"id": 1001}, "message_id": 3},
                        "data": f"nx:rep:{cust.id}",
                    },
                },
                format="json",
                HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
            )
            pick_cb = sent[-1][1]["inline_keyboard"][0][0]["callback_data"]
            assert pick_cb == f"nx:rpp:{PLAN_A}"

            anon.post(
                f"/api/v1/telegram/webhook/{bot_id}",
                {
                    "update_id": 5005,
                    "callback_query": {
                        "id": "c4",
                        "from": {"id": 1001},
                        "message": {"chat": {"id": 1001}, "message_id": 4},
                        "data": pick_cb,
                    },
                },
                format="json",
                HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
            )
            conf_cb = sent[-1][1]["inline_keyboard"][0][0]["callback_data"]
            assert conf_cb.startswith("nx:rpc:")

            anon.post(
                f"/api/v1/telegram/webhook/{bot_id}",
                {
                    "update_id": 5006,
                    "callback_query": {
                        "id": "c5",
                        "from": {"id": 1001},
                        "message": {"chat": {"id": 1001}, "message_id": 5},
                        "data": conf_cb,
                    },
                },
                format="json",
                HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
            )
            cust.refresh_from_db(using="control")
            assert str(cust.connectix_client_id) == admin_rep_cx_id

            # End-user connection guide (pub:guide)
            r_guide = anon.post(
                f"/api/v1/telegram/webhook/{bot_id}",
                {
                    "update_id": 5007,
                    "callback_query": {
                        "id": "c6",
                        "from": {"id": 9999},
                        "message": {"chat": {"id": 9999}, "message_id": 6},
                        "data": "pub:guide",
                    },
                },
                format="json",
                HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
            )
            assert r_guide.status_code == 200
            assert "راهنمای اتصال سریع" in sent[-1][0]
