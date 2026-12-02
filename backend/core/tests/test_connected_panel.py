"""Connected-mode startup must preserve secrets, account ownership and local data."""

import json
import os

import pytest

from core.models import Customer, Reseller, User
from core.tests.test_phase2_wallet_and_mapping import PASSWORD
from core.tests.test_phase2_wallet_and_mapping import accounts as accounts
from scripts import preview

pytestmark = pytest.mark.django_db(transaction=True, databases=["default", "control", "migration"])


def test_connected_and_isolated_environment_are_explicit_and_strip_owner_credentials(monkeypatch, tmp_path):
    monkeypatch.setattr(preview, "LOCAL", tmp_path)
    monkeypatch.setattr(preview.os, "environ", dict(os.environ))
    configuration = {
        "DJANGO_SECRET_KEY": "synthetic-settings-key",
        "NEXORA_DB_RUNTIME_PASSWORD": "synthetic-runtime",
        "NEXORA_DB_CONTROL_PASSWORD": "synthetic-control",
        "NEXORA_DB_OWNER_PASSWORD": "synthetic-owner",
        "POSTGRES_PASSWORD": "synthetic-postgres",
        "CONNECTIX_API_TOKEN": "synthetic-provider-token",
    }
    (tmp_path / "development.json").write_text(json.dumps(configuration), encoding="utf-8")
    preview.os.environ.update(configuration)
    preview.load_environment(connected=False)
    assert "CONNECTIX_API_TOKEN" not in preview.os.environ
    assert preview.os.environ["NEXORA_DB_NAME"] == "nexora_preview"
    preview.load_environment(connected=True)
    assert preview.os.environ["CONNECTIX_API_TOKEN"] == "synthetic-provider-token"
    assert preview.os.environ["NEXORA_DB_NAME"] == "nexora"
    assert preview.os.environ["DJANGO_SETTINGS_MODULE"] == "config.connected_settings"
    assert "NEXORA_DB_OWNER_PASSWORD" not in preview.os.environ
    assert "POSTGRES_PASSWORD" not in preview.os.environ
    assert "NEXORA_ENABLE_MIGRATIONS" not in preview.os.environ
    preview.load_environment(setup=True, connected=True)
    assert preview.os.environ["NEXORA_ENABLE_MIGRATIONS"] == "1"
    assert preview.os.environ["NEXORA_DB_OWNER_PASSWORD"] == "synthetic-owner"


def test_connected_meta_does_not_label_real_data_as_synthetic(tmp_path):
    (tmp_path / "index.html").write_text("<html><head></head></html>", encoding="utf-8")
    app = preview.preview_application(lambda e, s: [], tmp_path, connected=True)
    body = b"".join(app({"PATH_INFO": "/", "REQUEST_METHOD": "GET"}, lambda s, h: None))
    assert b'content="connected"' in body
    assert b'content="isolated"' not in body


def test_connected_setup_backs_up_before_migrating_and_preserves_existing_accounts(
    accounts, monkeypatch, tmp_path
):
    admin, _, _, _ = accounts
    monkeypatch.setattr(preview, "LOCAL", tmp_path)
    monkeypatch.setattr(preview, "ACCESS", tmp_path / "preview-access.json")
    monkeypatch.setattr(preview, "CONNECTED_ACCESS", tmp_path / "connected-access.json")
    monkeypatch.setattr(preview.os, "environ", dict(os.environ))
    monkeypatch.setenv("NEXORA_DB_NAME", "synthetic-only")
    monkeypatch.setenv("NEXORA_DB_PORT", "55432")
    monkeypatch.setenv("CONNECTIX_API_TOKEN", "synthetic-token")
    config = {"POSTGRES_PASSWORD": "synthetic-postgres", "CONNECTIX_API_TOKEN": "synthetic-token"}
    monkeypatch.setattr(preview, "load_environment", lambda **kwargs: config)
    monkeypatch.setattr(preview, "private_write", lambda p, text: p.write_text(text, encoding="utf-8"))
    preview.ACCESS.write_text(json.dumps({"admin": {"username": admin.username, "password": PASSWORD}}))
    events = []

    def dump(args, **kwargs):
        from pathlib import Path

        assert "CONNECTIX_API_TOKEN" not in kwargs["env"]
        assert kwargs["env"]["PGPASSWORD"] == "synthetic-postgres"
        Path(args[args.index("-f") + 1]).write_bytes(b"synthetic-backup")
        events.append("backup")

    monkeypatch.setattr(preview.subprocess, "run", dump)
    monkeypatch.setattr("django.core.management.call_command", lambda *a, **k: events.append("migrate"))
    before = [m.objects.using("control").count() for m in (User, Reseller, Customer)]
    original_hash = admin.password
    preview.setup_connected(5180)
    admin.refresh_from_db(using="control")
    assert admin.password == original_hash
    assert before == [m.objects.using("control").count() for m in (User, Reseller, Customer)]
    assert events == ["backup", "migrate"]
    access = json.loads(preview.CONNECTED_ACCESS.read_text())
    assert access["mode"] == "connected"
    assert access["url"] == "http://127.0.0.1:5180"
