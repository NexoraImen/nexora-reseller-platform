#!/usr/bin/env python3
"""Create or safely update installer-managed production environment values."""

from __future__ import annotations

import argparse
import os
import re
import secrets
import stat
import tempfile
from pathlib import Path
from urllib.parse import urlparse

DEFAULT_API_BASE_URL = "https://seller-api.connectix.vip/externel/v1"
DEFAULT_COMPOSE_PROJECT = "nexora-reseller"
DEFAULT_DB_NAME = "nexora"

DOMAIN_PATTERN = re.compile(r"(?=^.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$")
PROJECT_NAME_PATTERN = re.compile(r"^[a-z0-9][a-z0-9_-]{0,62}$")
DB_NAME_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{1,63}$")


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


def validate_api_base_url(url: str) -> str:
    cleaned = url.strip().rstrip("/")
    parsed = urlparse(cleaned)
    if (
        parsed.scheme != "https"
        or not parsed.netloc
        or any(char.isspace() for char in cleaned)
        or any(ord(char) < 32 or ord(char) == 127 for char in cleaned)
    ):
        raise SystemExit("Enter a valid HTTPS upstream API base URL.")
    return cleaned


def validate_project_name(project_name: str) -> str:
    normalized = project_name.strip().lower()
    if not PROJECT_NAME_PATTERN.fullmatch(normalized):
        raise SystemExit("Project name must match ^[a-z0-9][a-z0-9_-]{0,62}$.")
    return normalized


def validate_db_name(db_name: str) -> str:
    cleaned = db_name.strip()
    if not DB_NAME_PATTERN.fullmatch(cleaned):
        raise SystemExit("Database name must match ^[a-zA-Z0-9_-]{1,63}$.")
    return cleaned


def replace_token(path: Path, token: str, *, api_base_url: str | None = None) -> None:
    validate_token(token)
    validated_url = validate_api_base_url(api_base_url) if api_base_url else None

    lines = path.read_text(encoding="utf-8").splitlines()
    output: list[str] = []
    found_token = False
    found_url = False
    for line in lines:
        key, separator, _value = line.partition("=")
        if separator and key == "CONNECTIX_API_TOKEN":
            output.append(f"CONNECTIX_API_TOKEN={quote_compose_value(token)}")
            found_token = True
        elif separator and key == "CONNECTIX_API_BASE_URL" and validated_url is not None:
            output.append(f"CONNECTIX_API_BASE_URL={validated_url}")
            found_url = True
        else:
            output.append(line)
    if validated_url is not None and not found_url:
        output.append(f"CONNECTIX_API_BASE_URL={validated_url}")
    if not found_token:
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


def initialize(
    path: Path,
    domain: str,
    token: str,
    *,
    project_name: str = DEFAULT_COMPOSE_PROJECT,
    api_base_url: str = DEFAULT_API_BASE_URL,
    db_name: str = DEFAULT_DB_NAME,
) -> None:
    validate_token(token)
    normalized_domain = domain.strip().lower()
    if not DOMAIN_PATTERN.fullmatch(normalized_domain) or normalized_domain.endswith(
        (".example", ".invalid", ".test", ".localhost")
    ):
        raise SystemExit("Enter a valid public DNS name.")

    validated_project = validate_project_name(project_name)
    validated_url = validate_api_base_url(api_base_url)
    validated_db = validate_db_name(db_name)

    values = {
        "NEXORA_DOMAIN": normalized_domain,
        "COMPOSE_PROJECT_NAME": validated_project,
        "NEXORA_POSTGRES_VOLUME_TARGET": "/var/lib/postgresql",
        "NEXORA_DB_NAME": validated_db,
        "NEXORA_HSTS_SECONDS": "86400",
        "DJANGO_SECRET_KEY": secrets.token_urlsafe(64),
        "NEXORA_DB_BOOTSTRAP_PASSWORD": secrets.token_urlsafe(40),
        "NEXORA_DB_OWNER_PASSWORD": secrets.token_urlsafe(40),
        "NEXORA_DB_RUNTIME_PASSWORD": secrets.token_urlsafe(40),
        "NEXORA_DB_CONTROL_PASSWORD": secrets.token_urlsafe(40),
        "CONNECTIX_API_BASE_URL": validated_url,
        "CONNECTIX_API_TOKEN": quote_compose_value(token),
    }
    text = "".join(f"{key}={value}\n" for key, value in values.items())
    atomic_write(path, text, replace_existing=False)


def main() -> None:
    parser = argparse.ArgumentParser(description="Create or safely update installer-managed .env settings.")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--initialize", metavar="DOMAIN", help="Initialize a new .env file for DOMAIN")
    group.add_argument("--set-api-token", action="store_true", help="Update CONNECTIX_API_TOKEN in .env")
    parser.add_argument(
        "--project-name",
        default=os.environ.get("NEXORA_COMPOSE_PROJECT_NAME", DEFAULT_COMPOSE_PROJECT),
        help="Docker Compose project name for installation isolation",
    )
    parser.add_argument(
        "--api-base-url",
        default=os.environ.get("NEXORA_INSTALLER_API_BASE_URL", ""),
        help="Optional upstream HTTPS API base URL",
    )
    parser.add_argument(
        "--db-name",
        default=os.environ.get("NEXORA_INSTALLER_DB_NAME", DEFAULT_DB_NAME),
        help="PostgreSQL application database name",
    )
    args = parser.parse_args()

    token = os.environ.get("NEXORA_INSTALLER_API_TOKEN", "")
    if args.initialize:
        initialize(
            Path(".env"),
            args.initialize,
            token,
            project_name=args.project_name,
            api_base_url=args.api_base_url or DEFAULT_API_BASE_URL,
            db_name=args.db_name,
        )
        print("Created .env with restrictive permissions.")
        return

    replace_token(
        Path(".env"),
        token,
        api_base_url=args.api_base_url or None,
    )
    print("Updated the API token in .env.")


if __name__ == "__main__":
    main()
