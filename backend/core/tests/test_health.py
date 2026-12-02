from django.db import DatabaseError
from django.test import Client


def test_health_endpoints_are_public_and_ready_checks_database(client: Client, monkeypatch):
    class HealthyCursor:
        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def execute(self, _query):
            return None

        def fetchone(self):
            return (1,)

    class HealthyConnection:
        def cursor(self):
            return HealthyCursor()

    monkeypatch.setattr("core.health.connections", {"default": HealthyConnection()})
    live = client.get("/health/live")
    ready = client.get("/health/ready")

    assert live.status_code == 200
    assert live.json() == {"status": "ok"}
    assert ready.status_code == 200
    assert ready.json() == {"status": "ok"}


def test_readiness_returns_generic_unavailable_response_when_database_fails(client: Client, monkeypatch):
    class BrokenConnection:
        def cursor(self):
            raise DatabaseError("private database details")

    monkeypatch.setattr("core.health.connections", {"default": BrokenConnection()})

    response = client.get("/health/ready")

    assert response.status_code == 503
    assert response.json() == {"status": "unavailable"}
    assert "private database details" not in response.content.decode()
