#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
usage() { printf 'Usage: %s --domain your.public-domain.tld\n' "$0"; }
domain=""
while (($#)); do
  case "$1" in
    --domain) [[ $# -ge 2 ]] || { usage >&2; exit 2; }; domain="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
  esac
done
[[ -n "$domain" ]] || { usage >&2; exit 2; }
[[ -f compose.yaml && -f Dockerfile ]] || { printf 'Run this script from the project root.\n' >&2; exit 2; }
[[ ! -e .env ]] || { printf '.env already exists; refusing to replace server secrets.\n' >&2; exit 2; }
command -v python3 >/dev/null || { printf 'Install Python 3 before running this installer.\n' >&2; exit 2; }
command -v docker >/dev/null || { printf 'Install Docker Engine and the Compose plugin first.\n' >&2; exit 2; }
docker compose version >/dev/null
python3 - "$domain" <<'PY'
import ipaddress
import re
import sys
domain = sys.argv[1].strip().lower()
pattern = re.compile(r"(?=^.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$")
if not pattern.fullmatch(domain) or domain.endswith((".example", ".invalid", ".test", ".localhost")):
    raise SystemExit("Pass a real public DNS name without https://, path, or port.")
try:
    ipaddress.ip_address(domain)
except ValueError:
    pass
else:
    raise SystemExit("Pass a DNS name rather than an IP address.")
PY
if [[ "$domain" != "$(printf '%s' "$domain" | tr '[:upper:]' '[:lower:]')" ]]; then
  printf 'Use a lowercase DNS name.\n' >&2
  exit 2
fi
python3 - "$domain" <<'PY'
import secrets
import sys
domain = sys.argv[1]
values = {
    "NEXORA_DOMAIN": domain,
    "NEXORA_DB_NAME": "nexora",
    "NEXORA_HSTS_SECONDS": "86400",
    "DJANGO_SECRET_KEY": secrets.token_urlsafe(64),
    "NEXORA_DB_BOOTSTRAP_PASSWORD": secrets.token_urlsafe(40),
    "NEXORA_DB_OWNER_PASSWORD": secrets.token_urlsafe(40),
    "NEXORA_DB_RUNTIME_PASSWORD": secrets.token_urlsafe(40),
    "NEXORA_DB_CONTROL_PASSWORD": secrets.token_urlsafe(40),
    "CONNECTIX_API_BASE_URL": "https://seller-api.connectix.vip/externel/v1",
    "CONNECTIX_API_TOKEN": "",
}
with open(".env", "x", encoding="utf-8") as env_file:
    for key, value in values.items():
        env_file.write(f"{key}={value}\n")
PY
chmod 600 .env
chmod +x deploy/postgres/01-create-roles.sh
printf 'Created .env with mode 0600. Set CONNECTIX_API_TOKEN there if provider provisioning is enabled.\n'
printf 'Building the app and web images, then starting the private database...\n'
docker compose build app web
docker compose up -d db
database_container="$(docker compose ps -q db)"
[[ -n "$database_container" ]] || { printf 'Database container was not created.\n' >&2; exit 1; }
for attempt in $(seq 1 60); do
  health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}starting{{end}}' "$database_container")"
  [[ "$health" == healthy ]] && break
  [[ "$health" != unhealthy ]] || { docker compose logs --tail=80 db; exit 1; }
  sleep 2
done
[[ "${health:-}" == healthy ]] || { docker compose logs --tail=80 db; printf 'Database did not become healthy.\n' >&2; exit 1; }
docker compose run --rm migrate
docker compose up -d app web
printf 'Wait for HTTPS and then create the initial administrator account.\n'
read -r -p 'Administrator username: ' admin_username
[[ -n "$admin_username" ]] || { printf 'Username is required.\n' >&2; exit 2; }
docker compose exec app python manage.py bootstrap_admin "$admin_username"
printf 'Check https://%s/ and use Docker Compose logs for service diagnostics.\n' "$domain"

