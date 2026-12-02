import uuid
from unittest.mock import patch

import pytest
from django.db import DatabaseError, IntegrityError, transaction
from rest_framework.test import APIClient

from core.db import tenant_context
from core.models import User, WalletAccount, WalletEntry, WalletJournal
from core.services import create_customer, create_reseller

pytestmark = pytest.mark.django_db(transaction=True, databases=["default", "control", "migration"])
PASSWORD = "Local-Only-Test!56xQ9"


@pytest.fixture
def accounts():
    admin = User(username="wallet-root", is_superuser=True, is_staff=True)
    admin.set_password(PASSWORD)
    admin.save(using="control")
    resellers = [
        create_reseller(admin, {"name": name, "username": name, "password": PASSWORD, "profile": "standard"})
        for name in ("alpha-w", "bravo-w")
    ]
    users = [User.objects.using("control").get(reseller=r) for r in resellers]
    with tenant_context(resellers[0].id):
        c1 = create_customer(users[0], {"name": "Alpha Customer"})
    with tenant_context(resellers[1].id):
        c2 = create_customer(users[1], {"name": "Bravo Customer"})
    return admin, resellers, users, [c1, c2]


def client_for(user):
    client = APIClient()
    client.force_login(user)
    return client


def test_wallet_double_entry_invariants_and_immutability(accounts):
    admin, resellers, _, _ = accounts
    avail = WalletAccount.objects.using("control").get(reseller=resellers[0], account_type="available")
    funding = WalletAccount.objects.using("control").get(
        reseller=resellers[0], account_type="funding_control"
    )
    other_avail = WalletAccount.objects.using("control").get(reseller=resellers[1], account_type="available")

    # 1. Single unbalanced entry fails at commit
    with pytest.raises(DatabaseError):
        with transaction.atomic(using="control"):
            j = WalletJournal.objects.using("control").create(
                reseller=resellers[0],
                actor=admin,
                event_type="admin_credit",
                reference="unbalanced-1",
                reason="test",
            )
            WalletEntry.objects.using("control").create(
                journal=j, reseller=resellers[0], account=avail, direction="credit", amount=1000
            )

    # 2. Cross-tenant account reference fails composite FK
    with pytest.raises(IntegrityError):
        with transaction.atomic(using="control"):
            j = WalletJournal.objects.using("control").create(
                reseller=resellers[0],
                actor=admin,
                event_type="admin_credit",
                reference="cross-tenant-1",
                reason="test",
            )
            WalletEntry.objects.using("control").create(
                journal=j, reseller=resellers[0], account=other_avail, direction="credit", amount=1000
            )

    # 3. Balanced journal commits and becomes immutable
    with transaction.atomic(using="control"):
        j = WalletJournal.objects.using("control").create(
            reseller=resellers[0],
            actor=admin,
            event_type="admin_credit",
            reference="balanced-ok-1",
            reason="initial funding",
        )
        WalletEntry.objects.using("control").bulk_create(
            [
                WalletEntry(
                    journal=j, reseller=resellers[0], account=funding, direction="debit", amount=50000
                ),
                WalletEntry(
                    journal=j, reseller=resellers[0], account=avail, direction="credit", amount=50000
                ),
            ]
        )

    with pytest.raises(DatabaseError), transaction.atomic(using="control"):
        WalletJournal.objects.using("control").filter(pk=j.id).update(reason="tampered")
    with pytest.raises(DatabaseError), transaction.atomic(using="control"):
        WalletEntry.objects.using("control").filter(journal=j).delete()


def test_wallet_api_adjust_idempotency_overdraft_and_rls(accounts):
    admin, resellers, users, _ = accounts
    admin_client = client_for(admin)
    r0_client = client_for(users[0])
    r1_client = client_for(users[1])

    # Reseller cannot call admin wallet endpoints
    assert r0_client.get("/api/v1/admin/wallets").status_code == 403
    assert (
        r0_client.post(
            f"/api/v1/admin/resellers/{resellers[0].id}/wallet/adjust",
            {"direction": "credit", "amount": 100000, "reason": "self", "reference": "r0"},
            format="json",
        ).status_code
        == 403
    )

    # Admin credits reseller 0
    res = admin_client.post(
        f"/api/v1/admin/resellers/{resellers[0].id}/wallet/adjust",
        {"direction": "credit", "amount": 250000, "reason": "واریز کارت به کارت", "reference": "ref-001"},
        format="json",
    )
    assert res.status_code == 201
    assert res.json()["data"]["wallet"] == {"available": 250000, "held": 0, "currency": "IRT"}

    # Duplicate reference rejected (409) without double credit
    dup = admin_client.post(
        f"/api/v1/admin/resellers/{resellers[0].id}/wallet/adjust",
        {"direction": "credit", "amount": 250000, "reason": "retry", "reference": "ref-001"},
        format="json",
    )
    assert dup.status_code == 409

    # Debit within balance succeeds
    debit = admin_client.post(
        f"/api/v1/admin/resellers/{resellers[0].id}/wallet/adjust",
        {"direction": "debit", "amount": 50000, "reason": "اصلاح سند", "reference": "ref-002"},
        format="json",
    )
    assert debit.status_code == 201
    assert debit.json()["data"]["wallet"]["available"] == 200000

    # Overdraft rejected (409)
    over = admin_client.post(
        f"/api/v1/admin/resellers/{resellers[0].id}/wallet/adjust",
        {"direction": "debit", "amount": 300000, "reason": "overdraft", "reference": "ref-003"},
        format="json",
    )
    assert over.status_code == 409

    # Reseller 0 sees 200,000 IRT and 2 journals; Reseller 1 sees 0 IRT and 0 journals
    w0 = r0_client.get("/api/v1/wallet").json()["data"]
    assert w0["summary"] == {"available": 200000, "held": 0, "currency": "IRT"}
    assert len(w0["journals"]) == 2
    w1 = r1_client.get("/api/v1/wallet").json()["data"]
    assert w1["summary"] == {"available": 0, "held": 0, "currency": "IRT"}
    assert w1["journals"] == []

    # Dashboard reflects live wallet balance
    dash0 = r0_client.get("/api/v1/dashboard").json()["data"]
    assert dash0["wallet"] == {"available": 200000, "held": 0, "currency": "IRT"}
    dash_admin = admin_client.get("/api/v1/dashboard").json()["data"]
    assert dash_admin["wallet"] == {"total_available": 200000, "total_held": 0, "currency": "IRT"}


def test_connectix_client_quarantine_mapping_and_isolation(accounts):
    admin, resellers, users, customers = accounts
    admin_client = client_for(admin)
    r0_client = client_for(users[0])
    r1_client = client_for(users[1])

    upstream_id = str(uuid.uuid4())
    mock_list = {
        "data": [
            {
                "id": upstream_id,
                "username": "vip_ali",
                "name": "علی رضایی",
                "is_active": True,
                "is_activated": True,
                "is_expired": False,
                "count_of_devices": 2,
                "created_at": "2026-11-20T10:00:00Z",
                "expire_date": "2026-12-20T10:00:00Z",
                "active_plan": {"title": "ماهانه ۳۰ گیگ", "used_traffic": 4.5, "traffic_amount": 30},
            }
        ],
        "meta": {"page": 1, "per_page": 20, "total": 1, "total_pages": 1, "total_clients": 1},
    }
    mock_show = {
        "id": upstream_id,
        "username": "vip_ali",
        "name": "علی رضایی",
        "is_active": True,
        "is_activated": True,
        "is_expired": False,
        "count_of_devices": 2,
        "expire_date": "2026-12-20T10:00:00Z",
        "subscription_link": "https://sub.example.test/v/abc",
        "active_plan": {
            "id": str(uuid.uuid4()),
            "plan_id": str(uuid.uuid4()),
            "title": "ماهانه ۳۰ گیگ",
            "is_active": True,
            "is_in_queue": False,
            "used_traffic": 4.5,
            "traffic_amount": 30,
            "expire_date": "2026-12-20T10:00:00Z",
        },
        "plans": [],
    }

    # Reseller forbidden from admin Connectix endpoints
    assert r0_client.get("/api/v1/admin/connectix/clients").status_code == 403
    assert (
        r0_client.post(
            "/api/v1/admin/connectix/clients/link",
            {"customer_id": str(customers[0].id), "connectix_client_id": upstream_id},
            format="json",
        ).status_code
        == 403
    )

    with (
        patch("core.views.cx.is_configured", return_value=True),
        patch("core.views.cx.list_clients", return_value=mock_list),
        patch("core.views.cx.show_client", return_value=mock_show),
    ):
        # Quarantined client appears with mapping=None
        listed = admin_client.get("/api/v1/admin/connectix/clients").json()
        assert listed["meta"]["available"] is True
        assert listed["data"][0]["mapping"] is None

        # Link upstream client to reseller 0's existing customer
        linked = admin_client.post(
            "/api/v1/admin/connectix/clients/link",
            {
                "customer_id": str(customers[0].id),
                "connectix_client_id": upstream_id,
                "connectix_username": "vip_ali",
            },
            format="json",
        )
        assert linked.status_code == 201
        assert linked.json()["data"]["connectix_client_id"] == upstream_id

        # Second link to another customer rejected with 409
        dup_link = admin_client.post(
            "/api/v1/admin/connectix/clients/link",
            {"customer_id": str(customers[1].id), "connectix_client_id": upstream_id},
            format="json",
        )
        assert dup_link.status_code == 409

        # Reseller 0 inspects mapped customer's Connectix details; Reseller 1 gets 404
        sub = r0_client.get(f"/api/v1/customers/{customers[0].id}/connectix")
        assert sub.status_code == 200
        assert sub.json()["data"]["linked"] is True
        assert sub.json()["data"]["connectix"]["subscription_link"] == "https://sub.example.test/v/abc"
        assert r1_client.get(f"/api/v1/customers/{customers[0].id}/connectix").status_code == 404

        # Unmapped customer returns linked=False without hitting upstream
        unlinked_res = r1_client.get(f"/api/v1/customers/{customers[1].id}/connectix").json()["data"]
        assert unlinked_res["linked"] is False
        assert unlinked_res["connectix"] is None

        # Unlink with optimistic concurrency check
        assert (
            admin_client.post(
                "/api/v1/admin/connectix/clients/unlink",
                {"customer_id": str(customers[0].id), "expected_version": 99},
                format="json",
            ).status_code
            == 409
        )
        assert (
            admin_client.post(
                "/api/v1/admin/connectix/clients/unlink",
                {"customer_id": str(customers[0].id), "expected_version": 2},
                format="json",
            ).status_code
            == 200
        )
