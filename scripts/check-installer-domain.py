#!/usr/bin/env python3
"""Compare domain DNS records with public addresses observed from the VPS."""

from __future__ import annotations

import ipaddress
import socket
import sys
from urllib.request import urlopen


def resolve_addresses(domain: str) -> tuple[set[str], set[str]]:
    ipv4: set[str] = set()
    ipv6: set[str] = set()
    for family, _, _, _, address in socket.getaddrinfo(domain, None, type=socket.SOCK_STREAM):
        if family == socket.AF_INET:
            ipv4.add(str(ipaddress.ip_address(address[0])))
        elif family == socket.AF_INET6:
            ipv6.add(str(ipaddress.ip_address(address[0])))
    return ipv4, ipv6


def observed_public_address(url: str) -> str | None:
    try:
        with urlopen(url, timeout=5) as response:
            value = response.read(128).decode("ascii").strip()
        return str(ipaddress.ip_address(value))
    except (OSError, UnicodeError, ValueError):
        return None


def main() -> int:
    if len(sys.argv) != 2:
        print("Usage: check-installer-domain.py <domain>", file=sys.stderr)
        return 2

    domain = sys.argv[1]
    try:
        dns_v4, dns_v6 = resolve_addresses(domain)
    except OSError as exc:
        print(f"  DNS lookup failed for {domain}: {exc}")
        return 1

    server_v4 = observed_public_address("https://api.ipify.org")
    server_v6 = observed_public_address("https://api6.ipify.org")
    mismatches: list[str] = []

    print(f"  Domain IPv4 : {', '.join(sorted(dns_v4)) or 'none'}")
    print(f"  Server IPv4 : {server_v4 or 'unavailable'}")
    if dns_v4 and server_v4 and server_v4 not in dns_v4:
        mismatches.append("IPv4 records do not match this server's public IP")

    if dns_v6 or server_v6:
        print(f"  Domain IPv6 : {', '.join(sorted(dns_v6)) or 'none'}")
        print(f"  Server IPv6 : {server_v6 or 'unavailable'}")
    if dns_v6 and server_v6 and server_v6 not in dns_v6:
        mismatches.append("IPv6 records do not match this server's public IP")

    if mismatches:
        print("  Warning: " + "; ".join(mismatches) + ".")
        print("  If you use a DNS proxy or load balancer, verify routing to this VPS.")
        return 1
    if (dns_v4 and not server_v4) or (dns_v6 and not server_v6):
        print("  Warning: could not verify public egress IP directly; confirm DNS manually.")
        return 1
    if not dns_v4 and not dns_v6:
        print("  Warning: no IPv4/IPv6 DNS records found for this domain.")
        return 1

    print("  DNS records match this server's public IP.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
