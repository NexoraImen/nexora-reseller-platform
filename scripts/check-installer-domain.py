#!/usr/bin/env python3
"""Compare domain DNS records with public addresses observed from the VPS."""

from __future__ import annotations

import ipaddress
import socket
import sys
from urllib.request import urlopen

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")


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
        print("استفاده: check-installer-domain.py دامنه", file=sys.stderr)
        return 2

    domain = sys.argv[1]
    try:
        dns_v4, dns_v6 = resolve_addresses(domain)
    except OSError as exc:
        print(f"بررسی DNS دامنهٔ {domain} ناموفق بود: {exc}")
        return 1

    server_v4 = observed_public_address("https://api.ipify.org")
    server_v6 = observed_public_address("https://api6.ipify.org")
    mismatches: list[str] = []

    print("بررسی نشانی دامنه و سرور:")
    print(f"  IPv4 دامنه: {', '.join(sorted(dns_v4)) or 'رکوردی پیدا نشد'}")
    print(f"  IPv4 عمومی سرور: {server_v4 or 'قابل تشخیص نیست'}")
    if dns_v4 and server_v4 and server_v4 not in dns_v4:
        mismatches.append("رکوردهای IPv4 با IP عمومی سرور هم‌خوان نیستند")
    elif dns_v4 and server_v4:
        print("  نتیجهٔ IPv4: هم‌خوان")

    print(f"  IPv6 دامنه: {', '.join(sorted(dns_v6)) or 'رکوردی پیدا نشد'}")
    print(f"  IPv6 عمومی سرور: {server_v6 or 'قابل تشخیص نیست'}")
    if dns_v6 and server_v6 and server_v6 not in dns_v6:
        mismatches.append("رکوردهای IPv6 با IP عمومی سرور هم‌خوان نیستند")
    elif dns_v6 and server_v6:
        print("  نتیجهٔ IPv6: هم‌خوان")

    if mismatches:
        print("هشدار: " + "؛ ".join(mismatches) + ".")
        print("اگر از پراکسی DNS یا load balancer استفاده می‌کنید، اتصال آن به این VPS را جداگانه بررسی کنید.")
        return 1
    if (dns_v4 and not server_v4) or (dns_v6 and not server_v6):
        print("هشدار: برای بخشی از رکوردها مقایسهٔ مستقیم ممکن نشد؛ ادامه را فقط پس از بررسی DNS انجام دهید.")
        return 1
    if not dns_v4 and not dns_v6:
        print("هشدار: هیچ رکورد IP برای دامنه پیدا نشد.")
        return 1

    print("رکوردهای قابل مقایسه به نشانی عمومی سرور می‌رسند.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
