#!/usr/bin/env bash
set -Eeuo pipefail

repo="NexoraImen/nexora-reseller-platform"
install_dir="/opt/nexora-reseller-platform"
legacy_install_dir="/opt/nexora-panel"
script_file="${BASH_SOURCE[0]-}"

use_color() {
  local fd="$1"
  [[ -t "$fd" && -z "${NO_COLOR:-}" && "${TERM:-dumb}" != dumb ]]
}

ok()   { if use_color 1; then printf '  \033[38;5;41m✓\033[0m %s\n' "$1"; else printf '  [OK] %s\n' "$1"; fi; }
warn() { if use_color 2; then printf '  \033[38;5;220m!\033[0m %s\n' "$1" >&2; else printf '  [WARN] %s\n' "$1" >&2; fi; }
info() { if use_color 1; then printf '  \033[38;5;39mi\033[0m %s\n' "$1"; else printf '  [INFO] %s\n' "$1"; fi; }
err()  { if use_color 2; then printf '  \033[38;5;196m✗\033[0m %s\n' "$1" >&2; else printf '  [ERROR] %s\n' "$1" >&2; fi; }

usage() {
  printf 'Usage: install.sh [--domain panel.yourdomain.tld] [--project-name nexora-reseller] [--api-base-url https://...] [--allow-coexist] [--resume]\n'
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
resume_mode=false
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
    --resume)
      resume_mode=true
      forwarded_args+=("--resume")
      shift
      ;;
    *)
      usage >&2
      err "Unsupported bootstrap option: $1"
      exit 2
      ;;
  esac
done
set -- "${forwarded_args[@]}"

[[ "$EUID" -eq 0 ]] || { err "Must run as root. Try: sudo bash install.sh"; exit 1; }
command -v curl >/dev/null || { err "curl is required to download the release package."; exit 1; }
if ! command -v python3 >/dev/null || ! command -v tar >/dev/null; then
  command -v apt-get >/dev/null || { err "python3 and tar are required on this system."; exit 1; }
  apt-get update
  apt-get install -y python3 tar
fi

if [[ -e "$install_dir" && -f "$install_dir/.env" ]]; then
  warn "An existing installation (.env) was found at $install_dir"
  if [[ "$resume_mode" != true ]]; then
    if [[ -r /dev/tty ]] && (: </dev/tty) 2>/dev/null; then
      printf '\n' >/dev/tty
      printf '    1) Update code & resume installation (keeps existing .env & database)\n' >/dev/tty
      printf '    2) Open management menu (nexora-reseller)\n' >/dev/tty
      printf '    3) Cancel\n\n' >/dev/tty
      read -r -p "  Choice [1-3]: " existing_choice </dev/tty
      case "${existing_choice:-1}" in
        1)
          resume_mode=true
          set -- "--resume" "$@"
          ;;
        2)
          exec bash "$install_dir/scripts/nexora" menu
          ;;
        *)
          info "Cancelled; existing installation at $install_dir was left untouched."
          exit 0
          ;;
      esac
    else
      info "To update files and resume without touching .env, pass --resume"
      exit 1
    fi
  fi
fi

if [[ -e "$legacy_install_dir" && "$resume_mode" != true ]]; then
  warn "Existing directory detected at $legacy_install_dir (left untouched)."
  info "Nexora Reseller Platform installs separately into $install_dir"
  if [[ -f "$legacy_install_dir/.env" && "$allow_coexist" != true ]]; then
    if [[ -r /dev/tty ]] && (: </dev/tty) 2>/dev/null; then
      read -r -p "  Continue installing separately in $install_dir? [y/N] " legacy_confirm </dev/tty
      [[ "$legacy_confirm" =~ ^[Yy]$ ]] || {
        err "Installation cancelled; $legacy_install_dir was not modified."
        exit 1
      }
    else
      err "Pass --allow-coexist to install alongside $legacy_install_dir without touching it."
      exit 1
    fi
  fi
fi

info "Checking latest release from github.com/$repo ..."
metadata="$(curl --proto '=https' --proto-redir '=https' --tlsv1.2 -fsSL -H 'Accept: application/vnd.github+json' "https://api.github.com/repos/$repo/releases/latest")" || {
  err "Could not fetch the latest release metadata. Check outbound HTTPS access to GitHub."
  exit 1
}
tag="$(python3 -c 'import json,sys; print(json.load(sys.stdin).get("tag_name", ""))' <<<"$metadata")"
[[ -n "$tag" ]] || { err "No published GitHub release was found."; exit 1; }
[[ "$tag" =~ ^[[:alnum:]._-]+$ ]] || { err "Invalid release tag format: $tag"; exit 1; }
archive_name="nexora-reseller-platform-$tag.tar.gz"
mapfile -t release_urls < <(python3 -c '
import json,sys
assets = {item.get("name"): item.get("browser_download_url", "") for item in json.load(sys.stdin).get("assets", [])}
for name in (sys.argv[1], sys.argv[1] + ".sha256"):
    print(assets.get(name, ""))
' "$archive_name" <<<"$metadata")
unset metadata
[[ ${#release_urls[@]} -eq 2 && -n "${release_urls[0]}" && -n "${release_urls[1]}" ]] || {
  err "Expected release archive or SHA-256 asset is missing from $tag."
  exit 1
}
for asset_url in "${release_urls[@]}"; do
  [[ "$asset_url" == "https://github.com/$repo/releases/download/$tag/"* ]] || {
    err "Unexpected release asset download URL in $tag."
    exit 1
  }
done
command -v sha256sum >/dev/null || { err "sha256sum is required to verify the downloaded package."; exit 1; }

install -d -m 0755 /opt
tmp_dir="$(mktemp -d -p /opt nexora-installer.XXXXXX)"
release_dir="$tmp_dir/source"
mkdir -m 0755 "$release_dir"
cleanup() { rm -rf -- "$tmp_dir"; }
trap cleanup EXIT

info "Downloading release $tag ..."
curl --proto '=https' --proto-redir '=https' --tlsv1.2 -fsSL "${release_urls[0]}" -o "$tmp_dir/$archive_name"
curl --proto '=https' --proto-redir '=https' --tlsv1.2 -fsSL "${release_urls[1]}" -o "$tmp_dir/$archive_name.sha256"
checksum_hash="$(awk 'NR == 1 {print $1}' "$tmp_dir/$archive_name.sha256")"
checksum_name="$(awk 'NR == 1 {print $2}' "$tmp_dir/$archive_name.sha256")"
[[ "$checksum_hash" =~ ^[[:xdigit:]]{64}$ && "$checksum_name" == "$archive_name" && "$(wc -l < "$tmp_dir/$archive_name.sha256")" -eq 1 ]] || {
  err "Malformed SHA-256 checksum file for $archive_name."
  exit 1
}
(cd "$tmp_dir" && sha256sum --check --status "$archive_name.sha256") || {
  err "SHA-256 verification failed; aborting installation."
  exit 1
}
ok "Release $tag verified (SHA-256 OK)"

tar --no-same-owner --no-same-permissions -xzf "$tmp_dir/$archive_name" -C "$release_dir" --strip-components=1
[[ -f "$release_dir/compose.yaml" && -f "$release_dir/scripts/install-server.sh" ]] || {
  err "Downloaded release archive is incomplete."
  exit 1
}
[[ -f "$release_dir/scripts/installer-identity" && "$(<"$release_dir/scripts/installer-identity")" == "nexora-reseller-platform-v2" ]] || {
  err "Release $tag does not include the standalone installer."
  info "Install via git clone instead:"
  printf '    git clone https://github.com/%s.git %s && cd %s && sudo bash install.sh\n' "$repo" "$install_dir" "$install_dir" >&2
  exit 1
}

if [[ "$resume_mode" == true && -d "$install_dir" && -f "$install_dir/.env" ]]; then
  info "Updating application files in $install_dir (keeping existing .env untouched)..."
  rm -f -- "$release_dir/.env"
  cp -a "$release_dir/." "$install_dir/"
  ok "Updated files to $tag while preserving .env"
else
  if [[ -d "$install_dir" && ! -f "$install_dir/.env" ]]; then
    warn "Refreshing incomplete directory $install_dir (no .env found)..."
    rm -rf -- "$install_dir"
  fi
  mv -- "$release_dir" "$install_dir"
fi

cleanup
trap - EXIT
exec bash "$install_dir/scripts/install-server.sh" "$@"
