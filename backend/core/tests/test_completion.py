"""Regression checks for final review, funding and private Telegram delivery."""

from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest.mock import patch

import httpx
import pytest
from django.db import DatabaseError, close_old_connections, transaction

from core import telegram as tg
from core.db import tenant_context
from core.models import Customer, PurchaseOrder, Reseller, TelegramBot, WalletJournal, WalletRechargeRequest
from core.tests.test_phase2_wallet_and_mapping import accounts as accounts
from core.tests.test_phase2_wallet_and_mapping import client_for
from core.tests.test_phase3_provisioning import PLAN_CATALOG, PLAN_ID

pytestmark = pytest.mark.django_db(transaction=True, databases=["default", "control", "migration"])


def test_manual_recharge_is_scoped_idempotent_and_requires_admin_verification(accounts):
    admin, resellers, users, _ = accounts
    c0, c1, ac = client_for(users[0]), client_for(users[1]), client_for(admin)
    path = "/api/v1/wallet/recharge-requests"
    data = {"amount_toman": 180000, "reference": "receipt-test-001", "note": "manual review"}
    created = c0.post(path, data, format="json")
    assert created.status_code == 201
    pk = created.json()["data"]["id"]
    assert c0.post(path, data, format="json").status_code == 200
    assert c0.post(path, {**data, "amount_toman": 1}, format="json").status_code == 409
    assert c0.get("/api/v1/wallet").json()["data"]["summary"]["available"] == 0
    assert c1.get(path).json()["data"] == []
    with tenant_context(resellers[1].id):
        assert not WalletRechargeRequest.objects.filter(pk=pk).exists()
    review = f"/api/v1/admin/recharge-requests/{pk}/review"
    decision = {"outcome": "approved", "review_note": "Bank receipt independently checked"}
    assert c1.post(review, decision, format="json").status_code == 403
    assert ac.post(review, {**decision, "review_note": ""}, format="json").status_code == 400
    assert ac.post(review, decision, format="json").status_code == 200
    assert ac.post(review, decision, format="json").status_code == 200
    assert c0.get("/api/v1/wallet").json()["data"]["summary"]["available"] == 180000
    assert WalletJournal.objects.using("control").filter(reference=f"recharge:{pk}").count() == 1
    assert ac.post(review, {**decision, "outcome": "rejected"}, format="json").status_code == 409
    with pytest.raises(DatabaseError), transaction.atomic(using="control"):
        WalletRechargeRequest.objects.using("control").filter(pk=pk).update(amount_toman=900000)


def test_concurrent_recharge_approvals_credit_exactly_once(accounts):
    admin, _, users, _ = accounts
    result = client_for(users[0]).post(
        "/api/v1/wallet/recharge-requests",
        {"amount_toman": 250000, "reference": "concurrent-recharge", "note": ""},
        format="json",
    )
    pk = result.json()["data"]["id"]
    barrier = Barrier(2)

    def approve():
        close_old_connections()
        try:
            c = client_for(admin)
            barrier.wait(timeout=10)
            return c.post(
                f"/api/v1/admin/recharge-requests/{pk}/review",
                {"outcome": "approved", "review_note": "Confirmed independently"},
                format="json",
            ).status_code
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert list(pool.map(lambda _: approve(), range(2))) == [200, 200]
    assert client_for(users[0]).get("/api/v1/wallet").json()["data"]["summary"]["available"] == 250000
    assert WalletJournal.objects.using("control").filter(reference=f"recharge:{pk}").count() == 1


def test_rejected_recharge_does_not_change_balance_and_input_limits(accounts):
    admin, _, users, _ = accounts
    c, ac = client_for(users[0]), client_for(admin)
    path = "/api/v1/wallet/recharge-requests"
    for amount in (0, -1, 10_000_000_001):
        assert (
            c.post(path, {"amount_toman": amount, "reference": "invalid-amount"}, format="json").status_code
            == 400
        )
    assert (
        c.post(
            path, {"amount_toman": 1, "reference": "field-injection", "status": "approved"}, format="json"
        ).status_code
        == 400
    )
    row = c.post(path, {"amount_toman": 1000, "reference": "rejected-request"}, format="json").json()["data"]
    assert (
        ac.post(
            f"/api/v1/admin/recharge-requests/{row['id']}/review",
            {"outcome": "rejected", "review_note": "No confirmed receipt"},
            format="json",
        ).status_code
        == 200
    )
    assert c.get("/api/v1/wallet").json()["data"]["summary"]["available"] == 0
    for i in range(10):
        assert (
            c.post(path, {"amount_toman": 1, "reference": f"pending-{i:04}"}, format="json").status_code
            == 201
        )
    assert (
        c.post(path, {"amount_toman": 1, "reference": "pending-over-limit"}, format="json").status_code == 409
    )


def test_telegram_never_sends_sensitive_information_or_pairs_in_groups(accounts):
    _, resellers, users, _ = accounts
    secret, hashed = tg.generate_webhook_secret()
    bot = TelegramBot.objects.using("control").create(
        reseller=resellers[0],
        status="active",
        encrypted_token=tg.encrypt_token("fake-token"),
        webhook_secret_hash=hashed,
        owner_telegram_id=777,
    )
    from rest_framework.test import APIClient

    client = APIClient()
    with (
        patch("core.bot_handlers.tg.send_message") as send,
        patch("core.bot_handlers.cx.show_client") as upstream,
    ):
        for i, command in enumerate(("/wallet", "/status", "/link NX-AAAA1111")):
            response = client.post(
                f"/api/v1/telegram/webhook/{bot.id}",
                {"update_id": i, "message": {"chat": {"id": -100123}, "from": {"id": 777}, "text": command}},
                format="json",
                HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
            )
            assert response.status_code == 200
            assert response.json()["ignored"] == "private_chat_required"
        send.assert_not_called()
        upstream.assert_not_called()


def test_telegram_network_errors_and_provider_descriptions_never_expose_token(caplog):
    token = "999999:synthetic-sensitive-token"

    def fail(request):
        raise httpx.ConnectError(f"failed URL {request.url}", request=request)

    transport = httpx.MockTransport(fail)
    for invoke in (
        lambda: tg.get_me(token, transport=transport),
        lambda: tg.send_photo(token, 1, b"png", transport=transport),
    ):
        ok, _, error = invoke()
        assert ok is False
        assert token not in error
    assert token not in caplog.text
    echoed = httpx.MockTransport(
        lambda request: httpx.Response(400, json={"ok": False, "description": token})
    )
    assert token not in tg.get_me(token, transport=echoed)[2]


def test_unknown_creation_reserves_quota_and_requires_verified_mapping_for_success(accounts):
    admin, resellers, users, customers = accounts
    c, ac = client_for(users[0]), client_for(admin)
    tenant = resellers[0]
    Reseller.objects.using("control").filter(pk=tenant.id).update(max_customers=2)
    order = PurchaseOrder.objects.using("control").create(
        reseller=tenant,
        actor=users[0],
        operation="create_client",
        status="unknown",
        plan_id=PLAN_ID,
        plan_title="Recovered plan",
        amount_toman=0,
        idempotency_key="unknown-capacity",
        request_fingerprint="regression",
    )
    # One existing customer + one uncertain upstream creation consumes both slots.
    assert c.post("/api/v1/customers", {"name": "Over capacity"}, format="json").status_code == 409
    payload = {
        "operation": "create_client",
        "plan_id": PLAN_ID,
        "customer_name": "Second pending",
        "vpn_password": "pass99",
        "idempotency_key": "quota-second",
    }
    with (
        patch("core.services.cx.is_configured", return_value=True),
        patch("core.services.cx.get_enabled_plans", return_value=PLAN_CATALOG),
        patch("core.services.cx.get_balance", return_value={}),
        patch("core.services.cx.create_client") as upstream,
    ):
        assert c.post("/api/v1/orders", payload, format="json").status_code == 409
        upstream.assert_not_called()
    path = f"/api/v1/admin/orders/{order.id}/resolve"
    assert (
        ac.post(path, {"outcome": "succeeded", "reason": "Checked provider"}, format="json").status_code
        == 400
    )
    import uuid

    cid = str(uuid.uuid4())
    data = {"outcome": "succeeded", "reason": "Checked provider", "connectix_client_id": cid}
    with patch("core.services.cx.show_client", return_value=None):
        assert ac.post(path, data, format="json").status_code == 400
    order.refresh_from_db(using="control")
    assert order.status == "unknown"
    with patch(
        "core.services.cx.show_client",
        return_value={"id": cid, "username": "recovered-user", "name": "Recovered customer"},
    ):
        resolved = ac.post(path, data, format="json")
    assert resolved.status_code == 200
    assert resolved.json()["data"]["customer_id"] is not None
    assert Customer.objects.using("control").get(connectix_client_id=cid).reseller_id == tenant.id


def test_revoked_permission_during_catalog_fetch_prevents_any_reservation(accounts):
    _, resellers, users, customers = accounts

    def revoke():
        Reseller.objects.using("control").filter(pk=resellers[0].id).update(permissions=["customers.read"])
        return {}

    with (
        patch("core.services.cx.is_configured", return_value=True),
        patch("core.services.cx.get_enabled_plans", return_value=PLAN_CATALOG),
        patch("core.services.cx.get_balance", side_effect=revoke),
        patch("core.services.cx.create_client") as upstream,
    ):
        result = client_for(users[0]).post(
            "/api/v1/orders",
            {
                "operation": "create_client",
                "plan_id": PLAN_ID,
                "customer_name": "Forbidden",
                "vpn_password": "pass99",
                "idempotency_key": "permission-revoked",
            },
            format="json",
        )
    assert result.status_code == 403
    upstream.assert_not_called()
    assert not PurchaseOrder.objects.using("control").filter(reseller=resellers[0]).exists()


def test_preview_static_server_never_serves_workspace_files(tmp_path):
    from scripts.preview import preview_application

    (tmp_path / "dist").mkdir()
    (tmp_path / "dist" / "index.html").write_text("<html><head></head></html>")
    (tmp_path / "secret.txt").write_text("private-test-secret")
    app = preview_application(lambda e, s: [], tmp_path / "dist")
    for path in ("/../secret.txt", "/%2e%2e/secret.txt"):
        response = []
        result = app(
            {"PATH_INFO": path, "REQUEST_METHOD": "GET"}, lambda status, headers: response.append(status)
        )
        assert response == ["404 Not Found"]
        assert not result
    response = []
    body = app(
        {"PATH_INFO": "/", "REQUEST_METHOD": "GET"},
        lambda status, headers: response.append((status, dict(headers))),
    )
    assert response[0][0] == "200 OK"
    assert response[0][1]["Cache-Control"] == "no-store"
    assert b"nexora-preview" in b"".join(body)


def test_new_order_idempotency_covers_contact_details_and_password_without_storing_plaintext(accounts):
    import uuid

    _, _, users, _ = accounts
    c = client_for(users[0])
    plan = {**PLAN_CATALOG[0], "sell_price": 0}
    payload = {
        "operation": "create_client",
        "plan_id": PLAN_ID,
        "customer_name": "Fingerprint",
        "vpn_password": "pass99",
        "phone": "09120000000",
        "idempotency_key": "full-payload-key",
    }
    with (
        patch("core.services.cx.is_configured", return_value=True),
        patch("core.services.cx.get_enabled_plans", return_value=[plan]),
        patch("core.services.cx.get_balance", return_value={}),
        patch(
            "core.services.cx.create_client",
            return_value={
                "outcome": "succeeded",
                "status_code": 200,
                "data": {"client_id": str(uuid.uuid4())},
                "message": "ok",
            },
        ) as upstream,
    ):
        assert c.post("/api/v1/orders", payload, format="json").status_code == 201
        assert c.post("/api/v1/orders", payload, format="json").status_code == 200
        for changed in (
            {"phone": "09121111111"},
            {"vpn_password": "other99"},
            {"email": "other@example.invalid"},
        ):
            assert c.post("/api/v1/orders", {**payload, **changed}, format="json").status_code == 409
        assert upstream.call_count == 1
    order = PurchaseOrder.objects.using("control").get(idempotency_key="full-payload-key")
    assert len(order.request_fingerprint) == 64
    assert "pass99" not in order.request_fingerprint


def test_customer_read_permission_does_not_grant_financial_bot_or_subscription_access(accounts):
    _, resellers, users, customers = accounts
    Reseller.objects.using("control").filter(pk=resellers[0].id).update(permissions=["customers.read"])
    c = client_for(users[0])
    for path in (
        "/wallet",
        "/wallet/recharge-requests",
        "/orders",
        "/plans",
        "/plans/history",
        "/bot",
        "/reports",
        f"/customers/{customers[0].id}/connectix",
    ):
        assert c.get("/api/v1" + path).status_code == 403, path
    for path, payload in (
        ("/wallet/recharge-requests", {"amount_toman": 1000, "reference": "no-permission"}),
        ("/bot/pairing-code", {}),
        (f"/customers/{customers[0].id}/connectix/toggle-active", {"is_active": False}),
        ("/plans/retail-pricing", {"plans": []}),
    ):
        response = (
            c.put("/api/v1" + path, payload, format="json")
            if "retail-pricing" in path
            else c.post("/api/v1" + path, payload, format="json")
        )
        assert response.status_code == 403, path
    dash = c.get("/api/v1/dashboard").json()["data"]
    assert dash["wallet"] is None
    assert dash["subscriptions"] is None
    assert dash["financial_summary"] is None
    assert dash["telegram"] is None
    assert dash["connectix"]["reason"] == "permission_denied"
    assert c.get("/api/v1/customers").status_code == 200


def test_telegram_operator_cannot_bypass_revoked_wallet_and_order_grants(accounts):
    _, resellers, _, _ = accounts
    secret, hashed = tg.generate_webhook_secret()
    bot = TelegramBot.objects.using("control").create(
        reseller=resellers[0],
        status="active",
        encrypted_token=tg.encrypt_token("synthetic-test-token"),
        webhook_secret_hash=hashed,
        owner_telegram_id=777,
    )
    Reseller.objects.using("control").filter(pk=resellers[0].id).update(permissions=["customers.read"])
    from rest_framework.test import APIClient

    anon = APIClient()
    with patch("core.bot_handlers.tg.send_message", return_value=(True, {}, "")) as send:
        for uid, command in enumerate(("/wallet", "/orders", "/order1")):
            response = anon.post(
                f"/api/v1/telegram/webhook/{bot.id}",
                {"update_id": uid, "message": {"chat": {"id": 777}, "from": {"id": 777}, "text": command}},
                format="json",
                HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=secret,
            )
            assert response.status_code == 200
            assert "مجوز" in send.call_args.args[2]


def test_reseller_subscription_template_validation_and_isolation(accounts):
    _, resellers, users, _ = accounts
    r0 = client_for(users[0])
    r1 = client_for(users[1])

    # Default template is obsidian-orb
    initial0 = r0.get("/api/v1/branding")
    assert initial0.status_code == 200
    assert initial0.json()["data"]["subscription_template"] == "obsidian-orb"

    # Reject unknown template identifier server-side
    bad = r0.put(
        "/api/v1/branding",
        {"subscription_brand": "AlphaVIP", "subscription_template": "invalid-theme"},
        format="json",
    )
    assert bad.status_code == 400

    # Valid update applies strictly to Reseller 0 and never affects Reseller 1
    ok = r0.put(
        "/api/v1/branding",
        {"subscription_brand": "AlphaVIP", "subscription_template": "solar-ring"},
        format="json",
    )
    assert ok.status_code == 200
    assert ok.json()["data"]["subscription_brand"] == "AlphaVIP"
    assert ok.json()["data"]["subscription_template"] == "solar-ring"

    other = r1.get("/api/v1/branding")
    assert other.status_code == 200
    assert other.json()["data"]["subscription_template"] == "obsidian-orb"
    assert other.json()["data"]["subscription_brand"] == ""

    # Reseller 0 cannot modify Reseller 1 through admin endpoint
    forbidden = r0.patch(
        f"/api/v1/admin/resellers/{resellers[1].id}",
        {"subscription_template": "cyber-tunnel", "expected_version": resellers[1].version},
        format="json",
    )
    assert forbidden.status_code == 403


def test_subscription_filter_policy_isolation_and_admin_lock(accounts):
    admin_user, resellers, users, _ = accounts
    admin = client_for(admin_user)
    r0 = client_for(users[0])
    r1 = client_for(users[1])

    # Reseller 0 saves allowlist DE + IT; lock_resellers is silently ignored for non-admin
    res0 = r0.put(
        "/api/v1/branding",
        {
            "subscription_filter": {
                "enabled": True,
                "mode": "allow",
                "countries": ["DE", "IT"],
                "country_order": ["IT", "DE"],
                "only_healthy": True,
                "lock_resellers": True,
            }
        },
        format="json",
    )
    assert res0.status_code == 200
    d0 = res0.json()["data"]
    assert d0["subscription_filter"]["enabled"] is True
    assert d0["subscription_filter"]["countries"] == ["DE", "IT"]
    assert d0["subscription_filter"]["lock_resellers"] is False
    assert d0["effective_filter_source"] == "reseller"

    # Reseller 1 remains isolated and unaffected
    res1 = r1.get("/api/v1/branding")
    assert res1.status_code == 200
    assert res1.json()["data"]["subscription_filter"]["enabled"] is False
    assert res1.json()["data"]["effective_filter_source"] == "none"

    # Admin enables global filter + locks resellers
    adm = admin.put(
        "/api/v1/branding",
        {
            "subscription_filter": {
                "enabled": True,
                "mode": "allow",
                "countries": ["DE"],
                "lock_resellers": True,
            }
        },
        format="json",
    )
    assert adm.status_code == 200
    assert adm.json()["data"]["global_filter_locked"] is True

    # Reseller 0 now sees global_locked and cannot overwrite subscription_filter
    r0_after = r0.get("/api/v1/branding")
    assert r0_after.status_code == 200
    assert r0_after.json()["data"]["global_filter_locked"] is True
    assert r0_after.json()["data"]["effective_filter_source"] == "global_locked"
    assert r0_after.json()["data"]["effective_subscription_filter"]["countries"] == ["DE"]

    blocked = r0.put(
        "/api/v1/branding",
        {"subscription_filter": {"enabled": True, "mode": "allow", "countries": ["TR"]}},
        format="json",
    )
    assert blocked.status_code == 400

    # Scan nodes when reseller has no linked customer returns graceful empty sample
    scan_empty = r0.post("/api/v1/branding/scan-nodes", {"probe_health": False}, format="json")
    assert scan_empty.status_code == 200
    assert scan_empty.json()["data"]["has_sample"] is False
    assert scan_empty.json()["data"]["reason"] == "no_linked_customer"

    # Admin can scan directly from upstream Connectix clients even with zero local linked customers
    import base64

    import httpx

    fake_sub_body = base64.b64encode(
        b"vless://11111111-1111-1111-1111-111111111111@de.edge.example:443?security=tls#Nexora%20DE%2001\n"
        b"trojan://secretpass@it.edge.example:443?security=tls#Nexora%20IT%2001"
    )
    fake_resp = httpx.Response(200, content=fake_sub_body, headers={"content-type": "text/plain"})
    with (
        patch(
            "core.views.cx.list_clients",
            return_value={
                "data": [
                    {
                        "id": "11111111-2222-3333-4444-555555555555",
                        "username": "seller_u1",
                        "is_active": True,
                        "is_expired": False,
                    }
                ],
                "meta": {"total": 1},
            },
        ),
        patch(
            "core.views.cx.show_client",
            return_value={
                "id": "11111111-2222-3333-4444-555555555555",
                "username": "seller_u1",
                "subscription_link": "https://sub.upstream.example/raw/token",
            },
        ),
        patch("core.views.sub_proxy.is_safe_upstream_url", return_value=True),
        patch("core.views.sub_proxy._fetch_upstream_subscription", return_value=fake_resp),
    ):
        adm_scan = admin.post("/api/v1/branding/scan-nodes", {"probe_health": False}, format="json")
    assert adm_scan.status_code == 200
    scan_data = adm_scan.json()["data"]
    assert scan_data["has_sample"] is True
    assert scan_data["total_nodes"] == 2
    assert {c["code"] for c in scan_data["countries"]} == {"DE", "IT"}
    assert "de.edge.example" not in str(scan_data)
    assert "secretpass" not in str(scan_data)


def test_subscription_hwid_and_ip_guard_enforcement_and_tenant_isolation(accounts):
    import base64
    import uuid

    import httpx
    from django.test import RequestFactory

    from core import sub_proxy
    from core.models import Customer

    _, resellers, users, _ = accounts
    r0 = client_for(users[0])
    r1 = client_for(users[1])

    # Enable HWID + exact IP lock + auto-cutoff on violation for Reseller 0
    cfg_resp = r0.put(
        "/api/v1/branding",
        {
            "subscription_brand": "Bestvip",
            "subscription_filter": {
                "guard_enabled": True,
                "guard_hwid_enabled": True,
                "guard_ip_lock_enabled": True,
                "guard_ip_match_mode": "exact",
                "guard_auto_suspend_on_violation": True,
                "guard_default_max_devices": 1,
                "happ_hide_settings": True,
                "happ_announce": "خوش آمدید",
            },
        },
        format="json",
    )
    assert cfg_resp.status_code == 200

    customer = Customer.objects.using("control").create(
        reseller=resellers[0],
        name="IP Locked User",
        status=Customer.Status.ACTIVE,
        connectix_client_id=uuid.uuid4(),
        connectix_username="u_guard_1",
        subscription_token="tok_guard_test_123456",
        upstream_subscription_url="https://sub.upstream.example/raw/g1",
    )

    raw_b64 = base64.b64encode(
        b"vless://11111111-1111-1111-1111-111111111111@de.edge.example:443?security=tls#DE%2001"
    )
    fake_resp = httpx.Response(200, content=raw_b64, headers={"content-type": "text/plain; charset=utf-8"})
    factory = RequestFactory()

    with (
        patch.object(sub_proxy, "is_safe_upstream_url", return_value=True),
        patch.object(sub_proxy, "_fetch_upstream_subscription", return_value=fake_resp),
    ):
        # 1. First V2Box request from IP 5.200.10.1 registers and succeeds
        req1 = factory.get(
            f"/sub/{customer.subscription_token}",
            HTTP_USER_AGENT="V2Box/5.14.0",
            HTTP_X_FORWARDED_FOR="5.200.10.1",
        )
        resp1 = sub_proxy.white_label_subscription(req1, customer.subscription_token)
        assert resp1.status_code == 200
        assert resp1["hide-settings"] == "1"
        assert resp1["subscription-always-hwid-enable"] == "1"

        # 2. Same IP 5.200.10.1 continues working cleanly
        resp1_again = sub_proxy.white_label_subscription(req1, customer.subscription_token)
        assert resp1_again.status_code == 200

        # 3. Second IP 5.200.10.99 is blocked AND auto-locks the subscription
        req2 = factory.get(
            f"/sub/{customer.subscription_token}",
            HTTP_USER_AGENT="v2rayNG/1.8.23",
            HTTP_X_FORWARDED_FOR="5.200.10.99",
        )
        resp2 = sub_proxy.white_label_subscription(req2, customer.subscription_token)
        assert resp2.status_code == 403
        assert resp2["X-Sub-Guard-Reason"] == "blocked_ip_limit"

        # 4. Because auto-cutoff triggered, even original IP is locked until operator resets
        resp1_locked = sub_proxy.white_label_subscription(req1, customer.subscription_token)
        assert resp1_locked.status_code == 403
        assert resp1_locked["X-Sub-Guard-Reason"] == "blocked_locked"

    # 5. Reseller 0 sees registered IP, locked state, and unauthorized IP in panel API
    guard_state = r0.get(f"/api/v1/customers/{customer.id}/sub-guard")
    assert guard_state.status_code == 200
    gdata = guard_state.json()["data"]
    assert gdata["sub_guard_locked"] is True
    assert len(gdata["devices"]) == 1
    assert gdata["devices"][0]["identifier"] == "5.200.10.1"
    assert gdata["devices"][0]["app_name"] == "V2Box"
    assert any(
        log["client_ip"] == "5.200.10.99" and log["action"] == "blocked_ip_limit"
        for log in gdata["recent_logs"]
    )

    # 6. Reseller 1 cannot view or reset Reseller 0's customer guard state (strict isolation)
    assert r1.get(f"/api/v1/customers/{customer.id}/sub-guard").status_code == 404
    assert (
        r1.post(
            f"/api/v1/customers/{customer.id}/sub-guard", {"action": "reset_all"}, format="json"
        ).status_code
        == 404
    )

    # 7. Reseller 0 resets all devices/IPs -> Happ HWID device can now register cleanly
    reset_resp = r0.post(
        f"/api/v1/customers/{customer.id}/sub-guard",
        {"action": "reset_all"},
        format="json",
    )
    assert reset_resp.status_code == 200
    assert reset_resp.json()["data"]["sub_guard_locked"] is False
    assert reset_resp.json()["data"]["devices"] == []

    with (
        patch.object(sub_proxy, "is_safe_upstream_url", return_value=True),
        patch.object(sub_proxy, "_fetch_upstream_subscription", return_value=fake_resp),
    ):
        req_happ1 = factory.get(
            f"/sub/{customer.subscription_token}",
            HTTP_USER_AGENT="Happ/2.1.0",
            HTTP_X_HWID="hwid-iphone-001",
            HTTP_X_DEVICE_MODEL="iPhone 15",
            HTTP_X_DEVICE_OS="iOS",
            HTTP_X_FORWARDED_FOR="5.200.20.5",
        )
        assert sub_proxy.white_label_subscription(req_happ1, customer.subscription_token).status_code == 200

        req_happ2 = factory.get(
            f"/sub/{customer.subscription_token}",
            HTTP_USER_AGENT="Happ/2.1.0",
            HTTP_X_HWID="hwid-android-002",
            HTTP_X_FORWARDED_FOR="5.200.20.6",
        )
        resp_happ2 = sub_proxy.white_label_subscription(req_happ2, customer.subscription_token)
        assert resp_happ2.status_code == 403
        assert resp_happ2["X-Sub-Guard-Reason"] == "blocked_hwid_limit"
