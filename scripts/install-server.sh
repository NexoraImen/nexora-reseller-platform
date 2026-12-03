#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$project_root"

usage() {
  printf 'Usage: sudo bash install.sh [--domain your.public-domain.tld]\n'
}

die() {
  printf 'Error: %s\n' "$1" >&2
  exit 1
}

prompt() {
  local prompt_text="$1" target_name="$2" value=""
  [[ -r /dev/tty ]] || die 'An interactive terminal is required for secure setup.'
  read -r -p "$prompt_text" value </dev/tty
  printf -v "$target_name" '%s' "$value"
}

prompt_secret() {
  local prompt_text="$1" target_name="$2" value=""
  [[ -r /dev/tty ]] || die 'An interactive terminal is required for secure setup.'
  read -r -s -p "$prompt_text" value </dev/tty
  printf '\n' >/dev/tty
  printf -v "$target_name" '%s' "$value"
}

domain=""
while (($#)); do
  case "$1" in
    --domain)
      [[ $# -ge 2 ]] || { usage >&2; exit 2; }
      domain="$2"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *) usage >&2; exit 2 ;;
  esac
done

[[ "$EUID" -eq 0 ]] || die 'Run the installer with sudo: sudo bash install.sh'
[[ -f compose.yaml && -f Dockerfile && -f deploy/Caddyfile ]] || die 'Run the installer from a complete project checkout.'
[[ -f scripts/write-installer-env.py ]] || die 'The installer environment helper is missing.'
[[ ! -e .env ]] || die 'An .env file already exists. Keep it and use the documented recovery commands; do not replace its secrets.'
if [[ -e /usr/local/bin/nexora || -L /usr/local/bin/nexora ]]; then
  cmp -s /usr/local/bin/nexora scripts/nexora || die 'فرمان /usr/local/bin/nexora از قبل متعلق به برنامهٔ دیگری است؛ پیش از نصب آن را بررسی کنید.'
fi

command -v apt-get >/dev/null || die 'Automatic setup currently supports Ubuntu and Debian servers.'
[[ -r /etc/os-release ]] || die 'Cannot identify this server operating system.'
# shellcheck disable=SC1091
source /etc/os-release
case "${ID:-}" in
  ubuntu|debian) ;;
  *) die "Automatic setup supports Ubuntu and Debian; detected '${ID:-unknown}'." ;;
esac
case "$(dpkg --print-architecture 2>/dev/null || true)" in
  amd64|arm64) ;;
  *) die 'نسخهٔ خودکار نصب فقط روی معماری‌های amd64 و arm64 پشتیبانی می‌شود.' ;;
esac

if [[ -z "$domain" ]]; then
  prompt 'Panel domain (for example panel.example.com): ' domain
fi
domain="$(printf '%s' "$domain" | tr '[:upper:]' '[:lower:]')"
[[ ${#domain} -le 253 && "$domain" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ ]] || die 'Enter a real public DNS name without https://, a path, or a port.'
[[ "$domain" != *.example && "$domain" != *.invalid && "$domain" != *.test && "$domain" != *.localhost ]] || die 'Replace the example domain with your real public DNS name.'

prompt 'Administrator username [admin]: ' admin_username
admin_username="${admin_username:-admin}"
[[ "$admin_username" =~ ^[a-zA-Z0-9._@+-]{1,150}$ ]] || die 'Use letters, numbers, dot, underscore, @, +, or hyphen for the administrator username.'

printf 'Provider API token (input is hidden): '
api_token=""
while [[ -z "$api_token" || "$api_token" =~ [[:space:]] ]]; do
  if [[ -n "$api_token" ]]; then
    printf 'The token cannot contain whitespace. Please try again.\n' >/dev/tty
  fi
  prompt_secret '' api_token
done
trap 'unset api_token || true' EXIT

printf '\nInstall summary\n'
printf '  Domain: %s\n' "$domain"
printf '  Administrator: %s\n' "$admin_username"
printf '  HTTPS: automatic with Caddy after DNS and ports are ready\n'
printf '  API token: received securely; it will not be printed\n\n'
prompt 'Continue with automatic server setup? [y/N] ' confirm
[[ "$confirm" =~ ^[Yy]$ ]] || { printf 'Cancelled; no project configuration was written.\n'; exit 0; }

install_docker_repository() {
  local arch codename
  arch="$(dpkg --print-architecture)"
  codename="${UBUNTU_CODENAME:-${VERSION_CODENAME:-}}"
  [[ -n "$codename" ]] || die 'Cannot determine the Ubuntu/Debian release codename.'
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
Architectures: $arch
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

if ! getent ahosts "$domain" >/dev/null 2>&1; then
  die "دامنهٔ '$domain' هنوز در DNS پیدا نمی‌شود. رکوردهای دامنه را به IP عمومی سرور وصل کنید، برای انتشار DNS صبر کنید و نصب را دوباره اجرا کنید."
fi
printf '\nبررسی رکوردهای DNS دامنه؛ برای این بررسی IP عمومی از یک سرویس اینترنتی خوانده می‌شود.\n'
if ! python3 scripts/check-installer-domain.py "$domain"; then
  printf '\nبرای صدور گواهی، دامنه باید از اینترنت به همین VPS برسد و ورودی TCP پورت‌های 80 و 443 آزاد باشد.\n'
  prompt 'اگر DNS را عمداً پشت پراکسی یا load balancer گذاشته‌اید و مسیر را بررسی کرده‌اید، ادامه می‌دهید؟ [y/N] ' dns_override
  [[ "$dns_override" =~ ^[Yy]$ ]] || die 'نصب تا اصلاح DNS متوقف شد؛ هیچ فایل پیکربندی برنامه ایجاد نشد.'
fi
ram_mb="$(awk '/MemTotal:/ {print int($2 / 1024)}' /proc/meminfo)"
disk_kb="$(df -Pk "$project_root" | awk 'NR == 2 {print $4}')"
[[ -n "$ram_mb" && "$ram_mb" -ge 2048 ]] || die 'At least 2 GiB of RAM is required for the first Docker build.'
[[ -n "$disk_kb" && "$disk_kb" -ge 5242880 ]] || die 'At least 5 GiB of free disk space is required for the application images and database.'

for port in 80 443; do
  if ss -H -ltn "sport = :$port" 2>/dev/null | grep -q .; then
    printf 'Port %s is already in use:\n' "$port" >&2
    ss -ltnp "sport = :$port" >&2 || true
    die 'Stop the service using this port before installing the web gateway.'
  fi
done
if ss -H -lun 'sport = :443' 2>/dev/null | grep -q .; then
  printf 'UDP port 443 is already in use:\n' >&2
  ss -lunp 'sport = :443' >&2 || true
  die 'Stop the service using UDP port 443 before installing the web gateway.'
fi

if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  printf 'Installing Docker Engine and the Compose plugin from the official Docker repository...\n'
  install_docker_repository
fi
systemctl enable --now docker
docker info >/dev/null 2>&1 || die 'Docker Engine did not start. Check systemctl status docker.'
docker compose version >/dev/null 2>&1 || die 'Docker Compose is unavailable after Docker setup.'

NEXORA_INSTALLER_API_TOKEN="$api_token" python3 scripts/write-installer-env.py --initialize "$domain"
unset api_token
chmod +x deploy/postgres/01-create-roles.sh

if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q 'Status: active'; then
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
  ufw allow 443/udp >/dev/null
  printf 'Allowed web traffic through the active UFW firewall.\n'
fi

printf 'Building the application images...\n'
docker compose build app web
printf 'Starting and checking the private database...\n'
docker compose up -d db
database_container="$(docker compose ps -q db)"
[[ -n "$database_container" ]] || die 'The database container did not start.'
for attempt in $(seq 1 60); do
  health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$database_container")"
  [[ "$health" == healthy ]] && break
  [[ "$health" != unhealthy && "$health" != exited ]] || { docker compose logs --tail=80 db; die 'The database failed to start.'; }
  sleep 2
done
[[ "${health:-}" == healthy ]] || { docker compose logs --tail=80 db; die 'The database did not become healthy in time.'; }

docker compose run --rm migrate
docker compose up -d app web
app_container="$(docker compose ps -q app)"
[[ -n "$app_container" ]] || die 'The application container did not start.'
for attempt in $(seq 1 60); do
  health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$app_container")"
  [[ "$health" == healthy ]] && break
  [[ "$health" != unhealthy && "$health" != exited ]] || { docker compose logs --tail=80 app; die 'The application failed its readiness check.'; }
  sleep 2
done
[[ "${health:-}" == healthy ]] || { docker compose logs --tail=80 app; die 'The application did not become healthy in time.'; }

printf 'Creating the initial administrator account...\n'
docker compose exec -it app python manage.py bootstrap_admin "$admin_username" </dev/tty

printf 'Checking the configured provider token with a read-only balance request...\n'
if ! docker compose exec -T app python manage.py shell -c 'from core.connectix import get_balance; import sys; sys.exit(0 if get_balance() is not None else 1)' >/dev/null 2>&1; then
  printf '\nThe application is running, but the API connection could not be verified.\n' >&2
  printf 'Check the token/network, then run: sudo bash scripts/configure-api-token.sh\n' >&2
  exit 1
fi

if [[ ! -e /usr/local/bin/nexora && ! -L /usr/local/bin/nexora ]]; then
  install -m 0755 scripts/nexora /usr/local/bin/nexora
fi

printf 'Waiting for Caddy to issue and verify the HTTPS certificate...\n'
https_ready=false
for attempt in $(seq 1 60); do
  if curl --fail --silent --max-time 8 "https://$domain/health/ready" >/dev/null 2>&1; then
    https_ready=true
    break
  fi
  sleep 5
done
[[ "$https_ready" == true ]] || {
  docker compose logs --tail=80 web
  die "The app is running, but HTTPS is not ready for https://$domain. Confirm public DNS and inbound ports 80/443, then check 'docker compose logs --tail=100 web'."
}

installed_version="$(cat VERSION 2>/dev/null || printf 'نامشخص')"
printf '\n╔══════════════════════════════════════════════╗\n'
printf '║          نصب نکسورا با موفقیت کامل شد         ║\n'
printf '╚══════════════════════════════════════════════╝\n'
printf '  نسخه: %s\n' "$installed_version"
printf '  نشانی پنل: https://%s/\n' "$domain"
printf '  سلامت برنامه و پایگاه داده: تأیید شد\n'
printf '  گواهی HTTPS و دسترسی امن دامنه: تأیید شد\n'
printf '  اتصال API با درخواست فقط‌خواندنی: تأیید شد\n'
printf '  مدیر اولیه: %s (رمز نمایش داده نمی‌شود)\n' "$admin_username"
printf '  مسیر نصب: %s\n' "$project_root"
printf '\nمدیریت سرویس‌ها:\n'
printf '  cd %q && sudo docker compose ps\n' "$project_root"
printf '  cd %q && sudo docker compose logs --tail=100 app web db\n' "$project_root"
printf '  cd %q && sudo bash scripts/configure-api-token.sh\n' "$project_root"
printf '\nپشتیبانی مشتریان: https://t.me/crm_nexoravpn\n'
printf 'کانال نکسورا: https://t.me/yanexoravpn\n'
