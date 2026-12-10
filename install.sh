#!/usr/bin/env bash
set -Eeuo pipefail

repo="NexoraImen/nexora-reseller-platform"
install_dir="/opt/nexora-reseller-platform"
legacy_install_dir="/opt/nexora-panel"
script_file="${BASH_SOURCE[0]-}"

usage() {
  printf 'استفاده: install.sh [--domain your.public-domain.tld] [--project-name nexora-reseller] [--api-base-url https://...]\n'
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
forwarded_args=("$@")
while (($#)); do
  case "$1" in
    --domain|--project-name|--api-base-url)
      if (($# < 2)) || [[ -z "$2" ]]; then
        usage >&2
        exit 2
      fi
      shift 2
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
[[ ! -e "$install_dir" ]] || { printf 'مسیر نصب از قبل وجود دارد: %s. برای مدیریت یا ترمیم، همان نصب را بررسی کنید.\n' "$install_dir" >&2; exit 1; }
[[ ! -e "$legacy_install_dir" ]] || {
  printf 'یک نصب قبلی در %s پیدا شد. پیش از نصب پنل نمایندگی، هویت آن را بررسی کنید.\n' "$legacy_install_dir" >&2
  printf 'bootstrap آن نصب را جابه‌جا، ادغام، جایگزین یا حذف نمی‌کند.\n' >&2
  exit 1
}

metadata="$(curl --proto '=https' --proto-redir '=https' --tlsv1.2 -fsSL -H 'Accept: application/vnd.github+json' "https://api.github.com/repos/$repo/releases/latest")" || {
  printf 'خواندن آخرین انتشار ممکن نشد. دسترسی این سرور به مخزن را بررسی کنید.\n' >&2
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
  printf 'آخرین انتشار هنوز نصب‌کنندهٔ مستقل پنل نمایندگی را ندارد. نصب موجود سرور را بررسی کنید یا منتظر انتشار سازگار بمانید.\n' >&2
  exit 1
}
mv -- "$release_dir" "$install_dir"
bash "$install_dir/scripts/install-server.sh" "$@"
