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
  printf '\n  %s✗ Installation paused at "%s" (exit %s).%s\n' "$C_RED$C_BOLD" "$current_stage" "$exit_code" "$C_RESET" >&2
  printf '  %sExisting data and .env files were preserved.%s\n' "$C_GRAY" "$C_RESET" >&2
  printf '  %sResume anytime:%s cd %q && sudo bash install.sh --resume\n' "$C_WHITE" "$C_RESET" "$project_root" >&2
  printf '  %sInspect logs  :%s cd %q && sudo docker compose logs --tail=100 app web db\n' "$C_WHITE" "$C_RESET" "$project_root" >&2
  printf '  %sSupport       :%s https://t.me/crm_nexoravpn\n\n' "$C_GRAY" "$C_RESET" >&2
}
trap on_error ERR
trap 'unset api_token || true' EXIT

usage() {
  printf 'Usage: sudo bash install.sh [--domain panel.yourdomain.tld] [--project-name nexora-reseller] [--api-base-url https://...] [--resume]\n'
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

read_env_setting() {
  local key="$1"
  awk -F= -v key="$key" '$1 == key {sub(/^[^=]*=/, ""); print; exit}' "$project_root/.env"
}

compose() {
  docker compose --env-file "$project_root/.env" --project-directory "$project_root" -f "$project_root/compose.yaml" "$@"
}

domain=""
compose_project_name="${NEXORA_COMPOSE_PROJECT_NAME:-nexora-reseller}"
api_base_url="${NEXORA_INSTALLER_API_BASE_URL:-https://seller-api.connectix.vip/externel/v1}"
resume_mode=false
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
    --resume)
      resume_mode=true
      shift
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

if [[ -e .env && "$resume_mode" != true ]]; then
  warn ".env already exists in $project_root (secrets will never be overwritten)."
  if [[ -r /dev/tty ]] && (: </dev/tty) 2>/dev/null; then
    prompt "  ${C_WHITE}Resume installation using existing .env?${C_RESET} ${C_DIM}[Y/n]${C_RESET} " resume_confirm
    if [[ -z "$resume_confirm" || "$resume_confirm" =~ ^[Yy]$ ]]; then
      resume_mode=true
    else
      printf '\n  Cancelled. Manage this install with: sudo nexora-reseller\n\n'
      exit 0
    fi
  else
    die ".env already exists; re-run with --resume to continue using existing secrets."
  fi
fi

if [[ "$resume_mode" == true && ! -f .env ]]; then
  warn "--resume was specified, but no .env exists yet; running fresh setup."
  resume_mode=false
fi

if [[ -e /usr/local/bin/nexora-reseller || -L /usr/local/bin/nexora-reseller ]]; then
  if ! cmp -s /usr/local/bin/nexora-reseller scripts/nexora; then
    if grep -q 'Nexora Reseller Platform' /usr/local/bin/nexora-reseller 2>/dev/null || grep -q 'مدیریت پنل نمایندگی نکسورا' /usr/local/bin/nexora-reseller 2>/dev/null; then
      install -m 0755 scripts/nexora /usr/local/bin/nexora-reseller
    else
      die "/usr/local/bin/nexora-reseller belongs to another tool; inspect it first."
    fi
  fi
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

admin_username="admin"
if [[ "$resume_mode" == true ]]; then
  domain="$(read_env_setting NEXORA_DOMAIN)"
  existing_project="$(read_env_setting COMPOSE_PROJECT_NAME)"
  compose_project_name="${existing_project:-$compose_project_name}"
  existing_api_url="$(read_env_setting CONNECTIX_API_BASE_URL)"
  api_base_url="${existing_api_url:-$api_base_url}"
  [[ -n "$domain" ]] || die "Existing .env is missing NEXORA_DOMAIN."
  ok "Resuming with existing .env (secrets & database preserved)"
  info "Domain       : $domain"
  info "Project name : $compose_project_name"
else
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
fi

install_docker_repository() {
  local docker_arch codename
  docker_arch="$(dpkg --print-architecture)"
  codename="${UBUNTU_CODENAME:-${VERSION_CODENAME:-}}"
  [[ -n "$codename" ]] || die "Could not determine Ubuntu/Debian codename."
  DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l apt-get update
  DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l apt-get install -y ca-certificates curl gpg iproute2 python3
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
  DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l apt-get update
  DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  systemctl enable --now docker
}

if ! command -v curl >/dev/null || ! command -v ss >/dev/null; then
  DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l apt-get update
  DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l apt-get install -y ca-certificates curl iproute2
fi
if ! command -v python3 >/dev/null; then
  DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l apt-get update
  DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l apt-get install -y python3
fi

step 2 'DNS & Public IP Verification'
while true; do
  if ! getent ahosts "$domain" >/dev/null 2>&1; then
    warn "Domain '$domain' does not resolve in DNS yet. Point its A record to this server IP."
    printf '    %s1%s) Re-check DNS now\n' "$C_LBLUE" "$C_RESET"
    printf '    %s2%s) Continue anyway (DNS still propagating)\n' "$C_LBLUE" "$C_RESET"
    printf '    %s3%s) Abort safely\n' "$C_LBLUE" "$C_RESET"
    prompt "  ${C_WHITE}Choice [1-3]${C_RESET}: " dns_wait_choice
    case "${dns_wait_choice:-1}" in
      1) continue ;;
      2) warn "Continuing before DNS propagation finishes."; break ;;
      *) die "Stopped until DNS is configured." ;;
    esac
  fi
  info "Checking DNS records against this server's public IP..."
  if python3 scripts/check-installer-domain.py "$domain"; then
    ok "DNS matches this server's public IP."
    break
  fi
  warn "For automatic HTTPS, '$domain' must route to this server on TCP ports 80 and 443."
  printf '    %s1%s) Re-check DNS now\n' "$C_LBLUE" "$C_RESET"
  printf '    %s2%s) Continue anyway (e.g. DNS proxy / load balancer)\n' "$C_LBLUE" "$C_RESET"
  printf '    %s3%s) Abort safely\n' "$C_LBLUE" "$C_RESET"
  prompt "  ${C_WHITE}Choice [1-3]${C_RESET}: " dns_override
  case "${dns_override:-1}" in
    1) continue ;;
    2)
      warn "Continuing with operator-confirmed DNS override."
      info "Note: Automatic HTTPS requires TCP ports 80 & 443 to reach this VPS."
      break
      ;;
    *) die "Stopped until DNS is configured." ;;
  esac
done

step 3 'Server Resources & Port Conflict Check'
ram_mb="$(awk '/MemTotal:/ {print int($2 / 1024)}' /proc/meminfo)"
disk_kb="$(df -Pk "$project_root" | awk 'NR == 2 {print $4}')"
if [[ -z "$ram_mb" || "$ram_mb" -lt 2048 ]]; then
  warn "Detected RAM is ${ram_mb:-0} MB (2048 MB+ recommended for image builds)."
  prompt "  ${C_WHITE}Continue anyway?${C_RESET} ${C_DIM}[y/N]${C_RESET} " low_ram_confirm
  [[ "$low_ram_confirm" =~ ^[Yy]$ ]] || die "Stopped due to insufficient RAM."
fi
[[ -n "$disk_kb" && "$disk_kb" -ge 5242880 ]] || die "At least 5 GB free disk space is required (free: $((${disk_kb:-0} / 1024)) MB)."
ok "Resources OK (RAM: ${ram_mb} MB, Free disk: $((disk_kb / 1024)) MB)"

own_web_running=false
if [[ "$resume_mode" == true ]] && command -v docker >/dev/null 2>&1; then
  if [[ -n "$(compose ps -q web 2>/dev/null || true)" ]]; then
    own_web_running=true
  fi
fi

if [[ "$own_web_running" == true ]]; then
  ok "Existing Nexora web container is already bound to ports 80/443 (resume mode)."
else
  while true; do
    port_conflict=false
    for port in 80 443; do
      if ss -H -ltn "sport = :$port" 2>/dev/null | grep -q .; then
        bad "TCP port $port is currently in use:"
        ss -ltnp "sport = :$port" >&2 || true
        port_conflict=true
      fi
    done
    if ss -H -lun 'sport = :443' 2>/dev/null | grep -q .; then
      bad "UDP port 443 is currently in use:"
      ss -lunp 'sport = :443' >&2 || true
      port_conflict=true
    fi
    if [[ "$port_conflict" == false ]]; then
      ok "Ports 80/tcp, 443/tcp, and 443/udp are free."
      break
    fi
    warn "The installer never stops unrelated services automatically."
    printf '    %s1%s) Re-check ports (after you stop the service in another terminal)\n' "$C_LBLUE" "$C_RESET"
    printf '    %s2%s) Abort safely\n' "$C_LBLUE" "$C_RESET"
    prompt "  ${C_WHITE}Choice [1-2]${C_RESET}: " port_choice
    [[ "${port_choice:-1}" == 1 ]] || die "Free ports 80 and 443, then run the installer again."
  done
fi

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
if [[ "$resume_mode" == true ]]; then
  ok "Keeping existing .env intact."
else
  NEXORA_INSTALLER_API_TOKEN="$api_token" \
    python3 scripts/write-installer-env.py \
      --initialize "$domain" \
      --project-name "$compose_project_name" \
      --api-base-url "$api_base_url" >/dev/null
  unset api_token
  ok "Generated .env with random secrets (mode 0600)"
fi
chmod +x deploy/postgres/01-create-roles.sh
install -d -m 0700 "$project_root/certs"

install -d -m 0755 /etc/nexora-reseller
printf '%s\n' "$project_root" >/etc/nexora-reseller/project-dir
chmod 0644 /etc/nexora-reseller/project-dir
install -m 0755 scripts/nexora /usr/local/bin/nexora-reseller
ok "Registered CLI command: /usr/local/bin/nexora-reseller"

if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q 'Status: active'; then
  warn "UFW firewall is active. The installer does not modify firewall rules automatically."
  warn "Ensure web ports are open (after confirming SSH access):"
  printf '    sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw allow 443/udp\n' >&2
fi

step 6 'Building Images, Database & Migrations'
info "Building migrate, app, and web containers..."
compose build migrate app web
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
while true; do
  info "Starting application and Caddy reverse proxy..."
  if compose up -d --force-recreate app web; then
    app_container="$(compose ps -q app)"
    if [[ -n "$app_container" ]]; then
      app_ok=false
      for attempt in $(seq 1 40); do
        health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$app_container")"
        if [[ "$health" == healthy ]]; then
          app_ok=true
          break
        fi
        [[ "$health" != unhealthy && "$health" != exited ]] || break
        sleep 2
      done
      if [[ "$app_ok" == true ]]; then
        ok "Application and web proxy containers are healthy."
        break
      fi
    fi
  fi
  warn "Application container did not pass readiness check yet. Recent logs:"
  compose logs --tail=30 app >&2 || true
  printf '\n    %s1%s) Retry starting containers\n' "$C_LBLUE" "$C_RESET"
  printf '    %s2%s) Show full app & db logs (last 100 lines)\n' "$C_LBLUE" "$C_RESET"
  printf '    %s3%s) Pause and exit safely (resume later with: sudo bash install.sh --resume)\n' "$C_LBLUE" "$C_RESET"
  prompt "  ${C_WHITE}Choice [1-3]${C_RESET}: " app_retry_choice
  case "${app_retry_choice:-1}" in
    1) continue ;;
    2) compose logs --tail=100 app db >&2 || true ;;
    *) die "Paused at container startup; existing data and .env are preserved." ;;
  esac
done

has_superuser=false
if compose exec -T app python manage.py shell -c 'from core.models import User; import sys; sys.exit(0 if User.objects.using("control").filter(is_superuser=True).exists() else 1)' >/dev/null 2>&1; then
  has_superuser=true
fi

if [[ "$has_superuser" == true ]]; then
  ok "An administrator account already exists (kept unchanged)."
else
  while true; do
    info "Creating initial administrator '$admin_username' (min 12 chars, hidden input)..."
    if compose exec -it app python manage.py bootstrap_admin "$admin_username" </dev/tty; then
      ok "Administrator account '$admin_username' created."
      break
    fi
    warn "Administrator creation did not complete (password must be 12+ chars and not too common)."
    prompt "  ${C_WHITE}Try entering the admin password again?${C_RESET} ${C_DIM}[Y/n]${C_RESET} " retry_admin
    [[ -z "$retry_admin" || "$retry_admin" =~ ^[Yy]$ ]] || die "Stopped before creating administrator."
  done
fi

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
  printf '    %s3%s) Pause installation safely\n' "$C_LBLUE" "$C_RESET"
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
      die "Paused at API verification. Update token anytime with: sudo nexora-reseller token"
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
https_ready=false
while true; do
  info "Waiting for Caddy to issue TLS certificate for https://$domain ..."
  for attempt in $(seq 1 18); do
    if ready_check >/dev/null 2>&1; then
      https_ready=true
      break
    fi
    if (( attempt >= 4 )); then
      if compose logs --tail=20 web 2>&1 | grep -qE 'authorization failed|acme:error:|Timeout during connect'; then
        warn "Caddy reported an ACME validation error; stopping early to show the exact cause."
        break
      fi
    fi
    if (( attempt % 6 == 0 )); then
      info "Still waiting for HTTPS certificate (attempt $attempt/18)..."
    fi
    sleep 5
  done
  if [[ "$https_ready" == true ]]; then
    ok "HTTPS certificate and /health/ready verified."
    break
  fi
  warn "https://$domain/health/ready is not reachable yet."
  if [[ -f "$project_root/scripts/diagnose-https.py" ]]; then
    compose logs --tail=40 web 2>&1 | python3 "$project_root/scripts/diagnose-https.py" "$domain" --caddy-logs-stdin || true
  else
    compose logs --tail=20 web >&2 || true
  fi
  printf '\n    %s1%s) Flush ACME cache, restart Caddy & retry HTTPS now\n' "$C_LBLUE" "$C_RESET"
  printf '    %s2%s) Change panel domain right now\n' "$C_LBLUE" "$C_RESET"
  printf '    %s3%s) Finish setup now (open full SSL manager anytime via: sudo nexora-reseller ssl)\n' "$C_LBLUE" "$C_RESET"
  prompt "  ${C_WHITE}Choice [1-3]${C_RESET}: " tls_choice
  case "${tls_choice:-3}" in
    1)
      info "Flushing ACME locks and restarting Caddy..."
      compose exec -T web sh -c 'rm -rf /data/caddy/locks/* 2>/dev/null || true' || true
      compose restart web >/dev/null 2>&1 || true
      continue
      ;;
    2)
      new_domain=""
      while true; do
        prompt "  ${C_WHITE}New panel domain${C_RESET} ${C_DIM}(e.g. panel.yourdomain.com)${C_RESET}: " new_domain
        new_domain="$(printf '%s' "$new_domain" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]' | sed 's|^https\?://||; s|/.*||; s|:.*||')"
        if [[ ${#new_domain} -le 253 && "$new_domain" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ ]] \
           && [[ "$new_domain" != *.example && "$new_domain" != *.invalid && "$new_domain" != *.test && "$new_domain" != *.localhost ]]; then
          break
        fi
        bad "Enter a valid public domain name (without https://, path, or port)."
      done
      if /usr/local/bin/nexora-reseller --project-dir "$project_root" domain "$new_domain"; then
        domain="$new_domain"
        https_ready=true
        ok "Domain switched to $domain and HTTPS verified."
        break
      else
        domain="$new_domain"
        continue
      fi
      ;;
    *)
      warn "Finishing setup. Panel, database, and admin account are ready; once DNS/firewall is fixed run: sudo nexora-reseller ssl"
      break
      ;;
  esac
done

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
if [[ "$https_ready" == true ]]; then
  printf '  %sHTTPS / TLS  :%s %sVerified (live)%s\n' "$C_GRAY" "$C_RESET" "$C_GREEN" "$C_RESET"
else
  printf '  %sHTTPS / TLS  :%s %sPending — fix DNS/firewall then run: sudo nexora-reseller ssl%s\n' "$C_GRAY" "$C_RESET" "$C_YELLOW" "$C_RESET"
fi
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
printf '    sudo nexora-reseller ssl       %s# Diagnose DNS/firewall & retry HTTPS%s\n' "$C_DIM" "$C_RESET"
printf '    sudo nexora-reseller domain    %s# Change panel domain safely%s\n' "$C_DIM" "$C_RESET"
printf '    sudo nexora-reseller logs      %s# View app/web/db logs%s\n' "$C_DIM" "$C_RESET"
printf '    sudo nexora-reseller backup    %s# Validated DB backup%s\n' "$C_DIM" "$C_RESET"
printf '    sudo nexora-reseller token     %s# Rotate upstream API token%s\n' "$C_DIM" "$C_RESET"
printf '    sudo nexora-reseller doctor    %s# Sanitized diagnostics%s\n\n' "$C_DIM" "$C_RESET"
printf '  %sSecurity tip:%s Back up %s/.env encrypted off-server.\n' "$C_YELLOW" "$C_RESET" "$project_root"
printf '  %sChannel:%s t.me/yanexoravpn  %s·%s  %sSupport:%s t.me/crm_nexoravpn\n\n' \
  "$C_GRAY" "$C_RESET" "$C_GRAY" "$C_RESET" "$C_GRAY" "$C_RESET"
