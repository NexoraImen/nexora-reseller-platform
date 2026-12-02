"""Web startup must not need schema-owner or cluster-superuser credentials."""

import os
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

from scripts.local import run


def test_web_settings_and_checks_without_migration_secret():
    env = dict(os.environ)
    for key in ("NEXORA_ENABLE_MIGRATIONS", "NEXORA_DB_OWNER_PASSWORD", "POSTGRES_PASSWORD"):
        env.pop(key, None)
    backend = Path(__file__).resolve().parents[2]
    result = subprocess.run(
        [
            sys.executable,
            "-c",
            "from django.conf import settings; "
            "assert set(settings.DATABASES) == {'default', 'control'}; "
            "import django; django.setup(); "
            "from django.core.management import call_command; call_command('check')",
        ],
        cwd=backend,
        env=env,
        capture_output=True,
        text=True,
        check=True,
    )
    assert "no issues" in result.stdout


def test_local_runner_exits_without_subprocess_traceback(monkeypatch):
    monkeypatch.setattr("scripts.local.subprocess.run", lambda *args, **kwargs: SimpleNamespace(returncode=7))
    with pytest.raises(SystemExit) as error:
        run(["command-that-failed"])
    assert error.value.code == 7
    result = run(["command-that-failed"], check=False)
    assert result.returncode == 7
