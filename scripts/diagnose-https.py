#!/usr/bin/env python3
"""Sanitized HTTPS, DNS, firewall, and Caddy ACME root-cause diagnostics."""

from __future__ import annotations

import ipaddress
import json
import re
import socket
import subprocess
import sys
from urllib.request import urlopen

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


def observed_public_address(urls: tuple[str, ...]) -> str | None:
    for url in urls:
        try:
            with urlopen(url, timeout=3) as response:
                value = response.read(128).decode("ascii").strip()
            return str(ipaddress.ip_address(value))
        except (OSError, UnicodeError, ValueError):
            continue
    return None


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
) -> dict[str, object]:
    """Classify the primary HTTPS failure reason and produce actionable fix steps."""
    detail = caddy_error.get("detail", "")
    err_type = caddy_error.get("type", "").lower()
    detail_low = detail.lower()

    v4_mismatch = bool(dns_v4 and server_v4 and server_v4 not in dns_v4)
    v6_mismatch = bool(dns_v6 and server_v6 and server_v6 not in dns_v6)
    no_dns = bool(dns_error) or (not dns_v4 and not dns_v6)

    if "ratelimited" in err_type or "too many" in detail_low:
        return {
            "code": "rate_limited",
            "title": "Let's Encrypt certificate rate limit reached",
            "summary": f"Too many certificate attempts were made recently for '{domain}'.",
            "steps": [
                "Wait ~1 hour before retrying, or switch to a fresh subdomain immediately:",
                "  sudo nexora-reseller domain new-panel.yourdomain.com",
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
                "  sudo nexora-reseller ssl",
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
            f"from {shown_dns} to {target_ip} and set Proxy/Cloud to DNS Only (OFF).",
        ]
        if v6_mismatch:
            steps.append(
                f"Also update or remove the AAAA (IPv6) record so it matches {server_v6 or 'this server'}."
            )
        steps.extend(
            [
                f"Option B (Tunnel / Relay Server): If {shown_dns} is an intentional tunnel server, "
                f"forward TCP ports 80 and 443 from {shown_dns} to {target_ip}.",
                "After fixing DNS or port forwarding, run:  sudo nexora-reseller ssl",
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
        steps.append("Then trigger immediate certificate issuance with:  sudo nexora-reseller ssl")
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

    steps = [
        "Verify ports 80/tcp and 443/tcp are open publicly and retry certificate issuance:",
        "  sudo nexora-reseller ssl",
        "Inspect detailed Caddy logs if the issue persists:  sudo nexora-reseller logs web",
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
    read_stdin = False
    no_network = False
    positional: list[str] = []
    for arg in args:
        if arg == "--caddy-logs-stdin":
            read_stdin = True
        elif arg == "--no-network":
            no_network = True
        elif arg.startswith("-"):
            print(f"Unknown option: {arg}", file=sys.stderr)
            return 2
        else:
            positional.append(arg)

    if len(positional) != 1:
        print("Usage: diagnose-https.py <domain> [--caddy-logs-stdin] [--no-network]", file=sys.stderr)
        return 2

    domain = positional[0].strip().lower()
    raw_logs = sys.stdin.read() if read_stdin else ""
    caddy_error = parse_caddy_acme_error(raw_logs)

    dns_v4: set[str] = set()
    dns_v6: set[str] = set()
    dns_error = ""
    server_v4: str | None = None
    server_v6: str | None = None

    if not no_network:
        try:
            dns_v4, dns_v6 = resolve_addresses(domain)
        except OSError as exc:
            dns_error = str(exc)
        server_v4 = observed_public_address(("https://api.ipify.org", "https://ifconfig.me/ip"))
        server_v6 = observed_public_address(("https://api6.ipify.org",))

    report = diagnose(
        domain,
        dns_v4=dns_v4,
        dns_v6=dns_v6,
        dns_error=dns_error,
        server_v4=server_v4,
        server_v6=server_v6,
        caddy_error=caddy_error,
        ufw_active=detect_ufw_active(),
    )

    print("")
    print("  HTTPS Diagnosis")
    print("  --------------------------------------------------")
    print(f"  Domain      : {domain}")
    print(f"  Domain IPv4 : {', '.join(sorted(dns_v4)) or 'none'}")
    print(f"  Server IPv4 : {server_v4 or 'unavailable'}")
    if dns_v6 or server_v6:
        print(f"  Domain IPv6 : {', '.join(sorted(dns_v6)) or 'none'}")
        print(f"  Server IPv6 : {server_v6 or 'unavailable'}")
    print(f"  Cause       : {report['title']}")
    print(f"  Detail      : {report['summary']}")
    print("  How to fix  :")
    for idx, step_text in enumerate(report["steps"], start=1):  # type: ignore[arg-type]
        for line_i, line in enumerate(str(step_text).splitlines()):
            prefix = f"    {idx}) " if line_i == 0 else "       "
            print(f"{prefix}{line}")
    print("  --------------------------------------------------")
    return 0 if report["dns_ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
