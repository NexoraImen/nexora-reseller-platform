#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$project_root"

api_token=""
trap 'unset api_token || true' EXIT

[[ "$EUID" -eq 0 ]] || { printf 'خطا: این اسکریپت را با sudo اجرا کنید: sudo bash scripts/configure-api-token.sh\n' >&2; exit 1; }
[[ -f .env && -f compose.yaml ]] || { printf 'خطا: این دستور باید از مسیر نصب‌شدهٔ پروژه که دارای .env و compose.yaml است اجرا شود.\n' >&2; exit 1; }
[[ -r /dev/tty ]] || { printf 'خطا: برای ورود امن توکن، یک ترمینال تعاملی لازم است.\n' >&2; exit 1; }

compose() {
  docker compose --env-file "$project_root/.env" --project-directory "$project_root" -f "$project_root/compose.yaml" "$@"
}

current_url="$(awk -F= '$1 == "CONNECTIX_API_BASE_URL" {sub(/^[^=]*=/, ""); print; exit}' "$project_root/.env")"
current_url="${current_url:-https://seller-api.connectix.vip/externel/v1}"

read -r -p "نشانی پایهٔ API بالادستی [$current_url]: " new_url </dev/tty
new_url="${new_url:-$current_url}"
[[ "$new_url" =~ ^https://[^[:space:]]+$ ]] || { printf 'خطا: نشانی پایهٔ API باید با https:// شروع شود و فاصله نداشته باشد.\n' >&2; exit 1; }

while [[ -z "$api_token" || "$api_token" =~ [[:space:]] ]]; do
  if [[ -n "$api_token" ]]; then
    printf '\nتوکن نباید فاصله یا نویسهٔ خالی داشته باشد؛ دوباره وارد کنید.\n' >/dev/tty
  fi
  read -r -s -p 'توکن جدید API بالادستی (ورودی مخفی است): ' api_token </dev/tty
  printf '\n' >/dev/tty
done

NEXORA_INSTALLER_API_TOKEN="$api_token" \
  python3 scripts/write-installer-env.py --set-api-token --api-base-url "$new_url"
unset api_token

compose up -d --no-deps --force-recreate app >/dev/null
app_container="$(compose ps -q app)"
[[ -n "$app_container" ]] || { printf 'خطا: کانتینر برنامه شروع نشد.\n' >&2; exit 1; }
for attempt in $(seq 1 60); do
  health="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$app_container")"
  [[ "$health" == healthy ]] && break
  [[ "$health" != unhealthy && "$health" != exited ]] || { printf 'خطا: بررسی آمادگی برنامه ناموفق بود.\n' >&2; exit 1; }
  sleep 2
done
[[ "${health:-}" == healthy ]] || { printf 'خطا: برنامه در زمان تعیین‌شده آماده نشد.\n' >&2; exit 1; }

if compose exec -T app python manage.py shell -c 'from core.connectix import get_balance; import sys; sys.exit(0 if get_balance() is not None else 1)' >/dev/null 2>&1; then
  printf 'اتصال فقط‌خواندنی API تأیید شد و برنامه اکنون از تنظیمات جدید استفاده می‌کند.\n'
  exit 0
fi

printf 'تنظیمات به‌صورت امن در .env ذخیره شد، اما بررسی اتصال ناموفق بود. توکن، نشانی پایه و دسترسی شبکه را بررسی کنید و دوباره اجرا نمایید.\n' >&2
exit 1
