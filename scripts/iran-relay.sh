#!/usr/bin/env bash
# Nexora Reseller Platform — One-Line Iran Relay Agent (HAProxy TCP 80/443)
#
# Forwards HTTPS (443) and HTTP (80) from an Iran VPS directly to the foreign
# Nexora origin VPS without changing any existing subscription links or SSL certs.
#
# Usage:
#   curl --proto '=https' --tlsv1.2 -fsSL \
#     https://raw.githubusercontent.com/NexoraImen/nexora-reseller-platform/main/scripts/iran-relay.sh \
#     | sudo bash -s -- --origin <FOREIGN_IP> --domain <PANEL_DOMAIN>
#
# Options:
#   --origin <IPv4>     Foreign Nexora origin VPS IPv4 address
#   --domain <host>     Public panel / subscription domain (e.g. panel.example.com)
#   --stop-conflicts    Automatically stop/disable default web servers (caddy/nginx/apache2) on 80/443
#   --status            Show current Iran Relay HAProxy status and live health check
#   --uninstall         Disable and remove the Nexora HAProxy relay configuration
#   -h, --help          Show this help message

set -Eeuo pipefail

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
else
  C_RESET='' C_BLUE='' C_LBLUE='' C_CYAN='' C_GREEN='' C_RED=''
  C_YELLOW='' C_GRAY='' C_WHITE='' C_BOLD=''
fi

ok()   { printf '  %s✓%s %s\n' "$C_GREEN" "$C_RESET" "$1"; }
warn() { printf '  %s!%s %s\n' "$C_YELLOW" "$C_RESET" "$1" >&2; }
info() { printf '  %si%s %s\n' "$C_LBLUE" "$C_RESET" "$1"; }
die()  { printf '\n  %s✗ Error:%s %s\n\n' "$C_RED$C_BOLD" "$C_RESET" "$1" >&2; exit 1; }

usage() {
  cat <<'EOF'
Nexora Reseller Platform — Iran Relay Agent (HAProxy TCP 80/443)

  sudo bash iran-relay.sh --origin <FOREIGN_IPV4> --domain <PANEL_DOMAIN> [--stop-conflicts]
  sudo bash iran-relay.sh --status
  sudo bash iran-relay.sh --uninstall
EOF
}

is_valid_ipv4() {
  local ip="$1" o1 o2 o3 o4
  [[ "$ip" =~ ^([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})$ ]] || return 1
  o1="${BASH_REMATCH[1]}" o2="${BASH_REMATCH[2]}" o3="${BASH_REMATCH[3]}" o4="${BASH_REMATCH[4]}"
  (( o1 <= 255 && o2 <= 255 && o3 <= 255 && o4 <= 255 )) || return 1
  # Reject loopback / unspecified / RFC1918
  (( o1 != 0 && o1 != 10 && o1 != 127 )) || return 1
  (( !(o1 == 172 && o2 >= 16 && o2 <= 31) )) || return 1
  (( !(o1 == 192 && o2 == 168) )) || return 1
  return 0
}

is_valid_domain() {
  local d="$1"
  (( ${#d} <= 253 )) && [[ "$d" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ ]]
}

detect_public_ipv4() {
  local candidate=""
  for url in "https://api.ipify.org" "https://ifconfig.me/ip" "https://icanhazip.com"; do
    candidate="$(curl -4 -fsS --max-time 4 "$url" 2>/dev/null | tr -d '[:space:]' || true)"
    if is_valid_ipv4 "$candidate"; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done
  candidate="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i=1; i<=NF; i++) if ($i=="src") {print $(i+1); exit}}' || true)"
  if [[ -n "$candidate" ]]; then
    printf '%s\n' "$candidate"
  fi
}

action="install"
origin_ip=""
domain=""
stop_conflicts=false

while (($#)); do
  case "$1" in
    --origin)
      (($# >= 2)) || die "--origin requires a public IPv4 address."
      origin_ip="$(printf '%s' "$2" | tr -d '[:space:]')"
      shift 2
      ;;
    --origin=*)
      origin_ip="$(printf '%s' "${1#*=}" | tr -d '[:space:]')"
      shift
      ;;
    --domain)
      (($# >= 2)) || die "--domain requires a public domain name."
      domain="$(printf '%s' "$2" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]')"
      shift 2
      ;;
    --domain=*)
      domain="$(printf '%s' "${1#*=}" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]')"
      shift
      ;;
    --stop-conflicts)
      stop_conflicts=true
      shift
      ;;
    --status)
      action="status"
      shift
      ;;
    --uninstall)
      action="uninstall"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      usage >&2
      die "Unknown option: $1"
      ;;
  esac
done

[[ "$EUID" -eq 0 ]] || die "Must run as root. Re-run with sudo."

CFG_PATH="/etc/haproxy/haproxy.cfg"
BAK_PATH="/etc/haproxy/haproxy.cfg.pre-nexora.bak"
MARKER="# Managed by Nexora Iran Relay Agent"

if [[ "$action" == "status" ]]; then
  printf '\n  %sNexora Iran Relay Status%s\n' "$C_BOLD$C_CYAN" "$C_RESET"
  printf '  ──────────────────────────────────────────────────\n'
  if [[ -f "$CFG_PATH" ]] && grep -qF "$MARKER" "$CFG_PATH"; then
    cur_origin="$(awk '/server foreign /{split($3,a,":"); print a[1]; exit}' "$CFG_PATH" || true)"
    cur_domain="$(awk '/^# Domain: /{print $3; exit}' "$CFG_PATH" || true)"
    printf '  Config : %s (managed)\n' "$CFG_PATH"
    printf '  Domain : %s\n' "${cur_domain:-unknown}"
    printf '  Origin : %s\n' "${cur_origin:-unknown}"
    if systemctl is-active --quiet haproxy; then
      ok "HAProxy service is active (forwarding TCP 80 & 443)."
    else
      warn "HAProxy service is NOT running. Inspect: sudo journalctl -u haproxy -n 30"
      exit 1
    fi
    if [[ -n "$cur_domain" ]] && command -v curl >/dev/null; then
      if curl -skf --max-time 6 --resolve "$cur_domain:443:127.0.0.1" "https://$cur_domain/health/ready" >/dev/null 2>&1; then
        ok "End-to-end tunnel health check passed: https://$cur_domain/health/ready"
      else
        warn "Tunnel health check failed through 127.0.0.1:443."
        exit 1
      fi
    fi
  else
    warn "Nexora Iran Relay is not currently configured in $CFG_PATH."
    exit 1
  fi
  exit 0
fi

if [[ "$action" == "uninstall" ]]; then
  if [[ -f "$CFG_PATH" ]] && grep -qF "$MARKER" "$CFG_PATH"; then
    systemctl disable --now haproxy >/dev/null 2>&1 || true
    if [[ -f "$BAK_PATH" ]]; then
      mv -f "$BAK_PATH" "$CFG_PATH"
      ok "Restored previous HAProxy config from $BAK_PATH and stopped HAProxy."
    else
      rm -f "$CFG_PATH"
      ok "Removed Nexora Iran Relay config and stopped HAProxy."
    fi
  else
    warn "No Nexora-managed HAProxy relay configuration found at $CFG_PATH."
  fi
  exit 0
fi

printf '\n'
printf '  %s╔══════════════════════════════════════════════════════════╗%s\n' "$C_BLUE" "$C_RESET"
printf '  %s║%s   %sN E X O R A%s   │   %sIran Relay Agent (HAProxy 80/443)%s    %s║%s\n' \
  "$C_BLUE" "$C_RESET" "$C_BOLD$C_LBLUE" "$C_RESET" "$C_BOLD$C_WHITE" "$C_RESET" "$C_BLUE" "$C_RESET"
printf '  %s╚══════════════════════════════════════════════════════════╝%s\n\n' "$C_BLUE" "$C_RESET"

if [[ -z "$origin_ip" ]]; then
  [[ -r /dev/tty ]] || die "Pass --origin <FOREIGN_IPV4> in non-interactive mode."
  read -r -p "  Foreign Nexora VPS IPv4 (e.g. 65.109.177.83): " origin_ip </dev/tty
  origin_ip="$(printf '%s' "$origin_ip" | tr -d '[:space:]')"
fi
is_valid_ipv4 "$origin_ip" || die "Invalid public IPv4 address for --origin: '$origin_ip'"

if [[ -z "$domain" ]]; then
  [[ -r /dev/tty ]] || die "Pass --domain <PANEL_DOMAIN> in non-interactive mode."
  read -r -p "  Panel / subscription domain (e.g. panel.example.com): " domain </dev/tty
  domain="$(printf '%s' "$domain" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]')"
fi
is_valid_domain "$domain" || die "Invalid domain name for --domain: '$domain'"

info "Origin VPS : $origin_ip (TCP 80 & 443)"
info "Domain     : $domain"

command -v curl >/dev/null || {
  command -v apt-get >/dev/null || die "curl is required."
  apt-get update -qq && apt-get install -y -qq curl
}

printf '\n  [1/5] Testing Iran -> Foreign origin connectivity on port 443...\n'
if curl -skf --max-time 7 --resolve "$domain:443:$origin_ip" "https://$domain/health/ready" >/dev/null 2>&1; then
  ok "Connected to origin $origin_ip:443 (https://$domain/health/ready returned 200 OK)."
else
  # Fallback check in case origin still serves HTTPS on another path or Caddy responds
  http_code="$(curl -sk -o /dev/null -w '%{http_code}' --max-time 7 --resolve "$domain:443:$origin_ip" "https://$domain/health/ready" || true)"
  if [[ "$http_code" =~ ^(200|301|302|405)$ ]]; then
    ok "Origin $origin_ip:443 responded (HTTP $http_code)."
  else
    die "Cannot reach foreign origin $origin_ip:443 from this Iran VPS (HTTP ${http_code:-timeout}). Check foreign VPS firewall or choose another Iran VPS."
  fi
fi

printf '\n  [2/5] Checking local ports 80 and 443...\n'
if command -v ss >/dev/null; then
  conflict_procs="$(ss -tlnp 2>/dev/null | awk '$4 ~ /:(80|443)$/ {print $0}' | grep -v '"haproxy"' || true)"
  if [[ -n "$conflict_procs" ]]; then
    warn "Another service is currently using port 80 or 443:"
    printf '%s\n' "$conflict_procs" | sed 's/^/    /' >&2
    known_conflicts=()
    for svc in caddy nginx apache2 httpd; do
      if grep -q "\"$svc\"" <<<"$conflict_procs"; then
        known_conflicts+=("$svc")
      fi
    done
    if ((${#known_conflicts[@]} > 0)); then
      allow_stop=false
      if [[ "$stop_conflicts" == true ]]; then
        allow_stop=true
      elif [[ -r /dev/tty ]] && (: </dev/tty) 2>/dev/null; then
        read -r -p "  Stop and disable conflicting service(s) (${known_conflicts[*]}) now? [y/N] " ans </dev/tty
        [[ "$ans" =~ ^[Yy]$ ]] && allow_stop=true
      fi
      if [[ "$allow_stop" == true ]]; then
        for svc in "${known_conflicts[@]}"; do
          systemctl disable --now "$svc" >/dev/null 2>&1 || true
          ok "Stopped and disabled $svc."
        done
      else
        die "Free ports 80 and 443 first (or re-run with --stop-conflicts)."
      fi
    else
      die "Ports 80/443 are occupied by an unrecognized process. Free them and re-run."
    fi
  else
    ok "Ports 80 and 443 are available."
  fi
fi

printf '\n  [3/5] Installing HAProxy...\n'
if ! command -v haproxy >/dev/null; then
  command -v apt-get >/dev/null || die "apt-get is required to install haproxy automatically."
  DEBIAN_FRONTEND=noninteractive apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq haproxy
  ok "HAProxy installed."
else
  ok "HAProxy is already installed."
fi

printf '\n  [4/5] Writing HAProxy TCP relay configuration...\n'
if [[ -f "$CFG_PATH" && ! -f "$BAK_PATH" ]] && ! grep -qF "$MARKER" "$CFG_PATH"; then
  cp -a "$CFG_PATH" "$BAK_PATH"
  info "Saved original HAProxy config backup to $BAK_PATH"
fi

cat >"$CFG_PATH" <<EOF
$MARKER
# Domain: $domain
# Origin: $origin_ip
global
    daemon
    maxconn 4096

defaults
    mode tcp
    option tcpka
    timeout connect 10s
    timeout client  60s
    timeout server  60s

frontend http_in
    bind *:80
    default_backend http_out

backend http_out
    server foreign $origin_ip:80

frontend https_in
    bind *:443
    default_backend https_out

backend https_out
    server foreign $origin_ip:443
EOF

haproxy -c -f "$CFG_PATH" >/dev/null || die "Generated HAProxy config failed syntax validation."
systemctl enable --now haproxy >/dev/null 2>&1 || true
systemctl restart haproxy || die "Failed to start haproxy. Inspect: sudo journalctl -u haproxy -n 30"
ok "HAProxy validated, enabled on boot, and running."

if command -v ufw >/dev/null && ufw status 2>/dev/null | grep -q "Status: active"; then
  ufw allow 80/tcp >/dev/null 2>&1 || true
  ufw allow 443/tcp >/dev/null 2>&1 || true
  ok "Opened UFW ports 80/tcp and 443/tcp."
fi

printf '\n  [5/5] Verifying end-to-end HTTPS health through Iran Relay...\n'
if curl -skf --max-time 7 --resolve "$domain:443:127.0.0.1" "https://$domain/health/ready" >/dev/null 2>&1; then
  ok "Relay verified! https://$domain/health/ready responded 200 OK via local HAProxy."
else
  die "HAProxy started, but local health check failed. Inspect: sudo journalctl -u haproxy -n 30"
fi

iran_ip="$(detect_public_ipv4 || true)"

printf '\n'
printf '  %s╔══════════════════════════════════════════════════════════╗%s\n' "$C_GREEN" "$C_RESET"
printf '  %s║%s        %s✓ Iran Relay Agent is LIVE & Verified!%s            %s║%s\n' \
  "$C_GREEN" "$C_RESET" "$C_BOLD$C_GREEN" "$C_RESET" "$C_GREEN" "$C_RESET"
printf '  %s╚══════════════════════════════════════════════════════════╝%s\n\n' "$C_GREEN" "$C_RESET"
printf '  Next Steps (2 quick checks):\n'
printf '  1) DNS: Point the A record for %s%s%s to %s%s%s\n' \
  "$C_BOLD" "$domain" "$C_RESET" "$C_BOLD$C_CYAN" "${iran_ip:-<THIS_IRAN_VPS_IP>}" "$C_RESET"
printf '     Set proxy cloud to %sDNS Only (Gray Cloud)%s and delete any AAAA record.\n' "$C_BOLD" "$C_RESET"
printf '  2) Telegram Bots (on your Foreign VPS %s):\n' "$origin_ip"
printf '     Run: %ssudo nexora-reseller relay enable%s\n' "$C_BOLD" "$C_RESET"
printf '     (Pins Telegram setWebhook ip_address=%s so bots never break behind Iran DNS.)\n\n' "$origin_ip"
printf '  Useful commands on this Iran VPS:\n'
printf '    Status   : sudo bash <(curl -fsSL https://raw.githubusercontent.com/NexoraImen/nexora-reseller-platform/main/scripts/iran-relay.sh) --status\n'
printf '    Uninstall: sudo bash <(curl -fsSL https://raw.githubusercontent.com/NexoraImen/nexora-reseller-platform/main/scripts/iran-relay.sh) --uninstall\n\n'
