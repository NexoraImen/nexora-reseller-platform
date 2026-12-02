#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$project_root"
[[ "$EUID" -eq 0 ]] || { printf 'Run with sudo: sudo bash scripts/configure-api-token.sh\n' >&2; exit 1; }
[[ -f .env && -f compose.yaml ]] || { printf 'Run this from an installed project checkout with its existing .env.\n' >&2; exit 1; }
[[ -r /dev/tty ]] || { printf 'An interactive terminal is required.\n' >&2; exit 1; }

api_token=""
while [[ -z "$api_token" || "$api_token" =~ [[:space:]] ]]; do
  if [[ -n "$api_token" ]]; then
    printf '\nThe token cannot contain whitespace. Try again.\n' >/dev/tty
  fi
  read -r -s -p 'Provider API token (input is hidden): ' api_token </dev/tty
  printf '\n' >/dev/tty
done

NEXORA_INSTALLER_API_TOKEN="$api_token" python3 scripts/write-installer-env.py --set-api-token
unset api_token
docker compose up -d --no-deps --force-recreate app >/dev/null
app_container="$(docker compose ps -q app)"
[[ -n "$app_container" ]] || { printf 'The application container did not start.\n' >&2; exit 1; }
for attempt in $(seq 1 60); do
  health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$app_container")"
  [[ "$health" == healthy ]] && break
  [[ "$health" != unhealthy && "$health" != exited ]] || { printf 'The application failed its readiness check.\n' >&2; exit 1; }
  sleep 2
done
[[ "${health:-}" == healthy ]] || { printf 'The application did not become healthy in time.\n' >&2; exit 1; }
if docker compose exec -T app python manage.py shell -c 'from core.connectix import get_balance; import sys; sys.exit(0 if get_balance() is not None else 1)' >/dev/null 2>&1; then
  printf 'The API connection was verified and the app now uses the updated token.\n'
  exit 0
fi
printf 'The token was saved securely, but the connection check failed. Confirm the token and server network, then run this command again.\n' >&2
exit 1
