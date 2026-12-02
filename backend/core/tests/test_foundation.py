from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, time, timedelta
from threading import Barrier
from zoneinfo import ZoneInfo

import pytest
from django.core.management import CommandError, call_command
from django.db import DatabaseError, IntegrityError, close_old_connections, connections, transaction
from django.utils import timezone
from rest_framework.test import APIClient

from core.db import tenant_context
from core.models import AuditLog, Customer, Reseller, User
from core.policy import PROFILES
from core.services import create_customer, create_reseller

pytestmark = pytest.mark.django_db(transaction=True, databases=["default", "control", "migration"])
PASSWORD = "Local-Only-Test!56xQ9"


@pytest.fixture
def identities():
    admin = User(username="root", is_superuser=True, is_staff=True)
    admin.set_password(PASSWORD)
    admin.save(using="control")
    tenants = [
        create_reseller(admin, {"name": name, "username": name, "password": PASSWORD, "profile": "standard"})
        for name in ("alpha", "bravo")
    ]
    users = [User.objects.using("control").get(reseller=tenant) for tenant in tenants]
    customers = []
    for user in users:
        with tenant_context(user.reseller_id):
            customers.append(create_customer(user, {"name": f"Customer {user.username}"}))
    return admin, tenants, users, customers


def client_for(user):
    client = APIClient()
    client.force_login(user)
    return client


def test_bootstrap_requires_strong_confirmed_secret_and_refuses_overwrite(monkeypatch):
    def answers(values):
        iterator = iter(values)
        monkeypatch.setattr("core.management.commands.bootstrap_admin.getpass", lambda _: next(iterator))

    answers([PASSWORD, "mismatch"])
    with pytest.raises(CommandError, match="match"):
        call_command("bootstrap_admin", "operator")
    answers(["123", "123"])
    with pytest.raises(CommandError):
        call_command("bootstrap_admin", "operator")
    answers([PASSWORD, PASSWORD])
    call_command("bootstrap_admin", "operator")
    assert User.objects.using("control").get(username="operator").is_superuser
    with pytest.raises(CommandError, match="already exists"):
        call_command("bootstrap_admin", "operator")


def test_database_roles_are_restricted():
    for alias in ("default", "control"):
        with connections[alias].cursor() as cursor:
            cursor.execute(
                "SELECT current_user, rolsuper, rolbypassrls FROM pg_roles WHERE rolname=current_user"
            )
            role, superuser, bypass = cursor.fetchone()
            assert role == ("nexora_runtime" if alias == "default" else "nexora_control")
            assert not superuser and not bypass
            cursor.execute("SELECT tableowner FROM pg_tables WHERE tablename='core_customer'")
            assert cursor.fetchone()[0] != role


def test_rls_filters_missing_and_changed_context(identities):
    _, tenants, _, customers = identities
    assert Customer.objects.count() == 0
    for tenant, customer in zip(tenants, customers):
        with tenant_context(tenant.id):
            assert list(Customer.objects.values_list("id", flat=True)) == [customer.id]
    with tenant_context(tenants[0].id):
        with tenant_context(tenants[1].id):
            assert list(Customer.objects.values_list("id", flat=True)) == [customers[1].id]
        assert list(Customer.objects.values_list("id", flat=True)) == [customers[0].id]
    assert Customer.objects.count() == 0


def test_database_rejects_cross_tenant_insert_and_audit_fk(identities):
    _, tenants, users, customers = identities
    with tenant_context(tenants[0].id):
        with pytest.raises(DatabaseError), transaction.atomic():
            Customer.objects.create(reseller=tenants[1], name="intruder")
        with pytest.raises(IntegrityError), transaction.atomic():
            AuditLog.objects.create(
                reseller=tenants[0], actor=users[0], customer=customers[1], action="invalid"
            )


def test_audit_is_append_only_and_runtime_cannot_escalate(identities):
    _, tenants, _, _ = identities
    with tenant_context(tenants[0].id):
        with pytest.raises(DatabaseError), transaction.atomic():
            AuditLog.objects.all().update(action="tampered")
        with pytest.raises(DatabaseError), transaction.atomic():
            Reseller.objects.update(permissions=list(PROFILES["standard"]))
        with pytest.raises(DatabaseError), transaction.atomic():
            with connections["default"].cursor() as cursor:
                cursor.execute("SET ROLE nexora_control")


def test_customer_endpoints_isolate_all_verbs(identities):
    _, _, users, customers = identities
    client = client_for(users[0])
    response = client.get("/api/v1/customers")
    assert response.status_code == 200
    assert response.json()["meta"]["total"] == 1
    assert response.json()["data"][0]["id"] == str(customers[0].id)
    foreign = f"/api/v1/customers/{customers[1].id}"
    assert client.get(foreign).status_code == 404
    assert client.patch(foreign, {"name": "attack", "expected_version": 1}, format="json").status_code == 404
    assert client.post(foreign + "/archive", {"expected_version": 1}, format="json").status_code == 404
    assert client.get("/api/v1/admin/resellers").status_code == 403


def test_auth_requires_csrf_and_session_rotation(identities):
    client = APIClient(enforce_csrf_checks=True)
    assert client.get("/api/v1/me").status_code == 401
    assert (
        client.post(
            "/api/v1/auth/login", {"username": "alpha", "password": PASSWORD}, format="json"
        ).status_code
        == 403
    )
    csrf = client.get("/api/v1/auth/csrf").json()["data"]["csrf_token"]
    assert (
        client.post(
            "/api/v1/auth/login",
            {"username": "alpha", "password": PASSWORD},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        ).status_code
        == 200
    )
    assert client.get("/api/v1/me").json()["data"]["role"] == "reseller"
    assert client.post("/api/v1/customers", {"name": "blocked"}, format="json").status_code == 403
    csrf = client.get("/api/v1/auth/csrf").json()["data"]["csrf_token"]
    assert client.post("/api/v1/auth/logout", HTTP_X_CSRFTOKEN=csrf).status_code == 204
    assert client.get("/api/v1/me").status_code == 401


def test_input_validation_permissions_quota_and_versions(identities):
    admin, tenants, users, customers = identities
    owner = client_for(admin)
    client = client_for(users[0])
    assert client.post("/api/v1/customers", [{"name": "invalid"}], format="json").status_code == 400
    assert client.get("/api/v1/customers?page=" + "9" * 5000).status_code == 400
    assert (
        client.post(
            "/api/v1/customers", {"name": "attack", "reseller_id": str(tenants[1].id)}, format="json"
        ).status_code
        == 400
    )
    for query in ("status=bad", "sort=password", "per_page=101", "page=0", "tenant=x"):
        assert client.get("/api/v1/customers?" + query).status_code == 400
    path = f"/api/v1/customers/{customers[0].id}"
    assert client.patch(path, {"name": "new", "expected_version": 9}, format="json").status_code == 409
    assert (
        client.patch(path, {"name": "new", "expected_version": 1}, format="json").json()["data"]["version"]
        == 2
    )
    response = owner.patch(
        f"/api/v1/admin/resellers/{tenants[0].id}",
        {"expected_version": 1, "max_customers": 1, "permissions": ["customers.read", "customers.create"]},
        format="json",
    )
    assert response.status_code == 200
    assert client.post("/api/v1/customers", {"name": "over quota"}, format="json").status_code == 409
    assert client.patch(path, {"name": "blocked", "expected_version": 2}, format="json").status_code == 403


def test_suspend_revokes_existing_session_even_after_reactivation(identities):
    admin, tenants, users, _ = identities
    client = client_for(users[0])
    owner = client_for(admin)
    path = f"/api/v1/admin/resellers/{tenants[0].id}"
    assert owner.patch(path, {"status": "suspended", "expected_version": 1}, format="json").status_code == 200
    assert owner.patch(path, {"status": "active", "expected_version": 2}, format="json").status_code == 200
    assert client.get("/api/v1/me").status_code == 401


def test_archive_and_password_reset(identities):
    admin, tenants, users, customers = identities
    client = client_for(users[0])
    response = client.post(
        f"/api/v1/customers/{customers[0].id}/archive", {"expected_version": 1}, format="json"
    )
    assert response.status_code == 200
    assert response.json()["data"]["status"] == "archived"
    assert (
        client.patch(
            f"/api/v1/customers/{customers[0].id}", {"name": "restore", "expected_version": 2}, format="json"
        ).status_code
        == 409
    )
    owner = client_for(admin)
    assert (
        owner.post(
            f"/api/v1/admin/resellers/{tenants[0].id}/password-reset",
            {"password": PASSWORD + "New", "expected_version": 1},
            format="json",
        ).status_code
        == 204
    )
    assert client.get("/api/v1/me").status_code == 401
    assert owner.get("/api/v1/admin/audit-logs").json()["meta"]["total"] >= 6


def test_login_throttle_persists_failures(identities):
    client = APIClient()
    for _ in range(10):
        assert (
            client.post(
                "/api/v1/auth/login", {"username": "alpha", "password": "wrong"}, format="json"
            ).status_code
            == 401
        )
    assert (
        client.post(
            "/api/v1/auth/login", {"username": "alpha", "password": PASSWORD}, format="json"
        ).status_code
        == 429
    )


def test_concurrent_quota_cannot_overallocate(identities):
    _, tenants, users, _ = identities
    Reseller.objects.using("control").filter(pk=tenants[0].id).update(max_customers=2)
    barrier = Barrier(2)

    def attempt():
        close_old_connections()
        try:
            barrier.wait(timeout=10)
            return (
                client_for(users[0])
                .post("/api/v1/customers", {"name": "concurrent"}, format="json")
                .status_code
            )
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(lambda _: attempt(), range(2))) == [201, 409]
    with tenant_context(tenants[0].id):
        assert Customer.objects.count() == 2


def test_real_admin_creation_duplicate_and_no_fake_metrics(identities):
    admin, _, _, _ = identities
    client = client_for(admin)
    payload = {"name": "نماینده آزمایشی", "username": "charlie", "password": PASSWORD, "profile": "basic"}
    assert client.post("/api/v1/admin/resellers", payload, format="json").status_code == 201
    assert client.post("/api/v1/admin/resellers", payload, format="json").status_code == 409
    response = client.get("/api/v1/dashboard").json()["data"]
    assert response["resellers"] == 3
    assert response["wallet"] == {"total_available": 0, "total_held": 0, "currency": "IRT"}
    assert response["subscriptions"] == {
        "linked_customers": 0,
        "succeeded_orders": 0,
        "unknown_orders": 0,
        "total_sales_toman": 0,
        "currency": "IRT",
    }
    assert response["connectix"]["available"] is False


def test_dashboard_scopes_counts_recent_records_and_activities(identities):
    admin, tenants, users, customers = identities
    Reseller.objects.using("control").filter(pk=tenants[1].id).update(status="inactive")
    with tenant_context(tenants[0].id):
        created = [create_customer(users[0], {"name": f"Owned {index}"}) for index in range(6)]
        Customer.objects.filter(pk=customers[0].id).update(status="suspended")
        Customer.objects.filter(pk=created[0].id).update(status="archived")

    owner = client_for(admin).get("/api/v1/dashboard").json()["data"]
    assert (owner["resellers"], owner["active_resellers"]) == (2, 1)
    assert (owner["customers"], owner["customers_active"]) == (7, 6)
    assert [row["id"] for row in owner["recent_records"]] == [
        str(row.id) for row in Reseller.objects.using("control").order_by("-created_at", "id")[:5]
    ]
    assert [row["id"] for row in owner["recent_activities"]] == [
        str(row.id) for row in AuditLog.objects.using("control").order_by("-created_at", "id")[:5]
    ]
    assert len(owner["recent_activities"]) == 5
    assert PASSWORD not in str(owner)

    reseller = client_for(users[0]).get("/api/v1/dashboard").json()["data"]
    assert (reseller["customers"], reseller["customers_active"]) == (6, 5)
    assert {"resellers", "active_resellers", "recent_activities"}.isdisjoint(reseller)
    assert all("resellers" not in row for row in reseller["growth"])
    assert [row["id"] for row in reseller["recent_records"]] == [
        str(row.id)
        for row in Customer.objects.using("control")
        .filter(reseller=tenants[0])
        .order_by("-created_at", "id")[:5]
    ]
    assert str(customers[1].id) not in str(reseller)


@pytest.mark.parametrize("days", [7, 30, 90])
def test_dashboard_growth_uses_tehran_days_and_exact_boundaries(identities, monkeypatch, days):
    admin, tenants, users, customers = identities
    now = datetime(2026, 11, 19, 20, 45, tzinfo=UTC)
    monkeypatch.setattr("core.views.timezone.now", lambda: now)
    reporting_tz = ZoneInfo("Asia/Tehran")
    today = now.astimezone(reporting_tz).date()
    first_day = today - timedelta(days=days - 1)
    start = datetime.combine(first_day, time.min, reporting_tz)
    end = datetime.combine(today + timedelta(days=1), time.min, reporting_tz)
    with tenant_context(tenants[0].id):
        Customer.objects.filter(pk=customers[0].id).update(created_at=start - timedelta(microseconds=1))
    with tenant_context(tenants[1].id):
        Customer.objects.filter(pk=customers[1].id).update(created_at=start)
    Reseller.objects.using("control").filter(pk=tenants[0].id).update(created_at=start)
    Reseller.objects.using("control").filter(pk=tenants[1].id).update(created_at=end)
    with tenant_context(tenants[0].id):
        for index, created_at in enumerate(
            [
                start,
                start + timedelta(days=1, microseconds=-1),
                start + timedelta(days=1),
                end - timedelta(microseconds=1),
                end,
            ]
        ):
            row = Customer.objects.create(
                reseller=tenants[0], name=f"Boundary {index}", status="archived" if index == 0 else "active"
            )
            Customer.objects.filter(pk=row.id).update(created_at=created_at)

    reseller = client_for(users[0]).get("/api/v1/dashboard", {"days": days}).json()["data"]
    assert reseller["period"] == {
        "days": days,
        "start_date": first_day.isoformat(),
        "end_date": today.isoformat(),
        "timezone": "Asia/Tehran",
    }
    assert len(reseller["growth"]) == days
    assert [row["date"] for row in reseller["growth"]] == [
        (first_day + timedelta(days=index)).isoformat() for index in range(days)
    ]
    assert [row["customers"] for row in reseller["growth"]] == [2, 1, *([0] * (days - 3)), 1]
    owner = client_for(admin).get("/api/v1/dashboard", {"days": days}).json()["data"]
    assert owner["growth"][0] == {"date": first_day.isoformat(), "customers": 3, "resellers": 1}
    assert sum(row["resellers"] for row in owner["growth"]) == 1


def test_dashboard_validates_period_and_handles_empty_or_denied_scope(identities):
    admin, tenants, users, _ = identities
    client = client_for(users[0])
    for query in ["days=0", "days=7.0", "days=07", "days=۷", "days=", "days=7&days=30", "tenant_id=other"]:
        assert client.get("/api/v1/dashboard?" + query).status_code == 400
    assert APIClient().get("/api/v1/dashboard").status_code == 401
    Reseller.objects.using("control").filter(pk=tenants[0].id).update(permissions=[])
    assert client.get("/api/v1/dashboard").status_code == 403
    empty = create_reseller(
        admin, {"name": "Empty", "username": "empty", "password": PASSWORD, "profile": "basic"}
    )
    user = User.objects.using("control").get(reseller=empty)
    data = client_for(user).get("/api/v1/dashboard").json()["data"]
    assert (data["customers"], data["customers_active"], data["recent_records"]) == (0, 0, [])
    assert data["period"]["days"] == len(data["growth"]) == 30
    assert all(row["customers"] == 0 for row in data["growth"])
    assert data["wallet"] == {"available": 0, "held": 0, "currency": "IRT"}
    assert data["subscriptions"] == {
        "linked_customers": 0,
        "succeeded_orders": 0,
        "unknown_orders": 0,
        "total_sales_toman": 0,
        "currency": "IRT",
    }


@pytest.mark.parametrize("collection", ["customers", "admin/resellers"])
def test_collection_search_status_sort_and_pagination(identities, collection):
    admin, tenants, users, customers = identities
    client = client_for(admin if collection.startswith("admin") else users[0])
    if collection == "customers":
        with tenant_context(tenants[0].id):
            create_customer(users[0], {"name": "Zulu", "status": "suspended"})
            create_customer(users[0], {"name": "Able"})
        expected = ["Able", customers[0].name, "Zulu"]
    else:
        Reseller.objects.using("control").filter(pk=tenants[1].id).update(status="suspended")
        expected = ["alpha", "bravo"]
    path = f"/api/v1/{collection}"
    pages = [
        client.get(path, {"sort": "name", "per_page": 1, "page": n}).json()
        for n in range(1, len(expected) + 1)
    ]
    assert [page["data"][0]["name"] for page in pages] == expected
    assert all(page["meta"]["total"] == len(expected) for page in pages)
    assert client.get(path, {"sort": "-name"}).json()["data"][0]["name"] == expected[-1]
    filtered = client.get(path, {"status": "suspended"}).json()
    assert filtered["meta"]["total"] == 1
    assert filtered["data"][0]["name"] == expected[-1]
    searched = client.get(path, {"q": "  " + expected[0].upper() + "  "}).json()
    assert [row["name"] for row in searched["data"]] == [expected[0]]
    assert client.get(path, {"q": "absent"}).json()["data"] == []
    assert client.get(path, {"page": len(expected) + 1, "per_page": 1}).status_code == 404
    for query in ({"q": "x" * 121}, {"sort": "password"}, {"status": "invalid"}):
        assert client.get(path, query).status_code == 400


def test_permission_revocation_applies_to_existing_session_without_mutation(identities):
    admin, tenants, users, customers = identities
    client = client_for(users[0])
    owner = client_for(admin)
    path = f"/api/v1/customers/{customers[0].id}"
    assert (
        owner.patch(
            f"/api/v1/admin/resellers/{tenants[0].id}",
            {"expected_version": 1, "profile": "custom", "permissions": ["customers.read"]},
            format="json",
        ).status_code
        == 200
    )
    assert client.get("/api/v1/customers").status_code == 200
    assert client.post("/api/v1/customers", {"name": "denied"}, format="json").status_code == 403
    assert client.patch(path, {"name": "denied", "expected_version": 1}, format="json").status_code == 403
    assert client.post(path + "/archive", {"expected_version": 1}, format="json").status_code == 403
    assert client.get("/api/v1/admin/audit-logs").status_code == 403
    with tenant_context(tenants[0].id):
        customer = Customer.objects.get(pk=customers[0].id)
        assert (customer.name, customer.version, customer.status) == (customers[0].name, 1, "active")
        assert AuditLog.objects.filter(customer=customer).count() == 1
    assert (
        owner.patch(
            f"/api/v1/admin/resellers/{tenants[0].id}",
            {"expected_version": 2, "profile": "custom", "permissions": []},
            format="json",
        ).status_code
        == 200
    )
    assert client.get("/api/v1/customers").status_code == 403
    assert client.get(path).status_code == 403
    assert client.get("/api/v1/dashboard").status_code == 403


def test_audit_records_only_successful_changes_and_excludes_secrets(identities):
    admin, tenants, users, customers = identities
    client = client_for(users[0])
    path = f"/api/v1/customers/{customers[0].id}"
    before = AuditLog.objects.using("control").count()
    assert (
        client.patch(path, {"email": "not-an-email", "expected_version": 1}, format="json").status_code == 400
    )
    assert client.patch(path, {"name": "stale", "expected_version": 99}, format="json").status_code == 409
    assert AuditLog.objects.using("control").count() == before
    assert client.patch(path, {"name": "Changed", "expected_version": 1}, format="json").status_code == 200
    row = AuditLog.objects.using("control").get(action="customer.updated", customer=customers[0])
    assert row.actor_id == users[0].id
    assert row.reseller_id == tenants[0].id
    assert row.changed_fields == ["name"]
    response = client_for(admin).get("/api/v1/admin/audit-logs").json()
    assert response["data"][0]["id"] == str(row.id)
    assert PASSWORD not in str(response)
    assert "Changed" not in str(response)


def test_expired_session_cannot_read_or_write(identities):
    _, tenants, users, _ = identities
    client = client_for(users[0])
    session = client.session
    session.set_expiry(timezone.now() - timedelta(seconds=1))
    session.save()
    assert client.get("/api/v1/me").status_code == 401
    assert client.get("/api/v1/customers").status_code == 401
    assert client.post("/api/v1/customers", {"name": "expired"}, format="json").status_code == 401
    with tenant_context(tenants[0].id):
        assert Customer.objects.count() == 1
