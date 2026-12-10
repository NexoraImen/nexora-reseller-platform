#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$project_root"

api_token=""
trap 'unset api_token || true' EXIT

use_color() {
  local fd="$1"
  [[ -t "$fd" && -z "${NO_COLOR:-}" && "${TERM:-dumb}" != dumb ]]
}

ok()   { if use_color 1; then printf '  \033[38;5;41m✓\033[0m %s\n' "$1"; else printf '  [OK] %s\n' "$1"; fi; }
warn() { if use_color 2; then printf '  \033[38;5;220m!\033[0m %s\n' "$1" >&2; else printf '  [WARN] %s\n' "$1" >&2; fi; }
info() { if use_color 1; then printf '  \033[38;5;39mi\033[0m %s\n' "$1"; else printf '  [INFO] %s\n' "$1"; fi; }
err()  { if use_color 2; then printf '  \033[38;5;196m✗\033[0m %s\n' "$1" >&2; else printf '  [ERROR] %s\n' "$1" >&2; fi; }

[[ "$EUID" -eq 0 ]] || { err "Run as root: sudo bash scripts/configure-api-token.sh"; exit 1; }
[[ -f .env && -f compose.yaml ]] || { err "Run this from an installed project directory containing .env and compose.yaml."; exit 1; }
[[ -r /dev/tty ]] || { err "An interactive terminal is required for hidden token input."; exit 1; }

compose() {
  docker compose --env-file "$project_root/.env" --project-directory "$project_root" -f "$project_root/compose.yaml" "$@"
}

current_url="$(awk -F= '$1 == "CONNECTIX_API_BASE_URL" {sub(/^[^=]*=/, ""); print; exit}' "$project_root/.env")"
current_url="${current_url:-https://seller-api.connectix.vip/externel/v1}"

printf '\n'
read -r -p "  Upstream API base URL [$current_url]: " new_url </dev/tty
new_url="${new_url:-$current_url}"
[[ "$new_url" =~ ^https://[^[:space:]]+$ ]] || { err "API base URL must start with https:// and contain no spaces."; exit 1; }

while [[ -z "$api_token" || "$api_token" =~ [[:space:]] ]]; do
  if [[ -n "$api_token" ]]; then
    warn "API token cannot contain whitespace. Try again."
  fi
  read -r -s -p "  New upstream API token (hidden): " api_token </dev/tty
  printf '\n' >/dev/tty
done

NEXORA_INSTALLER_API_TOKEN="$api_token" \
  python3 scripts/write-installer-env.py --set-api-token --api-base-url "$new_url" >/dev/null
unset api_token
ok "Updated .env securely (other secrets preserved)"

info "Recreating app container with updated credentials..."
compose up -d --no-deps --force-recreate app >/dev/null
app_container="$(compose ps -q app)"
[[ -n "$app_container" ]] || { err "Application container failed to start."; exit 1; }
for attempt in $(seq 1 60); do
  health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$app_container")"
  [[ "$health" == healthy ]] && break
  [[ "$health" != unhealthy && "$health" != exited ]] || { err "Application failed readiness check."; exit 1; }
  sleep 2
done
[[ "${health:-}" == healthy ]] || { err "Application did not become healthy in time."; exit 1; }

if compose exec -T app python manage.py shell -c 'from core.connectix import get_balance; import sys; sys.exit(0 if get_balance() is not None else 1)' >/dev/null 2>&1; then
  ok "Read-only upstream API connectivity verified."
  exit 0
fi

warn "Credentials were saved to .env, but the read-only API check failed."
warn "Verify the token, base URL, and server outbound connectivity, then run this script again."
exit 1
