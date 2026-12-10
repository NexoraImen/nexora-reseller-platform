from __future__ import annotations

import importlib.util
import socket
import sys
from pathlib import Path

MODULE_PATH = Path(__file__).resolve().parents[1] / "check-installer-domain.py"
SPEC = importlib.util.spec_from_file_location("check_installer_domain", MODULE_PATH)
assert SPEC and SPEC.loader
domain_check = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(domain_check)


def test_resolve_addresses_keeps_all_ipv4_and_ipv6_records(monkeypatch):
    records = [
        (socket.AF_INET, socket.SOCK_STREAM, 0, "", ("203.0.113.10", 0)),
        (socket.AF_INET, socket.SOCK_STREAM, 0, "", ("203.0.113.11", 0)),
        (socket.AF_INET6, socket.SOCK_STREAM, 0, "", ("2001:db8::10", 0, 0, 0)),
    ]
    monkeypatch.setattr(domain_check.socket, "getaddrinfo", lambda *_args, **_kwargs: records)

    assert domain_check.resolve_addresses("panel.example.org") == (
        {"203.0.113.10", "203.0.113.11"},
        {"2001:db8::10"},
    )


def test_observed_public_address_validates_response(monkeypatch):
    class Response:
        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return None

        def read(self, _limit):
            return b"198.51.100.5\n"

    monkeypatch.setattr(domain_check, "urlopen", lambda *_args, **_kwargs: Response())

    assert domain_check.observed_public_address("https://api.ipify.org") == "198.51.100.5"


def test_main_flags_a_domain_that_points_to_a_different_server(monkeypatch, capsys):
    monkeypatch.setattr(domain_check, "resolve_addresses", lambda _domain: ({"203.0.113.10"}, set()))
    monkeypatch.setattr(domain_check, "observed_public_address", lambda _url: "198.51.100.5")
    monkeypatch.setattr(sys, "argv", [str(MODULE_PATH), "panel.example.org"])

    assert domain_check.main() == 1
    assert "do not match" in capsys.readouterr().out


def test_main_accepts_matching_server_address(monkeypatch, capsys):
    monkeypatch.setattr(domain_check, "resolve_addresses", lambda _domain: ({"203.0.113.10"}, set()))
    monkeypatch.setattr(domain_check, "observed_public_address", lambda _url: "203.0.113.10")
    monkeypatch.setattr(sys, "argv", [str(MODULE_PATH), "panel.example.org"])

    assert domain_check.main() == 0
    assert "match this server" in capsys.readouterr().out
