import pytest
from rest_framework.test import APIClient

from core.models import Reseller, User

pytestmark = pytest.mark.django_db(transaction=True, databases=["default", "control", "migration"])
POLICY = "noindex, nofollow, noarchive"


@pytest.mark.parametrize(
    ("method", "path", "status"),
    [
        ("get", "/api/v1/auth/csrf", 200),
        ("get", "/api/v1/me", 401),
        ("get", "/api/v1/schema", 401),
        ("post", "/api/v1/auth/login", 403),
        ("get", "/api/v1/does-not-exist", 404),
    ],
)
def test_private_indexing_covers_success_auth_csrf_and_missing_routes(method, path, status):
    client = APIClient(enforce_csrf_checks=True)
    response = getattr(client, method)(path)
    assert response.status_code == status
    assert response["X-Robots-Tag"] == POLICY


def test_private_indexing_covers_suspended_account_early_response():
    reseller = Reseller.objects.using("control").create(name="Suspended indexing fixture")
    user = User(username="indexing-fixture", reseller=reseller)
    user.set_unusable_password()
    user.save(using="control")
    client = APIClient()
    client.force_login(user)
    reseller.status = Reseller.Status.SUSPENDED
    reseller.save(using="control", update_fields=["status"])
    response = client.get("/api/v1/me")
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "account_suspended"
    assert response["X-Robots-Tag"] == POLICY
