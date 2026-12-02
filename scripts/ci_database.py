"""Create disposable PostgreSQL roles for isolated Linux CI only."""

import os
import secrets
from pathlib import Path

import psycopg
from psycopg import sql

if not os.environ.get("CI") or not os.environ.get("GITHUB_ENV"):
    raise SystemExit("This database bootstrap is restricted to a CI job.")

passwords = {role: secrets.token_urlsafe(32) for role in ("OWNER", "RUNTIME", "CONTROL")}
with psycopg.connect(
    host=os.environ["NEXORA_DB_HOST"],
    port=os.environ["NEXORA_DB_PORT"],
    dbname="postgres",
    user="postgres",
    password=os.environ["POSTGRES_PASSWORD"],
    autocommit=True,
) as connection:
    for role, password in passwords.items():
        connection.execute(
            sql.SQL("CREATE ROLE {} LOGIN PASSWORD {} {}").format(
                sql.Identifier(f"nexora_{role.lower()}"),
                sql.Literal(password),
                sql.SQL("CREATEDB" if role == "OWNER" else "NOCREATEDB"),
            )
        )
    connection.execute(
        sql.SQL("CREATE DATABASE {} OWNER {}").format(
            sql.Identifier(os.environ["NEXORA_DB_NAME"]), sql.Identifier("nexora_owner")
        )
    )

environment = Path(os.environ["GITHUB_ENV"])
with environment.open("a", encoding="utf-8") as stream:
    for role, password in passwords.items():
        name = f"NEXORA_DB_{role}_PASSWORD"
        print(f"::add-mask::{password}", flush=True)
        stream.write(f"{name}={password}\n")
