#!/bin/sh
set -eu

psql --set ON_ERROR_STOP=1 \
  --username "$POSTGRES_USER" \
  --dbname "$POSTGRES_DB" \
  --set owner_password="$NEXORA_DB_OWNER_PASSWORD" \
  --set runtime_password="$NEXORA_DB_RUNTIME_PASSWORD" \
  --set control_password="$NEXORA_DB_CONTROL_PASSWORD" \
  --set app_database="$NEXORA_DB_NAME" <<'SQL'
CREATE ROLE nexora_owner LOGIN CREATEDB PASSWORD :'owner_password';
CREATE ROLE nexora_runtime LOGIN PASSWORD :'runtime_password';
CREATE ROLE nexora_control LOGIN PASSWORD :'control_password';
CREATE DATABASE :"app_database" OWNER nexora_owner;
SQL
