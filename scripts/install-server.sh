#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$project_root"

current_stage="آماده‌سازی"
api_token=""

use_color() {
  local fd="$1"
  [[ -t "$fd" && -z "${NO_COLOR:-}" && "${TERM:-dumb}" != dumb ]]
}

ok() {
  if use_color 1; then
    printf '  \033[1;32m✓\033[0m %s\n' "$1"
  else
    printf '  [OK] %s\n' "$1"
  fi
}

warn() {
  if use_color 2; then
    printf '  \033[1;33m!\033[0m %s\n' "$1" >&2
  else
    printf '  [هشدار] %s\n' "$1" >&2
  fi
}

info() {
  if use_color 1; then
    printf '  \033[1;34mi\033[0m %s\n' "$1"
  else
    printf '  [اطلاع] %s\n' "$1"
  fi
}

die() {
  if use_color 2; then
    printf '\n\033[1;31m✗ خطا:\033[0m %s\n' "$1" >&2
  else
    printf '\nخطا: %s\n' "$1" >&2
  fi
  exit 1
}

step() {
  current_stage="مرحلهٔ $1 از 8: $2"
  if use_color 1; then
    printf '\n\033[1;36m[%s/8]\033[0m \033[1m%s\033[0m\n' "$1" "$2"
  else
    printf '\n[%s/8] %s\n' "$1" "$2"
  fi
}

on_error() {
  local exit_code="$?"
  unset api_token || true
  if use_color 2; then
    printf '\n\033[1;31m✗ نصب در «%s» با کد خروج %s متوقف شد.\033[0m\n' "$current_stage" "$exit_code" >&2
  else
    printf '\nنصب در «%s» با کد خروج %s متوقف شد.\n' "$current_stage" "$exit_code" >&2
  fi
  printf 'هیچ داده یا فایل .env موجود حذف نشده است.\n' >&2
  printf 'برای بررسی لاگ‌ها: cd %q && sudo docker compose logs --tail=100 app web db\n' "$project_root" >&2
  printf 'پشتیبانی: https://t.me/crm_nexoravpn\n' >&2
}
trap on_error ERR
trap 'unset api_token || true' EXIT

usage() {
  printf 'استفاده: sudo bash install.sh [--domain your.public-domain.tld] [--project-name nexora-reseller] [--api-base-url https://...]\n'
}

prompt() {
  local prompt_text="$1" target_name="$2" value=""
  [[ -r /dev/tty ]] || die 'برای دریافت امن تنظیمات، یک ترمینال تعاملی لازم است.'
  read -r -p "$prompt_text" value </dev/tty
  printf -v "$target_name" '%s' "$value"
}

prompt_secret() {
  local prompt_text="$1" target_name="$2" value=""
  [[ -r /dev/tty ]] || die 'برای دریافت امن تنظیمات، یک ترمینال تعاملی لازم است.'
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

[[ "$EUID" -eq 0 ]] || die 'نصب‌کننده را با sudo اجرا کنید: sudo bash install.sh'
[[ -f compose.yaml && -f Dockerfile && -f deploy/Caddyfile ]] || die 'نصب‌کننده باید از checkout کامل پروژه اجرا شود.'
[[ -f scripts/write-installer-env.py ]] || die 'ابزار امن ساخت تنظیمات نصب پیدا نشد.'
[[ -f scripts/installer-identity && "$(<scripts/installer-identity)" == "nexora-reseller-platform-v2" ]] || die 'این بسته نسخهٔ سازگار نصب پنل نمایندگی نیست.'
if [[ -e .env ]]; then
  printf '\nخطا: فایل .env در %s از قبل وجود دارد و بازنویسی نمی‌شود.\n' "$project_root" >&2
  printf 'اگر نصب قبلی نیمه‌تمام مانده است، از همین مسیر ادامه دهید:\n' >&2
  printf '  1) sudo docker compose up -d && sudo docker compose run --rm migrate\n' >&2
  printf '  2) sudo bash scripts/configure-api-token.sh   (در صورت نیاز به تغییر توکن)\n' >&2
  printf '  3) sudo install -m 0755 scripts/nexora /usr/local/bin/nexora-reseller\n' >&2
  printf '  4) sudo nexora-reseller --project-dir %q status\n' "$project_root" >&2
  exit 1
fi
[[ "$compose_project_name" =~ ^[a-z0-9][a-z0-9_-]{0,62}$ ]] || die 'نام پروژهٔ Compose باید با حروف کوچک لاتین، عدد، خط تیره یا زیرخط باشد.'
if [[ -e /usr/local/bin/nexora-reseller || -L /usr/local/bin/nexora-reseller ]]; then
  cmp -s /usr/local/bin/nexora-reseller scripts/nexora || die 'فرمان /usr/local/bin/nexora-reseller از قبل وجود دارد؛ پیش از نصب آن را بررسی کنید.'
fi

installed_version="$(cat VERSION 2>/dev/null || printf 'نامشخص')"
if use_color 1; then
  printf '\n\033[1;36m╔══════════════════════════════════════════════════════╗\033[0m\n'
  printf '\033[1;36m║\033[0m  \033[1mNEXORA RESELLER PLATFORM\033[0m  —  پنل نمایندگی نکسورا   \033[1;36m║\033[0m\n'
  printf '\033[1;36m║\033[0m  نسخهٔ %-10s  |  پشتیبانی: t.me/crm_nexoravpn  \033[1;36m║\033[0m\n' "$installed_version"
  printf '\033[1;36m╚══════════════════════════════════════════════════════╝\033[0m\n'
else
  printf '\n========================================================\n'
  printf '  NEXORA RESELLER PLATFORM — پنل نمایندگی نکسورا\n'
  printf '  نسخهٔ %s | پشتیبانی: https://t.me/crm_nexoravpn\n' "$installed_version"
  printf '========================================================\n'
fi

step 1 'بررسی سازگاری سرور و دریافت تنظیمات اپراتور'

command -v apt-get >/dev/null || die 'نصب خودکار فعلاً فقط روی سرورهای Ubuntu و Debian پشتیبانی می‌شود.'
[[ -r /etc/os-release ]] || die 'سیستم‌عامل این سرور شناسایی نشد.'
# shellcheck disable=SC1091
source /etc/os-release
case "${ID:-}" in
  ubuntu|debian) ;;
  *) die "نصب خودکار فقط Ubuntu و Debian را پشتیبانی می‌کند؛ سیستم شناسایی‌شده: ${ID:-نامشخص}." ;;
esac
arch="$(dpkg --print-architecture 2>/dev/null || true)"
case "$arch" in
  amd64|arm64) ;;
  *) die 'نسخهٔ خودکار نصب فقط روی معماری‌های amd64 و arm64 پشتیبانی می‌شود.' ;;
esac
ok "سیستم‌عامل تأیید شد: ${PRETTY_NAME:-$ID} ($arch)"

if [[ -z "$domain" ]]; then
  prompt 'دامنهٔ عمومی پنل (مثال: panel.yourdomain.tld): ' domain
fi
domain="$(printf '%s' "$domain" | tr '[:upper:]' '[:lower:]')"
[[ ${#domain} -le 253 && "$domain" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ ]] || die 'یک دامنهٔ عمومی معتبر بدون https://، مسیر یا شمارهٔ پورت وارد کنید.'
[[ "$domain" != *.example && "$domain" != *.invalid && "$domain" != *.test && "$domain" != *.localhost ]] || die 'به‌جای دامنهٔ نمونه، دامنهٔ عمومی واقعی خود را وارد کنید.'

prompt 'نام کاربری مدیر [admin]: ' admin_username
admin_username="${admin_username:-admin}"
[[ "$admin_username" =~ ^[a-zA-Z0-9._@+-]{1,150}$ ]] || die 'نام کاربری فقط می‌تواند شامل حروف لاتین، عدد و . _ @ + - باشد.'
[[ "$api_base_url" =~ ^https://[^[:space:]]+$ ]] || die 'نشانی پایهٔ API باید با https:// شروع شود و فاصله نداشته باشد.'

while [[ -z "$api_token" || "$api_token" =~ [[:space:]] ]]; do
  if [[ -n "$api_token" ]]; then
    warn 'توکن نباید فاصله یا نویسهٔ خالی داشته باشد؛ دوباره وارد کنید.'
  fi
  prompt_secret 'توکن API مجاز شما (ورودی مخفی است): ' api_token
done

printf '\nخلاصهٔ تنظیمات نصب:\n'
info "مسیر نصب: $project_root"
info "شناسهٔ پروژهٔ Compose: $compose_project_name"
info "دامنهٔ عمومی: $domain"
info "نام کاربری مدیر اولیه: $admin_username"
info "نشانی API بالادستی: $api_base_url"
info 'توکن API: امن دریافت شد و نمایش داده نمی‌شود'
info 'HTTPS: پس از آماده‌بودن DNS و پورت‌های 80/443 توسط Caddy صادر می‌شود'
printf '\n'
prompt 'ادامهٔ نصب خودکار روی این سرور؟ [y/N] ' confirm
[[ "$confirm" =~ ^[Yy]$ ]] || { printf 'لغو شد؛ هیچ فایل پیکربندی نوشته نشد.\n'; exit 0; }

install_docker_repository() {
  local docker_arch codename
  docker_arch="$(dpkg --print-architecture)"
  codename="${UBUNTU_CODENAME:-${VERSION_CODENAME:-}}"
  [[ -n "$codename" ]] || die 'نسخهٔ Ubuntu یا Debian سرور شناسایی نشد.'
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

step 2 'بررسی DNS دامنه و دسترسی شبکه'
if ! getent ahosts "$domain" >/dev/null 2>&1; then
  die "دامنهٔ '$domain' هنوز در DNS پیدا نمی‌شود. رکوردهای A/AAAA دامنه را به IP عمومی سرور وصل کنید و پس از انتشار DNS نصب را دوباره اجرا کنید."
fi
info 'بررسی تطبیق رکوردهای DNS دامنه با IP عمومی سرور...'
if ! python3 scripts/check-installer-domain.py "$domain"; then
  warn 'برای صدور گواهی HTTPS، دامنه باید از اینترنت به همین VPS برسد و پورت‌های ورودی TCP 80 و 443 باز باشند.'
  prompt 'اگر DNS عمداً پشت پراکسی یا load balancer است و مسیر اتصال را بررسی کرده‌اید، ادامه می‌دهید؟ [y/N] ' dns_override
  [[ "$dns_override" =~ ^[Yy]$ ]] || die 'نصب تا اصلاح DNS متوقف شد؛ هیچ فایل پیکربندی برنامه ایجاد نشد.'
else
  ok 'رکوردهای DNS دامنه با نشانی عمومی سرور هم‌خوان هستند.'
fi

step 3 'بررسی منابع سرور و تداخل پورت‌ها'
ram_mb="$(awk '/MemTotal:/ {print int($2 / 1024)}' /proc/meminfo)"
disk_kb="$(df -Pk "$project_root" | awk 'NR == 2 {print $4}')"
[[ -n "$ram_mb" && "$ram_mb" -ge 2048 ]] || die "برای ساخت اولیهٔ imageها دست‌کم ۲ گیگابایت RAM لازم است (مقدار فعلی: ${ram_mb:-0} MB)."
[[ -n "$disk_kb" && "$disk_kb" -ge 5242880 ]] || die 'برای imageها و پایگاه‌داده دست‌کم ۵ گیگابایت فضای آزاد لازم است.'
ok "منابع سرور کافی است (RAM: ${ram_mb} MB، فضای آزاد: $((disk_kb / 1024)) MB)"

for port in 80 443; do
  if ss -H -ltn "sport = :$port" 2>/dev/null | grep -q .; then
    printf 'پورت TCP %s از قبل در حال استفاده است:\n' "$port" >&2
    ss -ltnp "sport = :$port" >&2 || true
    die 'سرویس استفاده‌کننده از این پورت را بررسی کنید؛ نصب‌کننده هیچ سرویس دیگری را متوقف نمی‌کند.'
  fi
done
if ss -H -lun 'sport = :443' 2>/dev/null | grep -q .; then
  printf 'پورت UDP 443 از قبل در حال استفاده است:\n' >&2
  ss -lunp 'sport = :443' >&2 || true
  die 'سرویس استفاده‌کننده از پورت UDP 443 را بررسی کنید؛ نصب‌کننده هیچ سرویس دیگری را متوقف نمی‌کند.'
fi
ok 'پورت‌های TCP 80، TCP 443 و UDP 443 آزاد هستند.'

step 4 'آماده‌سازی Docker و افزونهٔ Compose'
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  info 'Docker Engine و افزونهٔ Compose از مخزن رسمی Docker نصب می‌شوند...'
  install_docker_repository
fi
systemctl enable --now docker
docker info >/dev/null 2>&1 || die 'Docker Engine اجرا نشد؛ وضعیت systemctl سرویس Docker را بررسی کنید.'
docker compose version >/dev/null 2>&1 || die 'افزونهٔ Docker Compose پس از نصب در دسترس نیست.'
ok 'Docker Engine و Docker Compose آماده هستند.'

step 5 'ساخت تنظیمات امن (.env) و بررسی فایروال'
NEXORA_INSTALLER_API_TOKEN="$api_token" \
  python3 scripts/write-installer-env.py \
    --initialize "$domain" \
    --project-name "$compose_project_name" \
    --api-base-url "$api_base_url"
unset api_token
chmod +x deploy/postgres/01-create-roles.sh
ok 'فایل .env با رازهای تصادفی جدید و دسترسی محدود 0600 ساخته شد.'

if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q 'Status: active'; then
  warn 'فایروال UFW روی این سرور فعال است. نصب‌کننده به‌طور خودکار قوانین فایروال را تغییر نمی‌دهد.'
  warn 'اگر پورت‌های وب هنوز باز نیستند، پس از بررسی دسترسی SSH دستورهای زیر را اجرا کنید:'
  printf '    sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw allow 443/udp\n' >&2
fi

step 6 'ساخت imageها، راه‌اندازی پایگاه‌داده و اجرای migrationها'
info 'در حال ساخت imageهای برنامه و وب‌سرور (این مرحله ممکن است چند دقیقه طول بکشد)...'
compose build app web
ok 'imageهای برنامه و وب‌سرور با موفقیت ساخته شدند.'

info 'راه‌اندازی پایگاه‌دادهٔ خصوصی PostgreSQL...'
compose up -d db
database_container="$(compose ps -q db)"
[[ -n "$database_container" ]] || die 'کانتینر پایگاه‌داده شروع نشد.'
for attempt in $(seq 1 60); do
  health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$database_container")"
  [[ "$health" == healthy ]] && break
  [[ "$health" != unhealthy && "$health" != exited ]] || { compose logs --tail=80 db; die 'راه‌اندازی پایگاه‌داده ناموفق بود.'; }
  sleep 2
done
[[ "${health:-}" == healthy ]] || { compose logs --tail=80 db; die 'پایگاه‌داده در زمان تعیین‌شده آماده نشد.'; }
ok 'پایگاه‌داده آماده و سالم است.'

info 'اجرای migrationهای پایگاه‌داده...'
compose run --rm migrate
ok 'ساختار پایگاه‌داده با موفقیت اعمال شد.'

step 7 'راه‌اندازی برنامه، ساخت حساب مدیر و بررسی اتصال API'
compose up -d app web
app_container="$(compose ps -q app)"
[[ -n "$app_container" ]] || die 'کانتینر برنامه شروع نشد.'
for attempt in $(seq 1 60); do
  health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$app_container")"
  [[ "$health" == healthy ]] && break
  [[ "$health" != unhealthy && "$health" != exited ]] || { compose logs --tail=80 app; die 'بررسی آمادگی برنامه ناموفق بود.'; }
  sleep 2
done
[[ "${health:-}" == healthy ]] || { compose logs --tail=80 app; die 'برنامه در زمان تعیین‌شده آماده نشد.'; }
ok 'سرویس برنامه اجرا و سالم است.'

info 'ساخت حساب مدیر اولیه (رمز عبور حداقل ۱۲ نویسه و مخفی دریافت می‌شود)...'
compose exec -it app python manage.py bootstrap_admin "$admin_username" </dev/tty
ok "حساب مدیر '$admin_username' ایجاد شد."

info 'بررسی اتصال API بالادستی با درخواست فقط‌خواندنی موجودی...'
if ! compose exec -T app python manage.py shell -c 'from core.connectix import get_balance; import sys; sys.exit(0 if get_balance() is not None else 1)' >/dev/null 2>&1; then
  warn 'برنامه اجرا شده است، اما اتصال API تأیید نشد.'
  warn 'توکن، نشانی پایه و دسترسی شبکهٔ سرور را بررسی کنید و سپس اجرا کنید:'
  printf '    cd %q && sudo bash scripts/configure-api-token.sh\n' "$project_root" >&2
  exit 1
fi
ok 'اتصال فقط‌خواندنی به سرویس API بالادستی تأیید شد.'

step 8 'نصب ابزار مدیریت و تأیید واقعی گواهی HTTPS'
install -d -m 0755 /etc/nexora-reseller
printf '%s\n' "$project_root" >/etc/nexora-reseller/project-dir
chmod 0644 /etc/nexora-reseller/project-dir
if [[ ! -e /usr/local/bin/nexora-reseller && ! -L /usr/local/bin/nexora-reseller ]]; then
  install -m 0755 scripts/nexora /usr/local/bin/nexora-reseller
  ok 'ابزار مدیریت /usr/local/bin/nexora-reseller نصب شد.'
else
  ok 'ابزار مدیریت /usr/local/bin/nexora-reseller از قبل منطبق و آماده است.'
fi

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

info "انتظار برای صدور گواهی TLS و تأیید واقعی https://$domain/health/ready ..."
https_ready=false
for attempt in $(seq 1 60); do
  if ready_check >/dev/null 2>&1; then
    https_ready=true
    break
  fi
  if (( attempt % 6 == 0 )); then
    info "همچنان در انتظار صدور گواهی HTTPS (تلاش $attempt از 60)..."
  fi
  sleep 5
done
[[ "$https_ready" == true ]] || {
  compose logs --tail=80 web
  die "برنامه اجرا شده است، اما HTTPS برای https://$domain آماده نیست. DNS عمومی و پورت‌های ورودی 80 و 443 (و فایروال ارائه‌دهندهٔ VPS) را بررسی کنید و سپس sudo nexora-reseller logs web را ببینید."
}
ok "گواهی HTTPS و پاسخ آمادگی واقعی برای https://$domain تأیید شد."

trap - ERR
if use_color 1; then
  printf '\n\033[1;32m╔══════════════════════════════════════════════════════╗\033[0m\n'
  printf '\033[1;32m║         نصب پنل نمایندگی نکسورا با موفقیت کامل شد     ║\033[0m\n'
  printf '\033[1;32m╚══════════════════════════════════════════════════════╝\033[0m\n'
else
  printf '\n========================================================\n'
  printf '         نصب پنل نمایندگی نکسورا با موفقیت کامل شد\n'
  printf '========================================================\n'
fi
printf '  نسخه: %s\n' "$installed_version"
printf '  نشانی پنل: https://%s/\n' "$domain"
printf '  مدیر اولیه: %s (رمز نمایش داده نمی‌شود)\n' "$admin_username"
printf '  مسیر نصب: %s\n' "$project_root"
printf '  شناسهٔ پروژهٔ Compose: %s\n' "$compose_project_name"
printf '  سلامت برنامه، پایگاه‌داده، API و گواهی HTTPS: تأیید شد\n'
printf '\nمنوی تعاملی مدیریت (دسترسی سریع به همه‌چیز):\n'
printf '  sudo nexora-reseller\n'
printf '\nفرمان‌های مستقیم:\n'
printf '  sudo nexora-reseller status\n'
printf '  sudo nexora-reseller logs [app|web|db]\n'
printf '  sudo nexora-reseller backup\n'
printf '  sudo nexora-reseller restore <backup-file>\n'
printf '  cd %q && sudo bash scripts/configure-api-token.sh\n' "$project_root"
printf '\nتوصیهٔ امنیتی: یک نسخهٔ رمزگذاری‌شده از فایل %s/.env را خارج از این سرور نگه دارید.\n' "$project_root"
printf '\nپشتیبانی مشتریان: https://t.me/crm_nexoravpn\n'
printf 'کانال نکسورا: https://t.me/yanexoravpn\n'
