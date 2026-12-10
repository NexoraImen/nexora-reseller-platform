#!/usr/bin/env bash
set -Eeuo pipefail

repo="NexoraImen/nexora-reseller-platform"
install_dir="/opt/nexora-reseller-platform"
legacy_install_dir="/opt/nexora-panel"
script_file="${BASH_SOURCE[0]-}"

usage() {
  printf 'استفاده: install.sh [--domain your.public-domain.tld] [--project-name nexora-reseller] [--api-base-url https://...] [--allow-coexist]\n'
}

if [[ -n "$script_file" && -f "$script_file" ]]; then
  script_dir="$(cd "$(dirname "$script_file")" && pwd)"
  if [[ -f "$script_dir/compose.yaml" && -f "$script_dir/scripts/install-server.sh" ]]; then
    exec bash "$script_dir/scripts/install-server.sh" "$@"
  fi
fi

if [[ $# -eq 1 && ( "$1" == "-h" || "$1" == "--help" ) ]]; then
  usage
  exit 0
fi

allow_coexist=false
forwarded_args=()
while (($#)); do
  case "$1" in
    --domain|--project-name|--api-base-url)
      if (($# < 2)) || [[ -z "$2" ]]; then
        usage >&2
        exit 2
      fi
      forwarded_args+=("$1" "$2")
      shift 2
      ;;
    --allow-coexist)
      allow_coexist=true
      shift
      ;;
    *)
      usage >&2
      printf 'گزینهٔ پشتیبانی‌نشده در bootstrap انتشار: %s\n' "$1" >&2
      exit 2
      ;;
  esac
done
set -- "${forwarded_args[@]}"

[[ "$EUID" -eq 0 ]] || { printf 'این bootstrap را با sudo اجرا کنید.\n' >&2; exit 1; }
command -v curl >/dev/null || { printf 'برای دریافت انتشار، curl لازم است.\n' >&2; exit 1; }
if ! command -v python3 >/dev/null || ! command -v tar >/dev/null; then
  command -v apt-get >/dev/null || { printf 'برای دریافت انتشار در این سیستم Python 3 و tar لازم است.\n' >&2; exit 1; }
  apt-get update
  apt-get install -y python3 tar
fi

if [[ -e "$install_dir" ]]; then
  printf 'مسیر نصب از قبل وجود دارد: %s\n' "$install_dir" >&2
  printf 'برای ادامه یا مدیریت همان نصب:\n' >&2
  printf '  cd %s && sudo bash scripts/install-server.sh\n' "$install_dir" >&2
  printf '  یا اگر نصب کامل شده: sudo nexora-reseller\n' >&2
  exit 1
fi

if [[ -e "$legacy_install_dir" ]]; then
  printf 'توجه: یک پوشهٔ قدیمی در %s روی این سرور وجود دارد.\n' "$legacy_install_dir" >&2
  printf 'نصب‌کننده هرگز آن پوشه را جابه‌جا، جایگزین یا حذف نمی‌کند و نصب جدید را در %s قرار می‌دهد.\n' "$install_dir" >&2
  if [[ -f "$legacy_install_dir/.env" && "$allow_coexist" != true ]]; then
    if [[ -t 0 ]] && (: </dev/tty) 2>/dev/null; then
      printf 'اگر مطمئن هستید پورت‌های 80 و 443 آزاد هستند، می‌توانید نصب جدید را در %s ادامه دهید.\n' "$install_dir" >/dev/tty
      read -r -p 'ادامهٔ نصب جداگانه در /opt/nexora-reseller-platform؟ [y/N] ' legacy_confirm </dev/tty
      [[ "$legacy_confirm" =~ ^[Yy]$ ]] || {
        printf 'نصب متوقف شد؛ هیچ تغییری در %s اعمال نشد.\n' "$legacy_install_dir" >&2
        exit 1
      }
    else
      printf 'برای نصب جداگانه کنار پوشهٔ قبلی (با حفظ کامل %s)، گزینهٔ --allow-coexist را اضافه کنید.\n' "$legacy_install_dir" >&2
      exit 1
    fi
  fi
fi

metadata="$(curl --proto '=https' --proto-redir '=https' --tlsv1.2 -fsSL -H 'Accept: application/vnd.github+json' "https://api.github.com/repos/$repo/releases/latest")" || {
  printf 'خواندن آخرین انتشار ممکن نشد. دسترسی این سرور به مخزن را بررسی کنید یا از روش git clone استفاده نمایید.\n' >&2
  exit 1
}
tag="$(python3 -c 'import json,sys; print(json.load(sys.stdin).get("tag_name", ""))' <<<"$metadata")"
[[ -n "$tag" ]] || { printf 'هیچ انتشار منتشرشده‌ای پیدا نشد.\n' >&2; exit 1; }
[[ "$tag" =~ ^[[:alnum:]._-]+$ ]] || { printf 'برچسب آخرین انتشار معتبر نیست.\n' >&2; exit 1; }
archive_name="nexora-reseller-platform-$tag.tar.gz"
mapfile -t release_urls < <(python3 -c '
import json,sys
assets = {item.get("name"): item.get("browser_download_url", "") for item in json.load(sys.stdin).get("assets", [])}
for name in (sys.argv[1], sys.argv[1] + ".sha256"):
    print(assets.get(name, ""))
' "$archive_name" <<<"$metadata")
unset metadata
[[ ${#release_urls[@]} -eq 2 && -n "${release_urls[0]}" && -n "${release_urls[1]}" ]] || {
  printf 'بسته یا فایل SHA-256 مورد انتظار در آخرین انتشار نیست.\n' >&2
  exit 1
}
for asset_url in "${release_urls[@]}"; do
  [[ "$asset_url" == "https://github.com/$repo/releases/download/$tag/"* ]] || {
    printf 'نشانی دریافت فایل در آخرین انتشار مورد انتظار نیست.\n' >&2
    exit 1
  }
done
command -v sha256sum >/dev/null || { printf 'برای اعتبارسنجی بسته، sha256sum لازم است.\n' >&2; exit 1; }

install -d -m 0755 /opt
tmp_dir="$(mktemp -d -p /opt nexora-installer.XXXXXX)"
release_dir="$tmp_dir/source"
mkdir -m 0755 "$release_dir"
cleanup() { rm -rf -- "$tmp_dir"; }
trap cleanup EXIT
printf 'دریافت انتشار %s...\n' "$tag"
curl --proto '=https' --proto-redir '=https' --tlsv1.2 -fsSL "${release_urls[0]}" -o "$tmp_dir/$archive_name"
curl --proto '=https' --proto-redir '=https' --tlsv1.2 -fsSL "${release_urls[1]}" -o "$tmp_dir/$archive_name.sha256"
checksum_hash="$(awk 'NR == 1 {print $1}' "$tmp_dir/$archive_name.sha256")"
checksum_name="$(awk 'NR == 1 {print $2}' "$tmp_dir/$archive_name.sha256")"
[[ "$checksum_hash" =~ ^[[:xdigit:]]{64}$ && "$checksum_name" == "$archive_name" && "$(wc -l < "$tmp_dir/$archive_name.sha256")" -eq 1 ]] || {
  printf 'فایل checksum ناقص است یا نام بستهٔ دیگری را دارد.\n' >&2
  exit 1
}
(cd "$tmp_dir" && sha256sum --check --status "$archive_name.sha256") || {
  printf 'هش بسته با checksum مطابقت ندارد؛ نصب متوقف شد.\n' >&2
  exit 1
}
tar -xzf "$tmp_dir/$archive_name" -C "$release_dir" --strip-components=1
[[ -f "$release_dir/compose.yaml" && -f "$release_dir/scripts/install-server.sh" ]] || {
  printf 'بستهٔ انتخاب‌شده کامل نیست.\n' >&2
  exit 1
}
[[ -f "$release_dir/scripts/installer-identity" && "$(<"$release_dir/scripts/installer-identity")" == "nexora-reseller-platform-v2" ]] || {
  printf 'آخرین انتشار عمومی (%s) هنوز نصب‌کنندهٔ مستقل نسخهٔ جدید را ندارد.\n' "$tag" >&2
  printf 'می‌توانید مستقیم با git clone نصب کنید:\n' >&2
  printf '  git clone https://github.com/%s.git /opt/nexora-reseller-platform\n' "$repo" >&2
  printf '  cd /opt/nexora-reseller-platform && sudo bash install.sh\n' >&2
  exit 1
}
mv -- "$release_dir" "$install_dir"
bash "$install_dir/scripts/install-server.sh" "$@"
