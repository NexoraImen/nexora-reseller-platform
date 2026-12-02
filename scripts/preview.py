"""Password-protected local panel with explicit isolated or connected mode.

This loopback-only server is for review, not an internet production deployment.
Isolated mode omits upstream credentials. Connected mode uses the primary local
database and server-side Connectix settings. Never serves source/private files.
"""

import argparse
import json
import mimetypes
import os
import secrets
import subprocess
import sys
import time
from pathlib import Path
from socketserver import ThreadingMixIn
from urllib.parse import unquote
from wsgiref.simple_server import WSGIServer, make_server
from wsgiref.util import FileWrapper

ROOT = Path(__file__).resolve().parent.parent
LOCAL = ROOT / ".local"
DB_NAME = "nexora_preview"
ACCESS = LOCAL / "preview-access.json"
CONNECTED_ACCESS = LOCAL / "connected-access.json"
ACTIVE_MODE = LOCAL / "panel-mode.json"


def private_write(path, text):
    path.write_text(text, encoding="utf-8")
    if os.name == "nt":
        account = subprocess.check_output(["whoami"], text=True).strip()
        subprocess.run(
            ["icacls", str(path), "/inheritance:r", "/grant:r", f"{account}:(F)"],
            check=True,
            stdout=subprocess.DEVNULL,
        )
    else:
        path.chmod(0o600)


def load_environment(*, setup=False, port=5180, connected=False):
    config = json.loads((LOCAL / "development.json").read_text(encoding="utf-8"))
    for key in (
        "CONNECTIX_API_TOKEN",
        "CONNECTIX_API_BASE_URL",
        "CONNECTIX_TIMEOUT_SECONDS",
        "NEXORA_DB_OWNER_PASSWORD",
        "POSTGRES_PASSWORD",
        "NEXORA_ENABLE_MIGRATIONS",
    ):
        os.environ.pop(key, None)
    allowed = ["DJANGO_SECRET_KEY", "NEXORA_DB_RUNTIME_PASSWORD", "NEXORA_DB_CONTROL_PASSWORD"]
    for key in allowed:
        os.environ[key] = config[key]
    if connected:
        if not str(config.get("CONNECTIX_API_TOKEN", "")).strip():
            raise RuntimeError("Connectix token is not configured in private backend settings.")
        for key in ("CONNECTIX_API_TOKEN", "CONNECTIX_API_BASE_URL", "CONNECTIX_TIMEOUT_SECONDS"):
            if key in config:
                os.environ[key] = str(config[key])
    os.environ.update(
        {
            "DJANGO_SETTINGS_MODULE": "config.connected_settings" if connected else "config.preview_settings",
            "NEXORA_DB_NAME": str(config.get("NEXORA_DB_NAME", "nexora")) if connected else DB_NAME,
            "NEXORA_DB_HOST": "127.0.0.1",
            "NEXORA_DB_PORT": config.get("NEXORA_DB_PORT", "55432"),
            "NEXORA_DEBUG": "0",
            "NEXORA_ALLOWED_HOSTS": "127.0.0.1,localhost",
            "NEXORA_CSRF_ORIGINS": f"http://127.0.0.1:{port},http://localhost:{port}",
        }
    )
    if setup:
        os.environ["NEXORA_ENABLE_MIGRATIONS"] = "1"
        os.environ["NEXORA_DB_OWNER_PASSWORD"] = config["NEXORA_DB_OWNER_PASSWORD"]
    sys.path.insert(0, str(ROOT / "backend"))
    return config


def setup_connected(port):
    """Back up before forward migrations; preserve existing accounts and balances."""
    config = load_environment(setup=True, port=port, connected=True)
    backups = LOCAL / "backups"
    backups.mkdir(exist_ok=True)
    backup = (
        backups / f"primary-before-connected-{time.strftime('%Y%m%dT%H%M%S')}-{secrets.token_hex(3)}.dump"
    )
    private_write(backup, "")
    pg_bin = Path(os.environ.get("NEXORA_PG_BIN", "C:/Program Files/PostgreSQL/18/bin"))
    dump_env = dict(os.environ)
    for key in config:
        if any(marker in key for marker in ("TOKEN", "PASSWORD", "SECRET")):
            dump_env.pop(key, None)
    dump_env["PGPASSWORD"] = config["POSTGRES_PASSWORD"]
    subprocess.run(
        [
            str(pg_bin / "pg_dump.exe"),
            "-h",
            "127.0.0.1",
            "-p",
            os.environ["NEXORA_DB_PORT"],
            "-U",
            "postgres",
            "-Fc",
            "-f",
            str(backup),
            os.environ["NEXORA_DB_NAME"],
        ],
        env=dump_env,
        check=True,
        capture_output=True,
    )
    if backup.stat().st_size == 0:
        raise RuntimeError("Database backup was empty; connected setup was stopped.")

    import django

    django.setup()
    from core.models import User
    from django.core.management import call_command

    call_command("migrate", database="migration", interactive=False, verbosity=0)
    if CONNECTED_ACCESS.exists():
        access = json.loads(CONNECTED_ACCESS.read_text(encoding="utf-8"))
    elif ACCESS.exists():
        previous = json.loads(ACCESS.read_text(encoding="utf-8"))
        access = {"admin": previous["admin"]}
    else:
        access = {"admin": {"username": "local-admin", "password": secrets.token_urlsafe(24)}}
    admin = User.objects.using("control").filter(username=access["admin"]["username"]).first()
    if admin is None:
        admin = User(username=access["admin"]["username"], is_superuser=True, is_staff=True)
        admin.set_password(access["admin"]["password"])
        admin.save(using="control")
    if not admin.is_superuser or admin.reseller_id or not admin.check_password(access["admin"]["password"]):
        raise RuntimeError(
            "Existing account does not match local access; no password or role was overwritten."
        )
    access.update({"url": f"http://127.0.0.1:{port}", "mode": "connected"})
    private_write(CONNECTED_ACCESS, json.dumps(access, indent=2))
    instructions = (
        "Nexora connected local panel - primary data\n"
        + f"URL: {access['url']}\n\n"
        + f"Admin username: {access['admin']['username']}\nAdmin password: {access['admin']['password']}\n\n"
        + "Existing reseller accounts and passwords are unchanged.\n"
        + "Connectix is real. No live purchase or payment was performed by setup.\n"
    )
    private_write(LOCAL / "connected-access.txt", instructions)
    private_write(LOCAL / "preview-access.txt", instructions)
    print(f"Connected local setup ready. Backup: .local/backups/{backup.name}")
    print("Existing accounts preserved. Access details: .local/connected-access.txt (private ACL).")


def setup_preview(port):
    config = load_environment(setup=True, port=port)
    import psycopg

    with psycopg.connect(
        host="127.0.0.1",
        port=os.environ["NEXORA_DB_PORT"],
        dbname="postgres",
        user="nexora_owner",
        password=config["NEXORA_DB_OWNER_PASSWORD"],
        autocommit=True,
    ) as conn:
        if not conn.execute("SELECT 1 FROM pg_database WHERE datname=%s", [DB_NAME]).fetchone():
            conn.execute("CREATE DATABASE nexora_preview OWNER nexora_owner")

    import django

    django.setup()
    from core.db import tenant_context
    from core.models import User
    from core.services import create_customer, create_reseller
    from django.core.management import call_command

    call_command("migrate", database="migration", interactive=False, verbosity=0)
    if ACCESS.exists():
        access = json.loads(ACCESS.read_text(encoding="utf-8"))
    else:
        access = {
            "url": f"http://127.0.0.1:{port}",
            "admin": {"username": "preview-admin", "password": secrets.token_urlsafe(20)},
            "reseller": {"username": "preview-reseller", "password": secrets.token_urlsafe(20)},
        }
        private_write(ACCESS, json.dumps(access, indent=2))
    admin = User.objects.using("control").filter(username=access["admin"]["username"]).first()
    if admin is None:
        admin = User(username=access["admin"]["username"], is_superuser=True, is_staff=True)
        admin.set_password(access["admin"]["password"])
        admin.save(using="control")
    if not admin.check_password(access["admin"]["password"]):
        raise RuntimeError("Preview account password changed; no account was overwritten.")
    reseller = User.objects.using("control").filter(username=access["reseller"]["username"]).first()
    if reseller is None:
        tenant = create_reseller(
            admin,
            {
                "name": "نمایندگی آزمایشی — پیش‌نمایش",
                "username": access["reseller"]["username"],
                "password": access["reseller"]["password"],
                "profile": "standard",
            },
        )
        reseller = User.objects.using("control").get(reseller=tenant)
        with tenant_context(tenant.id):
            for name in ("مشتری آزمایشی اول", "مشتری آزمایشی دوم"):
                create_customer(reseller, {"name": name})
    if not reseller.check_password(access["reseller"]["password"]):
        raise RuntimeError("Preview reseller password changed; no account was overwritten.")
    access["url"] = f"http://127.0.0.1:{port}"
    private_write(ACCESS, json.dumps(access, indent=2))
    private_write(
        LOCAL / "preview-access.txt",
        "Nexora isolated local preview\n"
        + f"URL: {access['url']}\n\n"
        + f"Admin username: {access['admin']['username']}\nAdmin password: {access['admin']['password']}\n\n"
        + f"Reseller username: {access['reseller']['username']}\nReseller password: {access['reseller']['password']}\n\n"
        + "Synthetic records; no live provider credentials or payment gateway.\n",
    )
    print("Isolated preview database ready. Access details: .local/preview-access.txt (private ACL).")


def preview_application(api_app, dist, *, connected=False):
    dist = dist.resolve()

    def app(environ, start_response):
        path = environ.get("PATH_INFO", "/")
        if path.startswith("/api/"):
            return api_app(environ, start_response)
        if environ.get("REQUEST_METHOD") not in {"GET", "HEAD"}:
            start_response("405 Method Not Allowed", [("Allow", "GET, HEAD"), ("Content-Length", "0")])
            return []
        target = (dist / unquote(path).lstrip("/")).resolve()
        if not target.is_relative_to(dist):
            start_response("404 Not Found", [("Content-Length", "0")])
            return []
        if not target.is_file():
            if path.startswith(("/assets/", "/fonts/")):
                start_response("404 Not Found", [("Content-Length", "0")])
                return []
            target = dist / "index.html"
        headers = [
            ("X-Content-Type-Options", "nosniff"),
            ("X-Frame-Options", "DENY"),
            ("Referrer-Policy", "same-origin"),
            ("X-Robots-Tag", "noindex, nofollow, noarchive"),
        ]
        if target.name == "index.html":
            raw = (
                target.read_text(encoding="utf-8")
                .replace(
                    "</head>",
                    f'<meta name="nexora-preview" content="{"connected" if connected else "isolated"}"></head>',
                )
                .encode("utf-8")
            )
            headers += [
                ("Content-Type", "text/html; charset=utf-8"),
                ("Content-Length", str(len(raw))),
                ("Cache-Control", "no-store"),
            ]
            start_response("200 OK", headers)
            return [] if environ.get("REQUEST_METHOD") == "HEAD" else [raw]
        mime = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
        if target.suffix in {".js", ".mjs"}:
            mime = "text/javascript"
        headers += [
            ("Content-Type", mime),
            ("Content-Length", str(target.stat().st_size)),
            ("Cache-Control", "public, max-age=3600"),
        ]
        start_response("200 OK", headers)
        return [] if environ.get("REQUEST_METHOD") == "HEAD" else FileWrapper(target.open("rb"))

    return app


class PreviewServer(ThreadingMixIn, WSGIServer):
    daemon_threads = True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["setup", "serve"])
    parser.add_argument("--port", type=int)
    parser.add_argument("--mode", choices=["isolated", "connected"])
    args = parser.parse_args()
    saved = json.loads(ACTIVE_MODE.read_text(encoding="utf-8")) if ACTIVE_MODE.exists() else {}
    selected_mode = args.mode or saved.get("mode", "isolated")
    args.port = args.port if args.port is not None else int(saved.get("port", 5180))
    if not 1 <= args.port <= 65535:
        parser.error("Port must be between 1 and 65535.")
    connected = selected_mode == "connected"
    if args.command == "setup":
        if connected:
            setup_connected(args.port)
        else:
            setup_preview(args.port)
        private_write(ACTIVE_MODE, json.dumps({"mode": selected_mode, "port": args.port}))
        return
    dist = ROOT / "frontend" / "dist"
    if not (dist / "index.html").exists() or not (CONNECTED_ACCESS if connected else ACCESS).exists():
        parser.error("Build frontend and run scripts/preview.py setup first.")
    load_environment(port=args.port, connected=connected)
    from django.core.wsgi import get_wsgi_application

    app = preview_application(get_wsgi_application(), dist, connected=connected)
    with make_server("127.0.0.1", args.port, app, server_class=PreviewServer) as server:
        print(f"Nexora {selected_mode} local panel ready at http://127.0.0.1:{args.port}", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
