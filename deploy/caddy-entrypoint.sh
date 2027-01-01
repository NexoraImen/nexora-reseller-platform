#!/bin/sh
set -eu

tls_mode="$(printf '%s' "${NEXORA_TLS_MODE:-auto}" | tr '[:upper:]' '[:lower:]')"
acme_ca="$(printf '%s' "${NEXORA_ACME_CA:-auto}" | tr '[:upper:]' '[:lower:]')"
acme_email="${NEXORA_ACME_EMAIL:-}"
template_path="/etc/caddy/Caddyfile.template"
runtime_path="/tmp/Caddyfile.runtime"

# Build optional global options block (only when email is provided for auto ACME)
global_block=""
if [ "$tls_mode" = "auto" ] && [ -n "$acme_email" ]; then
  global_block="$(printf '{\n\temail %s\n}\n\n' "$acme_email")"
fi

# Build site-level TLS directive based on operator mode
tls_block=""
case "$tls_mode" in
  custom)
    if [ ! -r /etc/caddy/certs/fullchain.pem ] || [ ! -r /etc/caddy/certs/privkey.pem ]; then
      echo "Error: NEXORA_TLS_MODE=custom requires /etc/caddy/certs/fullchain.pem and privkey.pem" >&2
      exit 1
    fi
    tls_block="	tls /etc/caddy/certs/fullchain.pem /etc/caddy/certs/privkey.pem"
    ;;
  internal)
    tls_block="	tls internal"
    ;;
  auto|"")
    case "$acme_ca" in
      letsencrypt)
        tls_block="$(printf '\ttls {\n\t\tissuer acme {\n\t\t\tdir https://acme-v02.api.letsencrypt.org/directory\n\t\t}\n\t}')"
        ;;
      zerossl)
        tls_block="$(printf '\ttls {\n\t\tissuer zerossl\n\t}')"
        ;;
      auto|"")
        tls_block=""
        ;;
      *)
        echo "Warning: unknown NEXORA_ACME_CA='$acme_ca', falling back to auto" >&2
        tls_block=""
        ;;
    esac
    ;;
  *)
    echo "Warning: unknown NEXORA_TLS_MODE='$tls_mode', falling back to auto" >&2
    tls_block=""
    ;;
esac

trust_cf="${NEXORA_TRUST_CF_HEADER:-0}"

{
  if [ -n "$global_block" ]; then
    printf '%s\n\n' "$global_block"
  fi
  while IFS= read -r line || [ -n "$line" ]; do
    if [ "$line" = "	# __NEXORA_TLS_BLOCK__" ] || [ "$line" = "# __NEXORA_TLS_BLOCK__" ]; then
      if [ -n "$tls_block" ]; then
        printf '%s\n' "$tls_block"
      fi
    elif [ "$trust_cf" = "1" ] && printf '%s' "$line" | grep -q 'header_up -CF-Connecting-IP'; then
      # Preserve Cloudflare CF-Connecting-IP only when explicitly enabled (validated against CF CIDRs in backend)
      continue
    else
      printf '%s\n' "$line"
    fi
  done < "$template_path"
} > "$runtime_path"

exec caddy run --config "$runtime_path" --adapter caddyfile
