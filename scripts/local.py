"""Workspace-only PostgreSQL development runner; never touches an installed cluster."""

import argparse
import json
import os
import secrets
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LOCAL = ROOT / ".local"


def run(args, **kwargs):
    check = kwargs.pop("check", True)
    result = subprocess.run([str(arg) for arg in args], **kwargs)
    if check and result.returncode:
        raise SystemExit(result.returncode)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["init", "start", "stop", "manage", "test", "exec"])
    args, remaining = parser.parse_known_args()
    LOCAL.mkdir(exist_ok=True)
    secrets_path = LOCAL / "development.json"
    if not secrets_path.exists():
        if args.command != "init":
            parser.error("Run init first.")
        config = {"DJANGO_SECRET_KEY": secrets.token_urlsafe(64), "NEXORA_DEBUG": "1"}
        for role in ("OWNER", "RUNTIME", "CONTROL"):
            config[f"NEXORA_DB_{role}_PASSWORD"] = secrets.token_urlsafe(32)
        config["POSTGRES_PASSWORD"] = secrets.token_urlsafe(32)
        secrets_path.write_text(json.dumps(config), encoding="utf-8")
        if os.name == "nt":
            account = subprocess.check_output(["whoami"], text=True).strip()
            run(
                ["icacls", secrets_path, "/inheritance:r", "/grant:r", f"{account}:(F)"],
                stdout=subprocess.DEVNULL,
            )
        else:
            secrets_path.chmod(0o600)
    config = json.loads(secrets_path.read_text(encoding="utf-8"))
    env = {**os.environ, **config}
    pg_bin = Path(os.environ.get("NEXORA_PG_BIN", "C:/Program Files/PostgreSQL/18/bin"))

    def pg(name):
        found = shutil.which(name)
        return found or pg_bin / (name + (".exe" if os.name == "nt" else ""))

    data = LOCAL / "postgres"
    port = env.get("NEXORA_DB_PORT", "55432")
    if args.command == "init":
        if not (data / "PG_VERSION").exists():
            password_file = LOCAL / "init-password"
            password_file.write_text(config["POSTGRES_PASSWORD"], encoding="utf-8")
            try:
                run(
                    [
                        pg("initdb"),
                        "-D",
                        data,
                        "-U",
                        "postgres",
                        "--auth-host=scram-sha-256",
                        "--auth-local=scram-sha-256",
                        "--pwfile",
                        password_file,
                        "--encoding=UTF8",
                        "--locale=C",
                    ]
                )
            finally:
                password_file.unlink(missing_ok=True)
        if run([pg("pg_ctl"), "status", "-D", data], check=False, stdout=subprocess.DEVNULL).returncode:
            run(
                [
                    pg("pg_ctl"),
                    "start",
                    "-D",
                    data,
                    "-l",
                    LOCAL / "postgres.log",
                    "-o",
                    f"-p {port} -h 127.0.0.1",
                    "-w",
                ]
            )
        import psycopg
        from psycopg import sql

        with psycopg.connect(
            host="127.0.0.1",
            port=port,
            user="postgres",
            password=config["POSTGRES_PASSWORD"],
            dbname="postgres",
            autocommit=True,
        ) as conn:
            for role in ("owner", "runtime", "control"):
                name = "nexora_" + role
                if not conn.execute("SELECT 1 FROM pg_roles WHERE rolname=%s", [name]).fetchone():
                    conn.execute(
                        sql.SQL("CREATE ROLE {} LOGIN PASSWORD {} {}").format(
                            sql.Identifier(name),
                            sql.Literal(config[f"NEXORA_DB_{role.upper()}_PASSWORD"]),
                            sql.SQL("CREATEDB" if role == "owner" else "NOCREATEDB"),
                        )
                    )
            if not conn.execute("SELECT 1 FROM pg_database WHERE datname='nexora'").fetchone():
                conn.execute("CREATE DATABASE nexora OWNER nexora_owner")
        print("Workspace PostgreSQL ready on loopback; credentials stay in ignored .local/development.json.")
    elif args.command in {"start", "stop"}:
        run(
            [
                pg("pg_ctl"),
                args.command,
                "-D",
                data,
                "-l",
                LOCAL / "postgres.log",
                "-w",
                *(["-o", f"-p {port} -h 127.0.0.1"] if args.command == "start" else []),
            ]
        )
    elif args.command == "manage":
        if remaining and remaining[0] in {"migrate", "makemigrations", "showmigrations", "sqlmigrate"}:
            env["NEXORA_ENABLE_MIGRATIONS"] = "1"
        else:
            for key in ("NEXORA_ENABLE_MIGRATIONS", "NEXORA_DB_OWNER_PASSWORD", "POSTGRES_PASSWORD"):
                env.pop(key, None)
        run([sys.executable, ROOT / "backend/manage.py", *remaining], env=env)
    elif args.command == "test":
        env["NEXORA_ENABLE_MIGRATIONS"] = "1"
        env.pop("CONNECTIX_API_TOKEN", None)
        run([sys.executable, "-m", "pytest", *remaining], cwd=ROOT, env=env)
    else:
        run(remaining, cwd=ROOT, env=env)


if __name__ == "__main__":
    main()
