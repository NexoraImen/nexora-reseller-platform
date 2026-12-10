#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$project_root"

current_stage="Initialization"
api_token=""

use_color() {
  local fd="$1"
  [[ -t "$fd" && -z "${NO_COLOR:-}" && "${TERM:-dumb}" != dumb ]]
}

if use_color 1; then
  C_RESET=$'\033[0m'
  C_BLUE=$'\033[38;5;33m'
  C_LBLUE=$'\033[38;5;39m'
  C_CYAN=$'\033[38;5;45m'
  C_GREEN=$'\033[38;5;41m'
  C_RED=$'\033[38;5;196m'
  C_YELLOW=$'\033[38;5;220m'
  C_GRAY=$'\033[38;5;245m'
  C_WHITE=$'\033[38;5;255m'
  C_BOLD=$'\033[1m'
  C_DIM=$'\033[2m'
else
  C_RESET='' C_BLUE='' C_LBLUE='' C_CYAN='' C_GREEN='' C_RED=''
  C_YELLOW='' C_GRAY='' C_WHITE='' C_BOLD='' C_DIM=''
fi

ok()   { printf '  %s✓%s %s\n' "$C_GREEN" "$C_RESET" "$1"; }
warn() { printf '  %s!%s %s\n' "$C_YELLOW" "$C_RESET" "$1" >&2; }
info() { printf '  %si%s %s\n' "$C_LBLUE" "$C_RESET" "$1"; }
bad()  { printf '  %s✗%s %s\n' "$C_RED" "$C_RESET" "$1" >&2; }

die() {
  printf '\n  %s✗ Error:%s %s\n\n' "$C_RED$C_BOLD" "$C_RESET" "$1" >&2
  exit 1
}

step() {
  current_stage="Step $1/8 — $2"
  printf '\n%s▸ [%s/8] %s%s\n' "$C_BOLD$C_CYAN" "$1" "$2" "$C_RESET"
}

on_error() {
  local exit_code="$?"
  unset api_token || true
  printf '\n  %s✗ Installation stopped at "%s" (exit %s).%s\n' "$C_RED$C_BOLD" "$current_stage" "$exit_code" "$C_RESET" >&2
  printf '  %sExisting data and .env files were not deleted.%s\n' "$C_GRAY" "$C_RESET" >&2
  printf '  %sInspect logs:%s cd %q && sudo docker compose logs --tail=100 app web db\n' "$C_WHITE" "$C_RESET" "$project_root" >&2
  printf '  %sSupport:%s https://t.me/crm_nexoravpn\n\n' "$C_GRAY" "$C_RESET" >&2
}
trap on_error ERR
trap 'unset api_token || true' EXIT

usage() {
  printf 'Usage: sudo bash install.sh [--domain panel.yourdomain.tld] [--project-name nexora-reseller] [--api-base-url https://...]\n'
}

prompt() {
  local prompt_text="$1" target_name="$2" value=""
  [[ -r /dev/tty ]] || die "An interactive terminal (/dev/tty) is required for secure setup."
  read -r -p "$prompt_text" value </dev/tty
  printf -v "$target_name" '%s' "$value"
}

prompt_secret() {
  local prompt_text="$1" target_name="$2" value=""
  [[ -r /dev/tty ]] || die "An interactive terminal (/dev/tty) is required for hidden secret input."
  read -r -s -p "$prompt_text" value </dev/tty
  printf '\n' >/dev/tty
  printf -v "$target_name" '%s' "$value"
}

compose() {
  docker compose --env-file "$project_root/.env" --project-directory "$project_root" -f "$project_root/compose.yaml" "$@"
}

domain=""
compose_project_name="${NEXORA_COMPOSE_PROJECT_NAME:-nexora-reseller}"
api_base_url="${NEXORA_INSTALLER_API_BASE_URL:-https://seller-api.connectix.vip/externel/v1}"
while (($#)); do
  case "$1" in
    --domain)
      [[ $# -ge 2 ]] || { usage >&2; exit 2; }
      domain="$2"
      shift 2
      ;;
    --project-name)
      [[ $# -ge 2 ]] || { usage >&2; exit 2; }
      compose_project_name="$2"
      shift 2
      ;;
    --api-base-url)
      [[ $# -ge 2 ]] || { usage >&2; exit 2; }
      api_base_url="$2"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *) usage >&2; exit 2 ;;
  esac
done

[[ "$EUID" -eq 0 ]] || die "Must run as root. Try: sudo bash install.sh"
[[ -f compose.yaml && -f Dockerfile && -f deploy/Caddyfile ]] || die "Run the installer from a complete project directory."
[[ -f scripts/write-installer-env.py ]] || die "Missing scripts/write-installer-env.py helper."
[[ -f scripts/installer-identity && "$(<scripts/installer-identity)" == "nexora-reseller-platform-v2" ]] || die "Incompatible installer package."
[[ "$compose_project_name" =~ ^[a-z0-9][a-z0-9_-]{0,62}$ ]] || die "Invalid --project-name (use lowercase letters, digits, - or _)."
[[ "$api_base_url" =~ ^https://[^[:space:]]+$ ]] || die "Invalid --api-base-url (must start with https:// and contain no spaces)."

if [[ -e .env ]]; then
  bad ".env already exists in $project_root and will not be overwritten."
  printf '\n  Resume or manage this installation:\n' >&2
  printf '    1) sudo docker compose up -d && sudo docker compose run --rm migrate\n' >&2
  printf '    2) sudo bash scripts/configure-api-token.sh\n' >&2
  printf '    3) sudo install -m 0755 scripts/nexora /usr/local/bin/nexora-reseller\n' >&2
  printf '    4) sudo nexora-reseller status\n\n' >&2
  exit 1
fi

if [[ -e /usr/local/bin/nexora-reseller || -L /usr/local/bin/nexora-reseller ]]; then
  cmp -s /usr/local/bin/nexora-reseller scripts/nexora || die "/usr/local/bin/nexora-reseller already exists with different contents; inspect it first."
fi

installed_version="$(cat VERSION 2>/dev/null || printf 'unknown')"
if use_color 1; then
  clear 2>/dev/null || true
fi
printf '\n'
printf '  %s╔══════════════════════════════════════════════════╗%s\n' "$C_BLUE" "$C_RESET"
printf '  %s║%s                                                  %s║%s\n' "$C_BLUE" "$C_RESET" "$C_BLUE" "$C_RESET"
printf '  %s║%s     %sN E X O R A%s   %s│%s   %sReseller Platform%s          %s║%s\n' "$C_BLUE" "$C_RESET" "$C_BOLD$C_LBLUE" "$C_RESET" "$C_GRAY" "$C_RESET" "$C_BOLD$C_WHITE" "$C_RESET" "$C_BLUE" "$C_RESET"
printf '  %s║%s                                                  %s║%s\n' "$C_BLUE" "$C_RESET" "$C_BLUE" "$C_RESET"
printf '  %s╚══════════════════════════════════════════════════╝%s\n' "$C_BLUE" "$C_RESET"
printf '\n'
printf '     %sSelf-Hosted Reseller Panel%s  %sv%s%s\n' "$C_WHITE" "$C_RESET" "$C_DIM" "$installed_version" "$C_RESET"
printf '     %sChannel:%s %st.me/yanexoravpn%s  %s·%s  %sSupport:%s %st.me/crm_nexoravpn%s\n' \
  "$C_GRAY" "$C_RESET" "$C_LBLUE" "$C_RESET" "$C_GRAY" "$C_RESET" "$C_GRAY" "$C_RESET" "$C_LBLUE" "$C_RESET"

step 1 'System Check & Operator Configuration'

command -v apt-get >/dev/null || die "Automated installation currently supports Ubuntu and Debian only."
[[ -r /etc/os-release ]] || die "Could not detect the operating system (/etc/os-release missing)."
# shellcheck disable=SC1091
source /etc/os-release
case "${ID:-}" in
  ubuntu|debian) ;;
  *) die "Unsupported OS '${ID:-unknown}'. Ubuntu or Debian is required." ;;
esac
arch="$(dpkg --print-architecture 2>/dev/null || true)"
case "$arch" in
  amd64|arm64) ;;
  *) die "Unsupported CPU architecture '${arch:-unknown}'. Only amd64 and arm64 are supported." ;;
esac
ok "OS verified: ${PRETTY_NAME:-$ID} ($arch)"
printf '\n'

# Domain prompt with auto-cleanup and retry loop
while true; do
  if [[ -z "$domain" ]]; then
    prompt "  ${C_WHITE}Panel domain${C_RESET} ${C_DIM}(e.g. panel.yourdomain.com)${C_RESET}: " domain
  fi
  domain="$(printf '%s' "$domain" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]' | sed 's|^https\?://||; s|/.*||; s|:.*||')"
  if [[ ${#domain} -le 253 && "$domain" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ ]] \
     && [[ "$domain" != *.example && "$domain" != *.invalid && "$domain" != *.test && "$domain" != *.localhost ]]; then
    ok "Domain: $domain"
    break
  fi
  bad "Enter a valid public domain name (without https://, path, or port)."
  domain=""
done

# Admin username prompt with retry loop
while true; do
  prompt "  ${C_WHITE}Admin username${C_RESET} ${C_DIM}[admin]${C_RESET}: " admin_username
  admin_username="${admin_username:-admin}"
  if [[ "$admin_username" =~ ^[a-zA-Z0-9._@+-]{1,150}$ ]]; then
    ok "Admin user: $admin_username"
    break
  fi
  bad "Username may only contain letters, digits, and . _ @ + -"
done

# Upstream API token (hidden)
while [[ -z "$api_token" || "$api_token" =~ [[:space:]] ]]; do
  if [[ -n "$api_token" ]]; then
    bad "API token cannot contain spaces. Try again."
  fi
  prompt_secret "  ${C_WHITE}Upstream API token${C_RESET} ${C_DIM}(hidden input)${C_RESET}: " api_token
done
ok "API token received securely (never printed)"

printf '\n  %sInstallation Summary%s\n' "$C_BOLD$C_WHITE" "$C_RESET"
printf '  %s──────────────────────────────────────────────────%s\n' "$C_GRAY" "$C_RESET"
printf '  %sInstall path :%s %s\n' "$C_GRAY" "$C_RESET" "$project_root"
printf '  %sProject name :%s %s\n' "$C_GRAY" "$C_RESET" "$compose_project_name"
printf '  %sPanel URL    :%s https://%s/\n' "$C_GRAY" "$C_RESET" "$domain"
printf '  %sAdmin user   :%s %s\n' "$C_GRAY" "$C_RESET" "$admin_username"
printf '  %sUpstream API :%s %s\n' "$C_GRAY" "$C_RESET" "$api_base_url"
printf '  %sHTTPS / TLS  :%s Automatic via Caddy (ports 80 & 443)\n' "$C_GRAY" "$C_RESET"
printf '  %s──────────────────────────────────────────────────%s\n\n' "$C_GRAY" "$C_RESET"

prompt "  ${C_WHITE}Proceed with installation?${C_RESET} ${C_DIM}[y/N]${C_RESET} " confirm
[[ "$confirm" =~ ^[Yy]$ ]] || { printf '\n  Cancelled; no configuration was written.\n\n'; exit 0; }

install_docker_repository() {
  local docker_arch codename
  docker_arch="$(dpkg --print-architecture)"
  codename="${UBUNTU_CODENAME:-${VERSION_CODENAME:-}}"
  [[ -n "$codename" ]] || die "Could not determine Ubuntu/Debian codename."
  apt-get update
  apt-get install -y ca-certificates curl gpg iproute2 python3
  install -m 0755 -d /etc/apt/keyrings
  if [[ ! -s /etc/apt/keyrings/docker.asc ]]; then
    curl --proto '=https' --tlsv1.2 -fsSL "https://download.docker.com/linux/$ID/gpg" -o /etc/apt/keyrings/docker.asc
    chmod a+r /etc/apt/keyrings/docker.asc
  fi
  if [[ ! -s /etc/apt/sources.list.d/docker.sources ]]; then
    cat >/etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/$ID
Suites: $codename
Components: stable
Architectures: $docker_arch
Signed-By: /etc/apt/keyrings/docker.asc
EOF
  fi
  apt-get update
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  systemctl enable --now docker
}

if ! command -v curl >/dev/null || ! command -v ss >/dev/null; then
  apt-get update
  apt-get install -y ca-certificates curl iproute2
fi
if ! command -v python3 >/dev/null; then
  apt-get update
  apt-get install -y python3
fi

step 2 'DNS & Public IP Verification'
if ! getent ahosts "$domain" >/dev/null 2>&1; then
  die "Domain '$domain' does not resolve in DNS yet. Point its A record to this server IP and retry."
fi
info "Checking DNS records against this server's public IP..."
if ! python3 scripts/check-installer-domain.py "$domain"; then
  warn "For automatic HTTPS, '$domain' must route to this server on TCP ports 80 and 443."
  prompt "  ${C_WHITE}Continue anyway (e.g. DNS proxy / load balancer)?${C_RESET} ${C_DIM}[y/N]${C_RESET} " dns_override
  [[ "$dns_override" =~ ^[Yy]$ ]] || die "Stopped until DNS is configured; no files were written."
else
  ok "DNS matches this server's public IP."
fi

step 3 'Server Resources & Port Conflict Check'
ram_mb="$(awk '/MemTotal:/ {print int($2 / 1024)}' /proc/meminfo)"
disk_kb="$(df -Pk "$project_root" | awk 'NR == 2 {print $4}')"
[[ -n "$ram_mb" && "$ram_mb" -ge 2048 ]] || die "At least 2048 MB RAM is required for building images (detected: ${ram_mb:-0} MB)."
[[ -n "$disk_kb" && "$disk_kb" -ge 5242880 ]] || die "At least 5 GB free disk space is required."
ok "Resources OK (RAM: ${ram_mb} MB, Free disk: $((disk_kb / 1024)) MB)"

for port in 80 443; do
  if ss -H -ltn "sport = :$port" 2>/dev/null | grep -q .; then
    bad "TCP port $port is already in use:"
    ss -ltnp "sport = :$port" >&2 || true
    die "Free TCP port $port first; the installer never stops unrelated services."
  fi
done
if ss -H -lun 'sport = :443' 2>/dev/null | grep -q .; then
  bad "UDP port 443 is already in use:"
  ss -lunp 'sport = :443' >&2 || true
  die "Free UDP port 443 first; the installer never stops unrelated services."
fi
ok "Ports 80/tcp, 443/tcp, and 443/udp are free."

step 4 'Docker Engine & Compose Setup'
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  info "Installing Docker Engine and Compose plugin from official Docker repository..."
  install_docker_repository
fi
systemctl enable --now docker
docker info >/dev/null 2>&1 || die "Docker Engine failed to start. Check: systemctl status docker"
docker compose version >/dev/null 2>&1 || die "Docker Compose plugin is unavailable."
ok "Docker Engine and Compose plugin are ready."

step 5 'Secure Environment (.env) & CLI Registration'
NEXORA_INSTALLER_API_TOKEN="$api_token" \
  python3 scripts/write-installer-env.py \
    --initialize "$domain" \
    --project-name "$compose_project_name" \
    --api-base-url "$api_base_url" >/dev/null
unset api_token
chmod +x deploy/postgres/01-create-roles.sh
ok "Generated .env with random secrets (mode 0600)"

# Install management CLI early so troubleshooting commands always work
install -d -m 0755 /etc/nexora-reseller
printf '%s\n' "$project_root" >/etc/nexora-reseller/project-dir
chmod 0644 /etc/nexora-reseller/project-dir
if [[ ! -e /usr/local/bin/nexora-reseller && ! -L /usr/local/bin/nexora-reseller ]]; then
  install -m 0755 scripts/nexora /usr/local/bin/nexora-reseller
  ok "Installed CLI command: /usr/local/bin/nexora-reseller"
else
  ok "CLI command /usr/local/bin/nexora-reseller is already up to date"
fi

if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q 'Status: active'; then
  warn "UFW firewall is active. The installer does not modify firewall rules automatically."
  warn "Ensure web ports are open (after confirming SSH access):"
  printf '    sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw allow 443/udp\n' >&2
fi

step 6 'Building Images, Database & Migrations'
info "Building app and web containers (first build takes a few minutes)..."
compose build app web
ok "Docker images built successfully."

info "Starting private PostgreSQL 18 database..."
compose up -d db
database_container="$(compose ps -q db)"
[[ -n "$database_container" ]] || die "Database container failed to start."
for attempt in $(seq 1 60); do
  health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$database_container")"
  [[ "$health" == healthy ]] && break
  [[ "$health" != unhealthy && "$health" != exited ]] || { compose logs --tail=80 db; die "Database failed to become healthy."; }
  sleep 2
done
[[ "${health:-}" == healthy ]] || { compose logs --tail=80 db; die "Timed out waiting for PostgreSQL."; }
ok "PostgreSQL database is healthy."

info "Applying database migrations..."
compose run --rm migrate
ok "Database schema migrations applied."

step 7 'Starting Application, Admin Setup & API Verification'
compose up -d app web
app_container="$(compose ps -q app)"
[[ -n "$app_container" ]] || die "Application container failed to start."
for attempt in $(seq 1 60); do
  health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$app_container")"
  [[ "$health" == healthy ]] && break
  [[ "$health" != unhealthy && "$health" != exited ]] || { compose logs --tail=80 app; die "Application failed readiness check."; }
  sleep 2
done
[[ "${health:-}" == healthy ]] || { compose logs --tail=80 app; die "Timed out waiting for application."; }
ok "Application container is healthy."

info "Creating initial administrator '$admin_username' (min 12 chars, hidden input)..."
compose exec -it app python manage.py bootstrap_admin "$admin_username" </dev/tty
ok "Administrator account '$admin_username' created."

api_verified=false
while true; do
  info "Testing read-only upstream API connectivity..."
  if compose exec -T app python manage.py shell -c 'from core.connectix import get_balance; import sys; sys.exit(0 if get_balance() is not None else 1)' >/dev/null 2>&1; then
    api_verified=true
    ok "Upstream API read-only check passed."
    break
  fi
  warn "Could not verify the upstream API token (network issue or invalid token)."
  printf '    %s1%s) Re-enter API token and test again\n' "$C_LBLUE" "$C_RESET"
  printf '    %s2%s) Continue HTTPS setup now (fix token later via: sudo nexora-reseller token)\n' "$C_LBLUE" "$C_RESET"
  printf '    %s3%s) Abort installation\n' "$C_LBLUE" "$C_RESET"
  prompt "  ${C_WHITE}Choice [1-3]${C_RESET}: " api_choice
  case "${api_choice:-1}" in
    1)
      bash "$project_root/scripts/configure-api-token.sh" && { api_verified=true; break; } || true
      ;;
    2)
      warn "Continuing without verified API connection. Run 'sudo nexora-reseller token' later."
      break
      ;;
    *)
      die "Stopped at API verification. Update token anytime with: sudo nexora-reseller token"
      ;;
  esac
done

ready_check() {
  local response
  response="$(curl --fail --silent --show-error --max-time 8 "https://$domain/health/ready")" || return 1
  python3 -c '
import json, sys
try:
    payload = json.load(sys.stdin)
except (ValueError, UnicodeError):
    sys.exit(1)
sys.exit(0 if payload.get("status") == "ok" else 1)
' <<<"$response"
}

step 8 'HTTPS Certificate & Live Readiness Verification'
info "Waiting for Caddy to issue TLS certificate for https://$domain ..."
https_ready=false
for attempt in $(seq 1 60); do
  if ready_check >/dev/null 2>&1; then
    https_ready=true
    break
  fi
  if (( attempt % 6 == 0 )); then
    info "Still waiting for HTTPS certificate (attempt $attempt/60)..."
  fi
  sleep 5
done
[[ "$https_ready" == true ]] || {
  compose logs --tail=80 web
  die "Application is running, but https://$domain/health/ready is not reachable yet. Check DNS and ports 80/443, then run: sudo nexora-reseller logs web"
}
ok "HTTPS certificate and /health/ready verified."

trap - ERR
printf '\n'
printf '  %s╔══════════════════════════════════════════════════╗%s\n' "$C_GREEN" "$C_RESET"
printf '  %s║%s   %s✓  NEXORA RESELLER INSTALLED SUCCESSFULLY%s      %s║%s\n' "$C_GREEN" "$C_RESET" "$C_BOLD$C_WHITE" "$C_RESET" "$C_GREEN" "$C_RESET"
printf '  %s╚══════════════════════════════════════════════════╝%s\n' "$C_GREEN" "$C_RESET"
printf '\n'
printf '  %sPanel URL    :%s %shttps://%s/%s\n' "$C_GRAY" "$C_RESET" "$C_BOLD$C_LBLUE" "$domain" "$C_RESET"
printf '  %sVersion      :%s v%s\n' "$C_GRAY" "$C_RESET" "$installed_version"
printf '  %sAdmin User   :%s %s %s(password hidden)%s\n' "$C_GRAY" "$C_RESET" "$admin_username" "$C_DIM" "$C_RESET"
printf '  %sInstall Path :%s %s\n' "$C_GRAY" "$C_RESET" "$project_root"
printf '  %sCompose Name :%s %s\n' "$C_GRAY" "$C_RESET" "$compose_project_name"
if [[ "$api_verified" == true ]]; then
  printf '  %sUpstream API :%s %sVerified (read-only)%s\n' "$C_GRAY" "$C_RESET" "$C_GREEN" "$C_RESET"
else
  printf '  %sUpstream API :%s %sPending — run: sudo nexora-reseller token%s\n' "$C_GRAY" "$C_RESET" "$C_YELLOW" "$C_RESET"
fi
printf '\n'
printf '  %sManagement Menu (quick access to everything):%s\n' "$C_BOLD$C_WHITE" "$C_RESET"
printf '    %ssudo nexora-reseller%s\n\n' "$C_CYAN" "$C_RESET"
printf '  %sDirect Commands:%s\n' "$C_WHITE" "$C_RESET"
printf '    sudo nexora-reseller status    %s# Container & HTTPS health%s\n' "$C_DIM" "$C_RESET"
printf '    sudo nexora-reseller logs      %s# View app/web/db logs%s\n' "$C_DIM" "$C_RESET"
printf '    sudo nexora-reseller backup    %s# Validated DB backup%s\n' "$C_DIM" "$C_RESET"
printf '    sudo nexora-reseller token     %s# Rotate upstream API token%s\n' "$C_DIM" "$C_RESET"
printf '    sudo nexora-reseller doctor    %s# Sanitized diagnostics%s\n\n' "$C_DIM" "$C_RESET"
printf '  %sSecurity tip:%s Back up %s/.env encrypted off-server.\n' "$C_YELLOW" "$C_RESET" "$project_root"
printf '  %sChannel:%s t.me/yanexoravpn  %s·%s  %sSupport:%s t.me/crm_nexoravpn\n\n' \
  "$C_GRAY" "$C_RESET" "$C_GRAY" "$C_RESET" "$C_GRAY" "$C_RESET"
