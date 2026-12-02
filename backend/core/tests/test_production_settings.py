import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]


def production_settings_result(**overrides):
    environment = os.environ.copy()
    environment.update(
        {
            "DJANGO_SETTINGS_MODULE": "config.production_settings",
            "DJANGO_SECRET_KEY": "test-only-secret-key-" + "x" * 60,
            "NEXORA_DB_RUNTIME_PASSWORD": "runtime-test-password",
            "NEXORA_DB_CONTROL_PASSWORD": "control-test-password",
            "NEXORA_DOMAIN": "panel.example.net",
            "NEXORA_HSTS_SECONDS": "86400",
            "PYTHONPATH": str(ROOT / "backend"),
        }
    )
    environment.update(overrides)
    return subprocess.run(
        [
            sys.executable,
            "-c",
            (
                "from django.conf import settings; import json; "
                "print(json.dumps({key: getattr(settings, key) for key in "
                "['DEBUG', 'ALLOWED_HOSTS', 'CSRF_TRUSTED_ORIGINS', 'SESSION_COOKIE_SECURE', "
                "'CSRF_COOKIE_SECURE', 'SECURE_SSL_REDIRECT', 'SECURE_HSTS_SECONDS', "
                "'SECURE_HSTS_INCLUDE_SUBDOMAINS', 'SECURE_HSTS_PRELOAD']}))"
            ),
        ],
        cwd=ROOT,
        env=environment,
        capture_output=True,
        text=True,
        check=False,
    )


def test_production_settings_enforce_domain_and_tls():
    result = production_settings_result()

    assert result.returncode == 0, result.stderr
    settings = json.loads(result.stdout)
    assert settings == {
        "DEBUG": False,
        "ALLOWED_HOSTS": ["panel.example.net"],
        "CSRF_TRUSTED_ORIGINS": ["https://panel.example.net"],
        "SESSION_COOKIE_SECURE": True,
        "CSRF_COOKIE_SECURE": True,
        "SECURE_SSL_REDIRECT": True,
        "SECURE_HSTS_SECONDS": 86400,
        "SECURE_HSTS_INCLUDE_SUBDOMAINS": False,
        "SECURE_HSTS_PRELOAD": False,
    }


def test_production_settings_reject_missing_or_malformed_domain():
    missing = production_settings_result(NEXORA_DOMAIN="")
    malformed = production_settings_result(NEXORA_DOMAIN="https://panel.example.net/path")

    assert missing.returncode != 0
    assert "NEXORA_DOMAIN" in missing.stderr
    assert malformed.returncode != 0
    assert "NEXORA_DOMAIN" in malformed.stderr


def test_production_settings_reject_short_secret_key():
    result = production_settings_result(DJANGO_SECRET_KEY="short-secret")

    assert result.returncode != 0
    assert "at least 50 characters" in result.stderr
