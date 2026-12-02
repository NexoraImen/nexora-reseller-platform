"""Run browser acceptance against a fresh disposable database and synthetic users."""

import os
import secrets
import shutil
import subprocess
import sys
from pathlib import Path

import psycopg
from psycopg import sql

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))


def main():
    name = "nexora_e2e_" + secrets.token_hex(5)
    connection = dict(
        host=os.environ.get("NEXORA_DB_HOST", "127.0.0.1"),
        port=os.environ.get("NEXORA_DB_PORT", "55432"),
        user="nexora_owner",
        password=os.environ["NEXORA_DB_OWNER_PASSWORD"],
        dbname="postgres",
        autocommit=True,
    )
    with psycopg.connect(**connection) as conn:
        conn.execute(sql.SQL("CREATE DATABASE {} OWNER nexora_owner").format(sql.Identifier(name)))
    try:
        os.environ["NEXORA_DB_NAME"] = name
        os.environ["NEXORA_ENABLE_MIGRATIONS"] = "1"
        os.environ["DJANGO_SETTINGS_MODULE"] = "config.settings"
        os.environ["NEXORA_LOGIN_IP_ATTEMPT_LIMIT"] = "150"
        os.environ["NEXORA_LOGIN_USERNAME_ATTEMPT_LIMIT"] = "150"
        os.environ["NEXORA_PYTHON"] = sys.executable
        os.environ["E2E_ADMIN_USERNAME"] = "test-admin"
        os.environ["E2E_ADMIN_PASSWORD"] = secrets.token_urlsafe(24)
        import django

        django.setup()
        from core.models import User
        from django.core.management import call_command
        from django.db import connections

        call_command("migrate", database="migration", interactive=False, verbosity=0)
        admin = User(username=os.environ["E2E_ADMIN_USERNAME"], is_superuser=True, is_staff=True)
        admin.set_password(os.environ["E2E_ADMIN_PASSWORD"])
        admin.save(using="control")
        connections.close_all()
        env = dict(os.environ)
        for key in (
            "NEXORA_ENABLE_MIGRATIONS",
            "NEXORA_DB_OWNER_PASSWORD",
            "POSTGRES_PASSWORD",
            "CONNECTIX_API_TOKEN",
        ):
            env.pop(key, None)
        result = subprocess.run(
            [shutil.which("npm"), "test", "--", *sys.argv[1:]], cwd=ROOT / "frontend", env=env
        )
        return result.returncode
    finally:
        with psycopg.connect(**connection) as conn:
            conn.execute(sql.SQL("DROP DATABASE {} WITH (FORCE)").format(sql.Identifier(name)))


if __name__ == "__main__":
    sys.exit(main())
