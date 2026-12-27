#!/usr/bin/env python3
"""Sanitized HTTPS, DNS, TLS certificate, firewall, and Caddy ACME diagnostics & cert validator."""

from __future__ import annotations

import datetime
import ipaddress
import json
import re
import socket
import ssl
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

_ACME_IP_RE = re.compile(r"\b(\d{1,3}(?:\.\d{1,3}){3})\b")


def resolve_addresses(domain: str) -> tuple[set[str], set[str]]:
    ipv4: set[str] = set()
    ipv6: set[str] = set()
    for family, _, _, _, address in socket.getaddrinfo(domain, None, type=socket.SOCK_STREAM):
        if family == socket.AF_INET:
            ipv4.add(str(ipaddress.ip_address(address[0])))
        elif family == socket.AF_INET6:
            ipv6.add(str(ipaddress.ip_address(address[0])))
    return ipv4, ipv6


def resolve_public_doh_ipv4(domain: str) -> set[str]:
    """Query public DNS (Cloudflare / Google DoH) to detect stale local VPS DNS cache."""
    query = urlencode({"name": domain, "type": "A"})
    endpoints = (
        f"https://cloudflare-dns.com/dns-query?{query}",
        f"https://dns.google/resolve?{query}",
    )
    for url in endpoints:
        try:
            req = Request(url, headers={"Accept": "application/dns-json", "User-Agent": "nexora-diag/1"})
            with urlopen(req, timeout=3) as resp:
                data = json.loads(resp.read(8192).decode("utf-8", errors="ignore"))
            found: set[str] = set()
            for ans in data.get("Answer") or []:
                if isinstance(ans, dict) and ans.get("type") == 1 and ans.get("data"):
                    try:
                        found.add(str(ipaddress.ip_address(str(ans["data"]).strip())))
                    except ValueError:
                        continue
            return found
        except (OSError, ValueError, UnicodeError):
            continue
    return set()


def observed_public_address(urls: tuple[str, ...]) -> str | None:
    for url in urls:
        try:
            with urlopen(url, timeout=3) as response:
                value = response.read(128).decode("ascii").strip()
            return str(ipaddress.ip_address(value))
        except (OSError, UnicodeError, ValueError):
            continue
    return None


def inspect_tls_certificate(host: str, server_name: str, *, timeout: float = 4.0) -> dict[str, object]:
    """Connect to host:443 with SNI=server_name and return sanitized certificate metadata."""
    for verify in (True, False):
        ctx = ssl.create_default_context()
        if not verify:
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE
        try:
            with socket.create_connection((host, 443), timeout=timeout) as sock:
                with ctx.wrap_socket(sock, server_hostname=server_name) as tls_sock:
                    cert = tls_sock.getpeercert()
                    if not cert:
                        # CERT_NONE does not populate dict unless binary; treat as untrusted/self-signed
                        der = tls_sock.getpeercert(binary_form=True)
                        return {
                            "reachable": True,
                            "trusted": False,
                            "has_cert": bool(der),
                            "issuer": "Self-signed or untrusted certificate",
                            "not_after": "",
                            "days_remaining": None,
                        }
                    issuer_parts: list[str] = []
                    for rdn in cert.get("issuer", ()):
                        for key, val in rdn:
                            if key in {"organizationName", "commonName"} and val not in issuer_parts:
                                issuer_parts.append(str(val))
                    not_after_raw = str(cert.get("notAfter") or "")
                    days_left: int | None = None
                    if not_after_raw:
                        try:
                            ts = ssl.cert_time_to_seconds(not_after_raw)
                            exp = datetime.datetime.fromtimestamp(ts, tz=datetime.timezone.utc)
                            now = datetime.datetime.now(tz=datetime.timezone.utc)
                            days_left = int((exp - now).total_seconds() // 86400)
                        except (OSError, ValueError):
                            days_left = None
                    return {
                        "reachable": True,
                        "trusted": verify,
                        "has_cert": True,
                        "issuer": " / ".join(issuer_parts) or "Unknown CA",
                        "not_after": not_after_raw,
                        "days_remaining": days_left,
                    }
        except ssl.SSLCertVerificationError:
            if verify:
                continue
        except (OSError, ssl.SSLError):
            break
    return {
        "reachable": False,
        "trusted": False,
        "has_cert": False,
        "issuer": "",
        "not_after": "",
        "days_remaining": None,
    }


def validate_custom_cert_pair(cert_path: str, key_path: str) -> tuple[bool, str]:
    """Validate that cert_path and key_path are readable PEM files that cryptographically match."""
    cpath = Path(cert_path)
    kpath = Path(key_path)
    if not cpath.is_file():
        return False, f"Certificate file not found: {cert_path}"
    if not kpath.is_file():
        return False, f"Private key file not found: {key_path}"
    try:
        cert_text = cpath.read_text(encoding="utf-8", errors="ignore")
        key_text = kpath.read_text(encoding="utf-8", errors="ignore")
    except OSError as exc:
        return False, f"Could not read certificate/key file: {exc}"
    if "BEGIN CERTIFICATE" not in cert_text:
        return False, "Certificate file does not appear to be PEM format (missing BEGIN CERTIFICATE)."
    if "PRIVATE KEY" not in key_text:
        return False, "Private key file does not appear to be PEM format (missing PRIVATE KEY)."
    try:
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(certfile=str(cpath), keyfile=str(kpath))
    except ssl.SSLError as exc:
        return False, f"Certificate and private key do not match or are invalid: {exc}"
    except OSError as exc:
        return False, f"Failed to load certificate pair: {exc}"
    return True, "Certificate and private key are valid and match."


def parse_caddy_acme_error(raw_logs: str) -> dict[str, str]:
    """Extract the most recent ACME/TLS error from Caddy JSON or plain logs."""
    latest: dict[str, str] = {}
    for line in raw_logs.splitlines():
        text = line.strip()
        if not text:
            continue
        brace_idx = text.find("{")
        if brace_idx != -1:
            try:
                entry = json.loads(text[brace_idx:])
            except ValueError:
                entry = None
            if isinstance(entry, dict):
                problem = entry.get("problem")
                if isinstance(problem, dict) and problem.get("detail"):
                    latest = {
                        "type": str(problem.get("type") or ""),
                        "detail": str(problem.get("detail") or ""),
                        "challenge": str(entry.get("challenge_type") or ""),
                    }
                    continue
                err_text = str(entry.get("error") or "")
                if err_text and (
                    "acme" in err_text.lower()
                    or "obtain" in err_text.lower()
                    or "tls" in str(entry.get("logger") or "").lower()
                ):
                    latest = {
                        "type": "",
                        "detail": err_text,
                        "challenge": "",
                    }
                    continue
        if "acme:error:" in text or "Timeout during connect" in text:
            latest = {"type": "", "detail": text[:280], "challenge": ""}
    return latest


def detect_ufw_active() -> bool:
    try:
        proc = subprocess.run(
            ["ufw", "status"],
            check=False,
            text=True,
            capture_output=True,
            timeout=3,
        )
        return proc.returncode == 0 and "Status: active" in proc.stdout
    except (OSError, subprocess.SubprocessError):
        return False


def diagnose(
    domain: str,
    *,
    dns_v4: set[str],
    dns_v6: set[str],
    dns_error: str,
    server_v4: str | None,
    server_v6: str | None,
    caddy_error: dict[str, str],
    ufw_active: bool,
    public_dns_v4: set[str] | None = None,
    tls_mode: str = "auto",
) -> dict[str, object]:
    """Classify the primary HTTPS failure reason and produce actionable fix steps."""
    detail = caddy_error.get("detail", "")
    err_type = caddy_error.get("type", "").lower()
    detail_low = detail.lower()
    pub_v4 = public_dns_v4 or set()

    v4_mismatch = bool(dns_v4 and server_v4 and server_v4 not in dns_v4)
    v6_mismatch = bool(dns_v6 and server_v6 and server_v6 not in dns_v6)
    no_dns = bool(dns_error) or (not dns_v4 and not dns_v6)

    # Stale local VPS DNS cache: public 1.1.1.1 already points here, but local resolver still sees old IP
    if v4_mismatch and server_v4 and server_v4 in pub_v4:
        return {
            "code": "stale_local_dns",
            "title": "Public DNS already points here, but this VPS has a stale DNS cache",
            "summary": (
                f"Public DNS (1.1.1.1) resolves '{domain}' to {server_v4}, "
                f"while this server's local resolver still caches {', '.join(sorted(dns_v4))}."
            ),
            "steps": [
                "Flush local DNS cache (if systemd-resolved is active):  sudo resolvectl flush-caches",
                "Force Caddy to issue the certificate right now:         sudo nexora-reseller ssl renew --force",
            ],
            "dns_ok": True,
        }

    if "ratelimited" in err_type or "too many" in detail_low:
        return {
            "code": "rate_limited",
            "title": "Let's Encrypt certificate rate limit reached",
            "summary": f"Too many certificate attempts were made recently for '{domain}'.",
            "steps": [
                "Switch immediately to ZeroSSL (free trusted CA, separate rate limit):",
                "  sudo nexora-reseller ssl ca zerossl",
                "Or switch to a custom/Cloudflare Origin certificate:",
                "  sudo nexora-reseller ssl custom <fullchain.pem> <privkey.pem>",
                "Or switch to a new subdomain:  sudo nexora-reseller domain new-panel.yourdomain.com",
            ],
            "dns_ok": not no_dns and not v4_mismatch and not v6_mismatch,
        }

    if no_dns or "nxdomain" in detail_low or "acme:error:dns" in err_type:
        target_ip = server_v4 or "<THIS_SERVER_IPV4>"
        return {
            "code": "dns_missing",
            "title": f"DNS record for '{domain}' is missing or not propagated yet",
            "summary": f"Let's Encrypt cannot resolve '{domain}' to any public IP address.",
            "steps": [
                f"In your DNS panel, create an A record:  {domain}  ->  {target_ip}  (DNS Only / Proxy OFF)",
                "Wait 1-2 minutes for DNS propagation, then run:",
                "  sudo nexora-reseller ssl renew",
            ],
            "dns_ok": False,
        }

    if v4_mismatch or v6_mismatch:
        shown_dns = ", ".join(sorted(dns_v4)) if dns_v4 else ", ".join(sorted(dns_v6))
        target_ip = server_v4 or server_v6 or "<THIS_SERVER_IP>"
        acme_ip_match = _ACME_IP_RE.search(detail)
        acme_ip = acme_ip_match.group(1) if acme_ip_match else shown_dns
        if "unauthorized" in err_type or "403" in detail_low or "521" in detail_low or "522" in detail_low:
            summary = (
                f"'{domain}' currently resolves to {shown_dns} (likely a CDN/Cloudflare proxy or another server), "
                f"while this VPS public IP is {target_ip}."
            )
        else:
            summary = (
                f"'{domain}' points to {acme_ip}, NOT this server ({target_ip}). "
                "Let's Encrypt connected to the wrong IP and could not reach Caddy here."
            )
        steps = [
            f"Option A (Direct VPS — Recommended): In your DNS panel, change the A record for '{domain}' "
            f"from {shown_dns} to {target_ip} (Proxy/Cloud OFF), then run:  sudo nexora-reseller ssl renew",
        ]
        if v6_mismatch:
            steps.append(
                f"Also update or remove the AAAA (IPv6) record so it matches {server_v6 or 'this server'}."
            )
        steps.extend(
            [
                "Option B (Behind Cloudflare / ArvanCloud / Custom Cert): Install an Origin or custom certificate "
                "(no Let's Encrypt HTTP-01 needed):\n"
                "  sudo nexora-reseller ssl custom /path/to/fullchain.pem /path/to/privkey.pem",
                f"Option C (Tunnel / Relay Server {shown_dns}): Forward TCP ports 80 and 443 from {shown_dns} "
                f"to {target_ip}, then force issuance:\n"
                "  sudo nexora-reseller ssl renew --force",
            ]
        )
        return {
            "code": "dns_mismatch",
            "title": "DNS points to a different IP address than this VPS",
            "summary": summary,
            "steps": steps,
            "dns_ok": False,
        }

    if "timeout" in detail_low or "connection" in err_type or "refused" in detail_low:
        steps = [
            "Open TCP ports 80 and 443 (and UDP 443) in your VPS provider's Cloud Firewall / Security Group.",
        ]
        if ufw_active:
            steps.insert(
                0,
                "UFW firewall is active on this server. After confirming SSH access, run:\n"
                "  sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw allow 443/udp",
            )
        else:
            steps.append(
                "Check host firewall rules (iptables/nftables/ufw) to verify TCP 80 and 443 are open."
            )
        steps.append(
            "Then force immediate certificate issuance with:  sudo nexora-reseller ssl renew --force"
        )
        return {
            "code": "firewall_timeout",
            "title": "DNS matches this server, but ports 80/443 are blocked by a firewall",
            "summary": (
                f"'{domain}' correctly resolves to this VPS ({server_v4 or 'verified'}), "
                "but Let's Encrypt timed out connecting to port 80/443."
            ),
            "steps": steps,
            "dns_ok": True,
        }

    if tls_mode == "custom":
        return {
            "code": "custom_cert_issue",
            "title": "Custom TLS certificate mode is active, but HTTPS check failed",
            "summary": detail
            or f"https://{domain}/health/ready did not return HTTP 200 with the installed certificate.",
            "steps": [
                "Verify your custom certificate covers this domain and is not expired:  sudo nexora-reseller ssl status",
                "Re-install valid cert/key pair:  sudo nexora-reseller ssl custom <fullchain.pem> <privkey.pem>",
                "Or switch back to automatic Let's Encrypt/ZeroSSL:  sudo nexora-reseller ssl auto",
            ],
            "dns_ok": True,
        }

    steps = [
        "Force Caddy to re-request the certificate right now:  sudo nexora-reseller ssl renew --force",
        "If Let's Encrypt fails from this VPS, switch CA to ZeroSSL:  sudo nexora-reseller ssl ca zerossl",
        "Inspect filtered TLS/ACME logs:  sudo nexora-reseller ssl logs",
    ]
    return {
        "code": "pending_or_unknown",
        "title": "HTTPS certificate is still pending or Caddy encountered an ACME error",
        "summary": detail or f"https://{domain}/health/ready did not respond with HTTP 200 yet.",
        "steps": steps,
        "dns_ok": True,
    }


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)

    if len(args) >= 1 and args[0] == "--validate-cert":
        if len(args) != 3:
            print("Usage: diagnose-https.py --validate-cert <fullchain.pem> <privkey.pem>", file=sys.stderr)
            return 2
        ok, message = validate_custom_cert_pair(args[1], args[2])
        if ok:
            print(f"  OK: {message}")
            return 0
        print(f"Error: {message}", file=sys.stderr)
        return 1

    read_stdin = False
    no_network = False
    tls_mode = "auto"
    acme_ca = "auto"
    positional: list[str] = []
    idx = 0
    while idx < len(args):
        arg = args[idx]
        if arg == "--caddy-logs-stdin":
            read_stdin = True
        elif arg == "--no-network":
            no_network = True
        elif arg == "--tls-mode" and idx + 1 < len(args):
            tls_mode = args[idx + 1].strip().lower() or "auto"
            idx += 1
        elif arg == "--acme-ca" and idx + 1 < len(args):
            acme_ca = args[idx + 1].strip().lower() or "auto"
            idx += 1
        elif arg.startswith("-"):
            print(f"Unknown option: {arg}", file=sys.stderr)
            return 2
        else:
            positional.append(arg)
        idx += 1

    if len(positional) != 1:
        print(
            "Usage: diagnose-https.py <domain> [--caddy-logs-stdin] [--no-network] [--tls-mode MODE] [--acme-ca CA]",
            file=sys.stderr,
        )
        return 2

    domain = positional[0].strip().lower()
    raw_logs = sys.stdin.read() if read_stdin else ""
    caddy_error = parse_caddy_acme_error(raw_logs)

    dns_v4: set[str] = set()
    dns_v6: set[str] = set()
    public_dns_v4: set[str] = set()
    dns_error = ""
    server_v4: str | None = None
    server_v6: str | None = None
    local_cert: dict[str, object] = {}
    remote_cert: dict[str, object] = {}

    if not no_network:
        try:
            dns_v4, dns_v6 = resolve_addresses(domain)
        except OSError as exc:
            dns_error = str(exc)
        public_dns_v4 = resolve_public_doh_ipv4(domain)
        server_v4 = observed_public_address(("https://api.ipify.org", "https://ifconfig.me/ip"))
        server_v6 = observed_public_address(("https://api6.ipify.org",))
        local_cert = inspect_tls_certificate("127.0.0.1", domain, timeout=2.5)
        if dns_v4 or dns_v6:
            remote_cert = inspect_tls_certificate(domain, domain, timeout=3.5)

    report = diagnose(
        domain,
        dns_v4=dns_v4,
        dns_v6=dns_v6,
        dns_error=dns_error,
        server_v4=server_v4,
        server_v6=server_v6,
        caddy_error=caddy_error,
        ufw_active=detect_ufw_active(),
        public_dns_v4=public_dns_v4,
        tls_mode=tls_mode,
    )

    print("")
    print("  HTTPS Diagnosis")
    print("  --------------------------------------------------")
    print(f"  Domain       : {domain}")
    print(f"  TLS Mode     : {tls_mode} (ACME CA: {acme_ca})")
    print(f"  Domain IPv4  : {', '.join(sorted(dns_v4)) or 'none'}")
    if public_dns_v4 and public_dns_v4 != dns_v4:
        print(f"  Public DNS   : {', '.join(sorted(public_dns_v4))} (via 1.1.1.1)")
    print(f"  Server IPv4  : {server_v4 or 'unavailable'}")
    if dns_v6 or server_v6:
        print(f"  Domain IPv6  : {', '.join(sorted(dns_v6)) or 'none'}")
        print(f"  Server IPv6  : {server_v6 or 'unavailable'}")
    if local_cert.get("has_cert"):
        days_str = (
            f", {local_cert['days_remaining']}d left" if local_cert.get("days_remaining") is not None else ""
        )
        trust_str = "trusted" if local_cert.get("trusted") else "untrusted/self-signed"
        print(f"  Local Caddy  : {local_cert['issuer']} ({trust_str}{days_str})")
    if remote_cert.get("has_cert"):
        days_str = (
            f", {remote_cert['days_remaining']}d left"
            if remote_cert.get("days_remaining") is not None
            else ""
        )
        trust_str = "trusted" if remote_cert.get("trusted") else "untrusted/self-signed"
        print(f"  Public HTTPS : {remote_cert['issuer']} ({trust_str}{days_str})")
    print(f"  Cause        : {report['title']}")
    print(f"  Detail       : {report['summary']}")
    print("  How to fix   :")
    for idx_s, step_text in enumerate(report["steps"], start=1):  # type: ignore[arg-type]
        for line_i, line in enumerate(str(step_text).splitlines()):
            prefix = f"    {idx_s}) " if line_i == 0 else "       "
            print(f"{prefix}{line}")
    print("  --------------------------------------------------")
    return 0 if report["dns_ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
