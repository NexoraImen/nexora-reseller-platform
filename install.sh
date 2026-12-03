#!/usr/bin/env bash
set -Eeuo pipefail

repo="NexoraImen/nexora-reseller-platform"
install_dir="/opt/nexora-panel"
script_file="${BASH_SOURCE[0]-}"

usage() {
  printf 'Usage: install.sh [--domain your.public-domain.tld]\n'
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
if [[ $# -gt 0 && ( $# -ne 2 || "$1" != "--domain" || -z "$2" ) ]]; then
  usage >&2
  printf 'Only the --domain option is supported by the release bootstrap.\n' >&2
  exit 2
fi
[[ "$EUID" -eq 0 ]] || { printf 'Run this bootstrap with sudo.\n' >&2; exit 1; }
command -v curl >/dev/null || { printf 'curl is required to download the release.\n' >&2; exit 1; }
if ! command -v python3 >/dev/null || ! command -v tar >/dev/null; then
  command -v apt-get >/dev/null || { printf 'Python 3 and tar are required to download a release on this operating system.\n' >&2; exit 1; }
  apt-get update
  apt-get install -y python3 tar
fi
[[ ! -e "$install_dir" ]] || { printf 'An installation directory already exists at %s. Use that checkout to manage or repair it.\n' "$install_dir" >&2; exit 1; }

metadata="$(curl --proto '=https' --proto-redir '=https' --tlsv1.2 -fsSL -H 'Accept: application/vnd.github+json' "https://api.github.com/repos/$repo/releases/latest")" || {
  printf 'Could not read the latest release. Confirm that the repository is public or that this server has access.\n' >&2
  exit 1
}
tag="$(python3 -c 'import json,sys; print(json.load(sys.stdin).get("tag_name", ""))' <<<"$metadata")"
[[ -n "$tag" ]] || { printf 'No published release was found.\n' >&2; exit 1; }
[[ "$tag" =~ ^[[:alnum:]._-]+$ ]] || { printf 'The latest release has an invalid tag.\n' >&2; exit 1; }
archive_name="nexora-reseller-platform-$tag.tar.gz"
mapfile -t release_urls < <(python3 -c '
import json,sys
assets = {item.get("name"): item.get("browser_download_url", "") for item in json.load(sys.stdin).get("assets", [])}
for name in (sys.argv[1], sys.argv[1] + ".sha256"):
    print(assets.get(name, ""))
' "$archive_name" <<<"$metadata")
unset metadata
[[ ${#release_urls[@]} -eq 2 && -n "${release_urls[0]}" && -n "${release_urls[1]}" ]] || {
  printf 'The latest release does not contain the expected archive and SHA-256 checksum.\n' >&2
  exit 1
}
for asset_url in "${release_urls[@]}"; do
  [[ "$asset_url" == "https://github.com/$repo/releases/download/$tag/"* ]] || {
    printf 'The latest release contains an unexpected download location.\n' >&2
    exit 1
  }
done
command -v sha256sum >/dev/null || { printf 'sha256sum is required to verify the release archive.\n' >&2; exit 1; }

install -d -m 0755 /opt
tmp_dir="$(mktemp -d -p /opt nexora-installer.XXXXXX)"
release_dir="$tmp_dir/source"
mkdir -m 0755 "$release_dir"
cleanup() { rm -rf -- "$tmp_dir"; }
trap cleanup EXIT
printf 'Downloading release %s...\n' "$tag"
curl --proto '=https' --proto-redir '=https' --tlsv1.2 -fsSL "${release_urls[0]}" -o "$tmp_dir/$archive_name"
curl --proto '=https' --proto-redir '=https' --tlsv1.2 -fsSL "${release_urls[1]}" -o "$tmp_dir/$archive_name.sha256"
checksum_hash="$(awk 'NR == 1 {print $1}' "$tmp_dir/$archive_name.sha256")"
checksum_name="$(awk 'NR == 1 {print $2}' "$tmp_dir/$archive_name.sha256")"
[[ "$checksum_hash" =~ ^[[:xdigit:]]{64}$ && "$checksum_name" == "$archive_name" && "$(wc -l < "$tmp_dir/$archive_name.sha256")" -eq 1 ]] || {
  printf 'The release checksum file is malformed or names a different archive.\n' >&2
  exit 1
}
(cd "$tmp_dir" && sha256sum --check --status "$archive_name.sha256") || {
  printf 'The release archive checksum does not match. Installation stopped.\n' >&2
  exit 1
}
tar -xzf "$tmp_dir/$archive_name" -C "$release_dir" --strip-components=1
[[ -f "$release_dir/compose.yaml" && -f "$release_dir/scripts/install-server.sh" ]] || {
  printf 'The selected release archive is incomplete.\n' >&2
  exit 1
}
mv -- "$release_dir" "$install_dir"
bash "$install_dir/scripts/install-server.sh" "$@"
