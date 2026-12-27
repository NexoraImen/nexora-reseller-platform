"""Unit tests for scripts/diagnose-https.py root-cause classification."""

from __future__ import annotations

import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def _load_module():
    spec = importlib.util.spec_from_file_location("diagnose_https", ROOT / "scripts/diagnose-https.py")
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_parse_caddy_json_acme_timeout_and_diagnose_dns_mismatch():
    mod = _load_module()
    raw_logs = (
        'web-1 | {"level":"error","logger":"http.acme_client","msg":"challenge failed",'
        '"challenge_type":"http-01","problem":{"type":"urn:ietf:params:acme:error:connection",'
        '"detail":"62.60.146.16: Fetching http://panel.example.org/.well-known/acme-challenge/abc: '
        'Timeout during connect (likely firewall problem)"}}\n'
    )
    parsed = mod.parse_caddy_acme_error(raw_logs)
    assert "62.60.146.16" in parsed["detail"]
    assert parsed["challenge"] == "http-01"

    report = mod.diagnose(
        "panel.example.org",
        dns_v4={"62.60.146.16"},
        dns_v6=set(),
        dns_error="",
        server_v4="64.49.12.47",
        server_v6=None,
        caddy_error=parsed,
        ufw_active=False,
    )
    assert report["code"] == "dns_mismatch"
    assert report["dns_ok"] is False
    assert "64.49.12.47" in str(report["summary"])
    joined_steps = "\n".join(report["steps"])
    assert "64.49.12.47" in joined_steps
    assert "62.60.146.16" in joined_steps
    assert "nexora-reseller ssl" in joined_steps


def test_diagnose_firewall_timeout_when_dns_matches_server():
    mod = _load_module()
    report = mod.diagnose(
        "panel.example.org",
        dns_v4={"64.49.12.47"},
        dns_v6=set(),
        dns_error="",
        server_v4="64.49.12.47",
        server_v6=None,
        caddy_error={
            "type": "urn:ietf:params:acme:error:connection",
            "detail": "64.49.12.47: Timeout during connect (likely firewall problem)",
            "challenge": "http-01",
        },
        ufw_active=True,
    )
    assert report["code"] == "firewall_timeout"
    assert report["dns_ok"] is True
    joined_steps = "\n".join(report["steps"])
    assert "ufw allow 80/tcp" in joined_steps
    assert "443/tcp" in joined_steps


def test_diagnose_missing_dns_and_rate_limit():
    mod = _load_module()
    missing = mod.diagnose(
        "panel.example.org",
        dns_v4=set(),
        dns_v6=set(),
        dns_error="Name or service not known",
        server_v4="64.49.12.47",
        server_v6=None,
        caddy_error={},
        ufw_active=False,
    )
    assert missing["code"] == "dns_missing"
    assert missing["dns_ok"] is False
    assert "64.49.12.47" in "\n".join(missing["steps"])

    limited = mod.diagnose(
        "panel.example.org",
        dns_v4={"64.49.12.47"},
        dns_v6=set(),
        dns_error="",
        server_v4="64.49.12.47",
        server_v6=None,
        caddy_error={
            "type": "urn:ietf:params:acme:error:rateLimited",
            "detail": "too many failed authorizations recently",
            "challenge": "http-01",
        },
        ufw_active=False,
    )
    assert limited["code"] == "rate_limited"
    assert "nexora-reseller ssl ca zerossl" in "\n".join(limited["steps"])
    assert "nexora-reseller domain" in "\n".join(limited["steps"])


def test_diagnose_detects_stale_local_vps_dns_cache_via_public_doh():
    mod = _load_module()
    report = mod.diagnose(
        "panel.example.org",
        dns_v4={"62.60.146.16"},
        dns_v6=set(),
        dns_error="",
        server_v4="64.49.12.47",
        server_v6=None,
        caddy_error={},
        ufw_active=False,
        public_dns_v4={"64.49.12.47"},
    )
    assert report["code"] == "stale_local_dns"
    assert report["dns_ok"] is True
    assert "resolvectl flush-caches" in "\n".join(report["steps"])


def test_validate_custom_cert_pair_rejects_bad_files(tmp_path):
    mod = _load_module()
    ok, msg = mod.validate_custom_cert_pair(str(tmp_path / "missing.pem"), str(tmp_path / "missing.key"))
    assert not ok and "not found" in msg

    bad_cert = tmp_path / "bad.pem"
    bad_key = tmp_path / "bad.key"
    bad_cert.write_text("not a certificate", encoding="utf-8")
    bad_key.write_text("not a key", encoding="utf-8")
    ok2, msg2 = mod.validate_custom_cert_pair(str(bad_cert), str(bad_key))
    assert not ok2 and "BEGIN CERTIFICATE" in msg2

    fake_cert = tmp_path / "fake.pem"
    fake_key = tmp_path / "fake.key"
    fake_cert.write_text("-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n", encoding="utf-8")
    fake_key.write_text("-----BEGIN PRIVATE KEY-----\nBBBB\n-----END PRIVATE KEY-----\n", encoding="utf-8")
    ok3, msg3 = mod.validate_custom_cert_pair(str(fake_cert), str(fake_key))
    assert not ok3 and ("match" in msg3.lower() or "invalid" in msg3.lower())
