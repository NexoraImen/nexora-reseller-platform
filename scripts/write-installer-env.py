#!/usr/bin/env python3
"""Create or safely update installer-managed production environment values."""

from __future__ import annotations

import os
import re
import secrets
import stat
import sys
import tempfile
from pathlib import Path


def quote_compose_value(value: str) -> str:
    if any(ord(char) < 32 or ord(char) == 127 for char in value):
        raise SystemExit("The API token contains unsupported control characters.")
    # Compose treats single-quoted .env values literally; only an embedded quote
    # needs escaping. This prevents shell-style interpolation of token contents.
    return "'" + value.replace("'", "\\'") + "'"


def validate_token(token: str) -> None:
    if not token:
        raise SystemExit("An API token is required.")
    if any(char.isspace() for char in token):
        raise SystemExit("The API token cannot contain whitespace.")
    if "\x00" in token:
        raise SystemExit("The API token contains an unsupported character.")


def replace_token(path: Path, token: str) -> None:
    validate_token(token)

    lines = path.read_text(encoding="utf-8").splitlines()
    output: list[str] = []
    found = False
    for line in lines:
        key, separator, _value = line.partition("=")
        if separator and key == "CONNECTIX_API_TOKEN":
            output.append(f"CONNECTIX_API_TOKEN={quote_compose_value(token)}")
            found = True
        else:
            output.append(line)
    if not found:
        output.append(f"CONNECTIX_API_TOKEN={quote_compose_value(token)}")
    atomic_write(path, "\n".join(output) + "\n", replace_existing=True)


def atomic_write(path: Path, text: str, *, replace_existing: bool) -> None:
    if not replace_existing and path.exists():
        raise SystemExit(".env already exists; refusing to replace secrets.")
    fd, temp_name = tempfile.mkstemp(prefix=".env.", dir=str(path.parent))
    temp_path = Path(temp_name)
    try:
        if hasattr(os, "fchmod"):
            os.fchmod(fd, stat.S_IRUSR | stat.S_IWUSR)
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as stream:
            stream.write(text)
            stream.flush()
            os.fsync(stream.fileno())
        os.chmod(temp_path, stat.S_IRUSR | stat.S_IWUSR)
        if not replace_existing and path.exists():
            raise SystemExit(".env already exists; refusing to replace secrets.")
        os.replace(temp_path, path)
        os.chmod(path, stat.S_IRUSR | stat.S_IWUSR)
    finally:
        try:
            temp_path.unlink()
        except FileNotFoundError:
            pass


def initialize(path: Path, domain: str, token: str) -> None:
    validate_token(token)
    normalized_domain = domain.strip().lower()
    pattern = re.compile(r"(?=^.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$")
    if not pattern.fullmatch(normalized_domain) or normalized_domain.endswith(
        (".example", ".invalid", ".test", ".localhost")
    ):
        raise SystemExit("Enter a valid public DNS name.")

    values = {
        "NEXORA_DOMAIN": normalized_domain,
        "NEXORA_DB_NAME": "nexora",
        "NEXORA_HSTS_SECONDS": "86400",
        "DJANGO_SECRET_KEY": secrets.token_urlsafe(64),
        "NEXORA_DB_BOOTSTRAP_PASSWORD": secrets.token_urlsafe(40),
        "NEXORA_DB_OWNER_PASSWORD": secrets.token_urlsafe(40),
        "NEXORA_DB_RUNTIME_PASSWORD": secrets.token_urlsafe(40),
        "NEXORA_DB_CONTROL_PASSWORD": secrets.token_urlsafe(40),
        "CONNECTIX_API_BASE_URL": "https://seller-api.connectix.vip/externel/v1",
        "CONNECTIX_API_TOKEN": quote_compose_value(token),
    }
    text = "".join(f"{key}={value}\n" for key, value in values.items())
    atomic_write(path, text, replace_existing=False)


def main() -> None:
    if len(sys.argv) == 3 and sys.argv[1] == "--initialize":
        initialize(Path(".env"), sys.argv[2], os.environ.get("NEXORA_INSTALLER_API_TOKEN", ""))
        print("Created .env with restrictive permissions.")
        return
    if len(sys.argv) == 2 and sys.argv[1] == "--set-api-token":
        replace_token(Path(".env"), os.environ.get("NEXORA_INSTALLER_API_TOKEN", ""))
        print("Updated the API token in .env.")
        return
    raise SystemExit("Usage: write-installer-env.py --initialize <domain> | --set-api-token")


if __name__ == "__main__":
    main()
