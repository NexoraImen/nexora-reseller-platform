import uuid
from unittest.mock import patch

import pytest
from rest_framework.test import APIClient

from core.db import tenant_context
from core.models import Customer, User, WalletAccount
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
def env_data():
    admin = User(username="p3-admin", is_superuser=True, is_staff=True)
    admin.set_password(PASSWORD)
    admin.save(using="control")
    r0 = create_reseller(
        admin, {"name": "R0", "username": "r0-p3", "password": PASSWORD, "profile": "standard"}
    )
    r1 = create_reseller(
        admin, {"name": "R1", "username": "r1-p3", "password": PASSWORD, "profile": "standard"}
    )
    u0 = User.objects.using("control").get(reseller=r0)
    u1 = User.objects.using("control").get(reseller=r1)
    post_wallet_adjustment(
        admin, r0.id, direction="credit", amount=200000, reason="topup", reference="init-r0"
    )
    return admin, (r0, r1), (u0, u1)


def client_for(user):
    c = APIClient()
    c.force_login(user)
    return c


def test_provision_create_client_lifecycle_idempotency_and_wallet_capture(env_data):
    admin, (r0, r1), (u0, u1) = env_data
    c0 = client_for(u0)
    c1 = client_for(u1)

    upstream_client_id = str(uuid.uuid4())
    call_count = 0

    def fake_create(**kwargs):
        nonlocal call_count
        call_count += 1
        return {
            "outcome": "succeeded",
            "status_code": 200,
            "data": {
                "message": "client has been created",
                "client_id": upstream_client_id,
                "text_to_copy": "username: `vip_p3`\npassword: `12345`",
            },
            "message": "client has been created",
        }

    # Reseller without funds gets 409 without upstream call
    with (
        patch("core.services.cx.is_configured", return_value=True),
        patch("core.services.cx.get_enabled_plans", return_value=PLAN_CATALOG),
        patch("core.services.cx.get_balance", return_value={"is_blocked_by_unpaid_invoice": False}),
        patch("core.services.cx.create_client", side_effect=fake_create),
    ):
        broke = c1.post(
            "/api/v1/orders",
            {
                "operation": "create_client",
                "plan_id": PLAN_ID,
                "idempotency_key": "idem-broke-1",
                "customer_name": "No Funds",
                "vpn_password": "12345",
            },
            format="json",
        )
        assert broke.status_code == 409
        assert call_count == 0

        # Valid reseller creates client -> captures 80,000 IRT once
        ok = c0.post(
            "/api/v1/orders",
            {
                "operation": "create_client",
                "plan_id": PLAN_ID,
                "idempotency_key": "idem-ok-1",
                "customer_name": "علی رضایی",
                "vpn_password": "12345",
            },
            format="json",
        )
        assert ok.status_code == 201
        assert call_count == 1
        data = ok.json()["data"]
        assert data["order"]["status"] == "succeeded"
        assert data["order"]["amount_toman"] == 80000
        assert data["provisioning"]["client_id"] == upstream_client_id

        # Identical retry replays existing order without second upstream call or charge
        replay = c0.post(
            "/api/v1/orders",
            {
                "operation": "create_client",
                "plan_id": PLAN_ID,
                "idempotency_key": "idem-ok-1",
                "customer_name": "علی رضایی",
                "vpn_password": "12345",
            },
            format="json",
        )
        assert replay.status_code == 200
        assert replay.json()["data"]["replayed"] is True
        assert call_count == 1

        # Reusing same idempotency_key with different payload returns 409
        conflict = c0.post(
            "/api/v1/orders",
            {
                "operation": "create_client",
                "plan_id": PLAN_ID,
                "idempotency_key": "idem-ok-1",
                "customer_name": "Changed Name",
                "vpn_password": "12345",
            },
            format="json",
        )
        assert conflict.status_code == 409
        assert call_count == 1

    # Wallet assertions: 200,000 - 80,000 = 120,000 available, 0 held, 80,000 service_clearing
    w = c0.get("/api/v1/wallet").json()["data"]["summary"]
    assert w == {"available": 120000, "held": 0, "currency": "IRT"}
    clearing = WalletAccount.objects.using("control").get(reseller=r0, account_type="service_clearing")
    assert clearing.balance == 80000

    # Cross-tenant order visibility check
    assert len(c0.get("/api/v1/orders").json()["data"]) == 1
    assert c1.get("/api/v1/orders").json()["data"] == []

    # Dashboard shows live sales and linked customer count
    dash = c0.get("/api/v1/dashboard").json()["data"]
    assert dash["subscriptions"] == {
        "linked_customers": 1,
        "succeeded_orders": 1,
        "unknown_orders": 0,
        "total_sales_toman": 80000,
        "currency": "IRT",
    }


def test_rejected_releases_hold_and_ambiguous_holds_until_admin_resolve(env_data):
    admin, (r0, _), (u0, _) = env_data
    c0 = client_for(u0)
    admin_client = client_for(admin)

    with tenant_context(r0.id):
        cust = create_customer(u0, {"name": "Mapped Customer"})
    Customer.objects.using("control").filter(pk=cust.id).update(connectix_client_id=str(uuid.uuid4()))

    with (
        patch("core.services.cx.is_configured", return_value=True),
        patch("core.services.cx.get_enabled_plans", return_value=PLAN_CATALOG),
        patch("core.services.cx.get_balance", return_value={"is_blocked_by_unpaid_invoice": False}),
    ):
        # 1. Upstream rejection (422) releases hold cleanly
        with patch(
            "core.services.cx.add_plan_to_client",
            return_value={"outcome": "rejected", "status_code": 422, "data": None, "message": "Blocked"},
        ):
            rej = c0.post(
                "/api/v1/orders",
                {
                    "operation": "add_plan",
                    "customer_id": str(cust.id),
                    "plan_id": PLAN_ID,
                    "idempotency_key": "rej-1",
                },
                format="json",
            )
            assert rej.status_code == 422
            assert c0.get("/api/v1/wallet").json()["data"]["summary"] == {
                "available": 200000,
                "held": 0,
                "currency": "IRT",
            }

        # 2. Ambiguous timeout (504/network) holds 80,000 IRT in HELD and enters UNKNOWN
        with patch(
            "core.services.cx.add_plan_to_client",
            return_value={"outcome": "ambiguous", "status_code": None, "data": None, "message": "Timeout"},
        ):
            unk = c0.post(
                "/api/v1/orders",
                {
                    "operation": "add_plan",
                    "customer_id": str(cust.id),
                    "plan_id": PLAN_ID,
                    "idempotency_key": "unk-1",
                },
                format="json",
            )
            assert unk.status_code == 202
            order_id = unk.json()["data"]["order"]["id"]
            assert unk.json()["data"]["order"]["status"] == "unknown"
            assert c0.get("/api/v1/wallet").json()["data"]["summary"] == {
                "available": 120000,
                "held": 80000,
                "currency": "IRT",
            }

    # Reseller cannot resolve own UNKNOWN order
    assert (
        c0.post(f"/api/v1/admin/orders/{order_id}/resolve", {"outcome": "failed"}, format="json").status_code
        == 403
    )

    # Admin resolves UNKNOWN order as failed -> refunds 80,000 IRT back to available
    res = admin_client.post(
        f"/api/v1/admin/orders/{order_id}/resolve",
        {"outcome": "failed", "reason": "Verified absent in Connectix panel"},
        format="json",
    )
    assert res.status_code == 200
    assert res.json()["data"]["status"] == "failed"
    assert c0.get("/api/v1/wallet").json()["data"]["summary"] == {
        "available": 200000,
        "held": 0,
        "currency": "IRT",
    }

    # Double resolution rejected with 409
    assert (
        admin_client.post(
            f"/api/v1/admin/orders/{order_id}/resolve",
            {"outcome": "succeeded"},
            format="json",
        ).status_code
        == 409
    )


def test_toggle_and_extend_enforce_tenant_isolation_and_permissions(env_data):
    _, (r0, r1), (u0, u1) = env_data
    with tenant_context(r0.id):
        cust = create_customer(u0, {"name": "Owned VPN"})
    cx_id = str(uuid.uuid4())
    Customer.objects.using("control").filter(pk=cust.id).update(connectix_client_id=cx_id)

    c0 = client_for(u0)
    c1 = client_for(u1)

    owned_plan_id = str(uuid.uuid4())
    with (
        patch(
            "core.views.cx.show_client",
            return_value={"id": cx_id, "active_plan": {"id": owned_plan_id}, "plans": []},
        ),
        patch(
            "core.views.cx.set_client_active",
            return_value={
                "outcome": "succeeded",
                "status_code": 200,
                "data": {"message": "ok"},
                "message": "ok",
            },
        ),
        patch(
            "core.views.cx.extend_client_plan",
            return_value={
                "outcome": "succeeded",
                "status_code": 200,
                "data": {"message": "plan has been extended", "new_expire_date": "2026-12-30"},
                "message": "plan has been extended",
            },
        ),
    ):
        assert (
            c0.post(
                f"/api/v1/customers/{cust.id}/connectix/toggle-active", {"is_active": False}, format="json"
            ).status_code
            == 200
        )
        assert (
            c0.post(
                f"/api/v1/customers/{cust.id}/connectix/extend",
                {"client_plan_id": owned_plan_id, "extend_days": 5},
                format="json",
            ).status_code
            == 200
        )
        # Cross-tenant customer cannot be toggled or extended
        assert (
            c1.post(
                f"/api/v1/customers/{cust.id}/connectix/toggle-active", {"is_active": True}, format="json"
            ).status_code
            == 404
        )
        assert (
            c1.post(
                f"/api/v1/customers/{cust.id}/connectix/extend",
                {"client_plan_id": str(uuid.uuid4()), "extend_days": 5},
                format="json",
            ).status_code
            == 404
        )
