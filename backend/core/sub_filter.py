"""Subscription node inspection, country/protocol filtering, priority ordering, and cached TCP health probe.

Operates strictly on decoded subscription entries without ever modifying cryptographic
parameters, UUIDs, passwords, SNI, or transport settings. Includes mandatory fail-safe
protection so a filter can never deliver an empty broken subscription when nodes exist.
"""

from __future__ import annotations

import base64
import ipaddress
import json
import re
import socket
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from typing import Any
from urllib.parse import unquote, urlparse

SUPPORTED_PROTOCOLS: tuple[str, ...] = (
    "vless",
    "hysteria2",
    "trojan",
    "vmess",
    "tuic",
    "ss",
    "wireguard",
)
_SUPPORTED_PROTOCOL_SET = set(SUPPORTED_PROTOCOLS)

_PROTOCOL_ALIASES: dict[str, str] = {
    "hy2": "hysteria2",
    "ssr": "ss",
    "shadowsocks": "ss",
}

_BUILTIN_SINGBOX_TYPES = {"direct", "block", "dns"}
_GROUP_SINGBOX_TYPES = {"selector", "urltest"}
_XRAY_BUILTIN_PROTOCOLS = {"freedom", "blackhole", "dns", "loopback"}
_FORBIDDEN_HOST_SUFFIXES = (".localhost", ".local", ".internal", ".lan", ".arpa")
_BASE64_RE = re.compile(r"^[A-Za-z0-9+/=_-]+$")
_GB_UNIT_RE = re.compile(r"\b\d+(?:[.,]\d+)?\s*GB\b", re.IGNORECASE)
_INFO_BANNER_RE = re.compile(
    r"(🔑|🚦|⏳|📊|📢|⚠️|یوزرنیم|پسورد|حجم\s*:|زمان\s*:|انقضا\s*:|باقیمانده|remaining\s*:|traffic\s*:|expire\s*:)",
    re.IGNORECASE,
)

_HEALTH_CACHE_TTL_SECONDS = 300.0
_HEALTH_CACHE_MAX_ENTRIES = 512
_HEALTH_LOCK = threading.Lock()
_HEALTH_CACHE: dict[tuple[str, int], tuple[float, bool, int | None]] = {}
_NAT64_NETS = (
    ipaddress.ip_network("64:ff9b::/96"),
    ipaddress.ip_network("64:ff9b:1::/48"),
)


def clear_health_cache() -> None:
    with _HEALTH_LOCK:
        _HEALTH_CACHE.clear()


@dataclass(frozen=True)
class CountryEntry:
    code: str
    name_fa: str
    flag: str
    keywords: tuple[str, ...]


COUNTRY_CATALOG: tuple[CountryEntry, ...] = (
    CountryEntry(
        "DE",
        "آلمان",
        "🇩🇪",
        ("germany", "deutschland", "frankfurt", "falkenstein", "nuremberg", "berlin", "munich", "آلمان"),
    ),
    CountryEntry(
        "IT", "ایتالیا", "🇮🇹", ("italy", "italia", "milan", "milano", "rome", "roma", "turin", "ایتالیا")
    ),
    CountryEntry("NL", "هلند", "🇳🇱", ("netherlands", "holland", "amsterdam", "rotterdam", "هلند")),
    CountryEntry("FI", "فنلاند", "🇫🇮", ("finland", "helsinki", "espoo", "فنلاند")),
    CountryEntry(
        "TR", "ترکیه", "🇹🇷", ("turkey", "turkiye", "türkiye", "istanbul", "izmir", "ankara", "ترکیه")
    ),
    CountryEntry("FR", "فرانسه", "🇫🇷", ("france", "paris", "marseille", "strasbourg", "فرانسه")),
    CountryEntry("SE", "سوئد", "🇸🇪", ("sweden", "stockholm", "gothenburg", "سوئد")),
    CountryEntry("CH", "سوئیس", "🇨🇭", ("switzerland", "zurich", "zürich", "geneva", "سوئیس", "سوییس")),
    CountryEntry("AT", "اتریش", "🇦🇹", ("austria", "vienna", "wien", "اتریش")),
    CountryEntry(
        "GB",
        "انگلیس",
        "🇬🇧",
        ("united kingdom", "britain", "england", "london", "manchester", "انگلیس", "بریتانیا"),
    ),
    CountryEntry(
        "US",
        "آمریکا",
        "🇺🇸",
        (
            "united states",
            "america",
            "new york",
            "newyork",
            "dallas",
            "miami",
            "los angeles",
            "chicago",
            "ashburn",
            "آمریکا",
            "امریکا",
        ),
    ),
    CountryEntry("CA", "کانادا", "🇨🇦", ("canada", "toronto", "montreal", "vancouver", "کانادا")),
    CountryEntry("PL", "لهستان", "🇵🇱", ("poland", "warsaw", "krakow", "لهستان")),
    CountryEntry("ES", "اسپانیا", "🇪🇸", ("spain", "madrid", "barcelona", "اسپانیا")),
    CountryEntry("AE", "امارات", "🇦🇪", ("uae", "emirates", "dubai", "abu dhabi", "امارات", "دبی")),
    CountryEntry("SG", "سنگاپور", "🇸🇬", ("singapore", "سنگاپور")),
    CountryEntry("JP", "ژاپن", "🇯🇵", ("japan", "tokyo", "osaka", "ژاپن")),
    CountryEntry("RU", "روسیه", "🇷🇺", ("russia", "moscow", "saint petersburg", "روسیه")),
    CountryEntry("RO", "رومانی", "🇷🇴", ("romania", "bucharest", "رومانی")),
    CountryEntry("BG", "بلغارستان", "🇧🇬", ("bulgaria", "sofia", "بلغارستان")),
    CountryEntry("CZ", "چک", "🇨🇿", ("czech", "prague", "چک")),
    CountryEntry("IE", "ایرلند", "🇮🇪", ("ireland", "dublin", "ایرلند")),
    CountryEntry("NO", "نروژ", "🇳🇴", ("norway", "oslo", "نروژ")),
    CountryEntry("UA", "اوکراین", "🇺🇦", ("ukraine", "kyiv", "kiev", "اوکراین")),
    CountryEntry("HK", "هنگ‌کنگ", "🇭🇰", ("hong kong", "hongkong", "هنگ کنگ", "هنگ‌کنگ")),
    CountryEntry("OTHER", "سایر لوکیشن‌ها", "🌐", ()),
)

COUNTRY_BY_CODE: dict[str, CountryEntry] = {entry.code: entry for entry in COUNTRY_CATALOG}
_CODE_TOKEN_RE_CACHE: dict[str, re.Pattern[str]] = {
    entry.code: re.compile(
        rf"(?<![A-Za-z])({'UK|GB' if entry.code == 'GB' else entry.code})(?![A-Za-z])",
        re.IGNORECASE,
    )
    for entry in COUNTRY_CATALOG
    if entry.code != "OTHER"
}


COUNTRY_NAME_EN: dict[str, str] = {
    "DE": "Germany",
    "IT": "Italy",
    "NL": "Netherlands",
    "FI": "Finland",
    "TR": "Turkey",
    "FR": "France",
    "SE": "Sweden",
    "CH": "Switzerland",
    "AT": "Austria",
    "GB": "UK",
    "US": "USA",
    "CA": "Canada",
    "PL": "Poland",
    "ES": "Spain",
    "AE": "UAE",
    "SG": "Singapore",
    "JP": "Japan",
    "RU": "Russia",
    "RO": "Romania",
    "BG": "Bulgaria",
    "CZ": "Czechia",
    "IE": "Ireland",
    "NO": "Norway",
    "UA": "Ukraine",
    "HK": "HongKong",
    "OTHER": "Global",
}


def default_subscription_filter() -> dict[str, Any]:
    return {
        "enabled": False,
        "mode": "all",
        "countries": [],
        "country_order": [],
        "protocols": [],
        "include_keywords": [],
        "exclude_keywords": [],
        "only_healthy": False,
        "max_nodes": 0,
        "lock_resellers": False,
        "remark_template": "",
        "country_names": {},
        "guard_enabled": False,
        "guard_hwid_enabled": True,
        "guard_ip_lock_enabled": True,
        "guard_ip_match_mode": "exact",
        "guard_auto_suspend_on_violation": False,
        "guard_default_max_devices": 1,
        "guard_happ_only": False,
        "happ_hide_settings": True,
        "happ_announce": "",
        "public_sub_base_url": "",
    }


def _clean_public_sub_base_url(raw: Any) -> str:
    """Validate an optional HTTPS CDN/Worker base URL for operator-friendly `/sub/<token>` delivery."""
    text = str(raw or "").strip()
    if not text or len(text) > 180 or any(ch.isspace() or ord(ch) < 32 for ch in text):
        return ""
    if "://" not in text:
        text = f"https://{text}"
    try:
        parsed = urlparse(text)
    except Exception:
        return ""
    if parsed.scheme.lower() != "https" or parsed.username or parsed.password:
        return ""
    if parsed.query or parsed.fragment:
        return ""
    host = (parsed.hostname or "").strip().lower().rstrip(".")
    if not host or "." not in host or host in {"localhost"}:
        return ""
    if any(host.endswith(suf) for suf in _FORBIDDEN_HOST_SUFFIXES):
        return ""
    try:
        ip = ipaddress.ip_address(host)
        if (
            ip.is_private
            or ip.is_loopback
            or ip.is_link_local
            or ip.is_reserved
            or ip.is_multicast
            or ip.is_unspecified
        ):
            return ""
    except ValueError:
        if not re.fullmatch(r"(?=^.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}", host):
            return ""
    port = parsed.port
    netloc = f"{host}:{port}" if (port and port != 443) else host
    path = (parsed.path or "").rstrip("/")
    if path and not re.fullmatch(r"/[A-Za-z0-9._~/-]{1,64}", path):
        return ""
    return f"https://{netloc}{path}"


def _clean_single_line(raw: Any, *, max_len: int = 80) -> str:
    text = re.sub(r"[\x00-\x1f\x7f]+", " ", str(raw or "")).strip()
    return text[:max_len]


def _clean_country_names(raw: Any) -> dict[str, str]:
    if not isinstance(raw, dict):
        return {}
    out: dict[str, str] = {}
    for k, v in raw.items():
        code = str(k or "").strip().upper()[:16]
        if not code or code not in COUNTRY_BY_CODE:
            continue
        cleaned = _clean_single_line(v, max_len=64)
        if cleaned:
            out[code] = cleaned
        if len(out) >= 40:
            break
    return out


def has_custom_naming(config: dict[str, Any] | None) -> bool:
    if not isinstance(config, dict):
        return False
    return bool(config.get("remark_template") or config.get("country_names"))


def is_policy_configured(config: dict[str, Any] | None) -> bool:
    if not isinstance(config, dict):
        return False
    return bool(
        config.get("enabled")
        or has_custom_naming(config)
        or config.get("guard_enabled")
        or config.get("happ_announce")
        or config.get("public_sub_base_url")
    )


def format_custom_node_remark(
    meta: dict[str, Any],
    *,
    config: dict[str, Any],
    brand: str,
    cleaned_orig: str,
    country_num: int,
    global_index: int,
    country_total: int,
) -> str:
    """Render a custom operator/reseller node name from country_names override or remark_template."""
    code = str(meta.get("country") or "OTHER").upper()
    entry = COUNTRY_BY_CODE.get(code, COUNTRY_BY_CODE["OTHER"])
    country_names = config.get("country_names") if isinstance(config.get("country_names"), dict) else {}
    pattern = str(country_names.get(code) or config.get("remark_template") or "").strip()
    if not pattern:
        return cleaned_orig

    clean_brand = str(brand or "").strip() or "VIP"
    proto_upper = str(meta.get("protocol") or "").upper()
    if proto_upper == "HYSTERIA2":
        proto_short = "HY2"
    else:
        proto_short = proto_upper or "VPN"

    tokens = {
        "{flag}": entry.flag,
        "{code}": code if code != "OTHER" else "GL",
        "{country}": entry.name_fa,
        "{country_en}": COUNTRY_NAME_EN.get(code, "Global"),
        "{brand}": clean_brand,
        "{proto}": proto_short,
        "{num}": str(country_num),
        "{index}": str(global_index),
        "{orig}": cleaned_orig,
    }
    has_explicit_num = "{num}" in pattern or "{index}" in pattern
    rendered = pattern
    for token, val in tokens.items():
        if token in rendered:
            rendered = rendered.replace(token, val)
    rendered = re.sub(r"\s+", " ", rendered).strip()
    if not rendered:
        return cleaned_orig

    if not has_explicit_num and country_total > 1:
        if rendered[-1].isascii() and rendered[-1].isalpha() and " " not in rendered:
            rendered = f"{rendered}{country_num}"
        else:
            rendered = f"{rendered} {country_num}"
    return rendered[:96]


def _clean_str_list(raw: Any, *, max_items: int = 40, max_len: int = 48, upper: bool = False) -> list[str]:
    if not isinstance(raw, (list, tuple)):
        return []
    out: list[str] = []
    seen: set[str] = set()
    for item in raw:
        text = str(item or "").strip()[:max_len]
        if not text:
            continue
        norm = text.upper() if upper else text
        key = norm.casefold()
        if key in seen:
            continue
        seen.add(key)
        out.append(norm)
        if len(out) >= max_items:
            break
    return out


def normalize_subscription_filter(raw: Any, *, allow_lock: bool = False) -> dict[str, Any]:
    """Sanitize and normalize a persisted or incoming subscription filter configuration."""
    base = default_subscription_filter()
    if not isinstance(raw, dict):
        return base

    mode = str(raw.get("mode") or "all").strip().lower()
    if mode not in {"all", "allow", "block"}:
        mode = "all"

    protocols_raw = _clean_str_list(raw.get("protocols"), max_items=16, max_len=24)
    protocols: list[str] = []
    for p in protocols_raw:
        low = _PROTOCOL_ALIASES.get(p.lower(), p.lower())
        if low in _SUPPORTED_PROTOCOL_SET and low not in protocols:
            protocols.append(low)

    try:
        max_nodes = int(raw.get("max_nodes") or 0)
    except (TypeError, ValueError):
        max_nodes = 0
    max_nodes = max(0, min(50, max_nodes))

    ip_match_mode = str(raw.get("guard_ip_match_mode") or "exact").strip().lower()
    if ip_match_mode not in {"exact", "subnet24"}:
        ip_match_mode = "exact"

    try:
        guard_default_max = int(raw.get("guard_default_max_devices") or 1)
    except (TypeError, ValueError):
        guard_default_max = 1
    guard_default_max = max(1, min(20, guard_default_max))

    base.update(
        {
            "enabled": bool(raw.get("enabled", False)),
            "mode": mode,
            "countries": _clean_str_list(raw.get("countries"), max_items=40, max_len=32, upper=True),
            "country_order": _clean_str_list(raw.get("country_order"), max_items=40, max_len=32, upper=True),
            "protocols": protocols,
            "include_keywords": _clean_str_list(raw.get("include_keywords"), max_items=30, max_len=48),
            "exclude_keywords": _clean_str_list(raw.get("exclude_keywords"), max_items=30, max_len=48),
            "only_healthy": bool(raw.get("only_healthy", False)),
            "max_nodes": max_nodes,
            "lock_resellers": bool(raw.get("lock_resellers", False)) if allow_lock else False,
            "remark_template": _clean_single_line(raw.get("remark_template"), max_len=80),
            "country_names": _clean_country_names(raw.get("country_names")),
            "guard_enabled": bool(raw.get("guard_enabled", False)),
            "guard_hwid_enabled": bool(raw.get("guard_hwid_enabled", True)),
            "guard_ip_lock_enabled": bool(raw.get("guard_ip_lock_enabled", True)),
            "guard_ip_match_mode": ip_match_mode,
            "guard_auto_suspend_on_violation": bool(raw.get("guard_auto_suspend_on_violation", False)),
            "guard_default_max_devices": guard_default_max,
            "guard_happ_only": bool(raw.get("guard_happ_only", False)),
            "happ_hide_settings": bool(raw.get("happ_hide_settings", True)),
            "happ_announce": _clean_single_line(raw.get("happ_announce"), max_len=180),
            "public_sub_base_url": _clean_public_sub_base_url(raw.get("public_sub_base_url")),
        }
    )
    return base


def resolve_effective_filter(
    reseller_filter: Any,
    global_filter: Any,
) -> tuple[dict[str, Any], str]:
    """Resolve effective filter & source label: global_locked | reseller | global_default | none."""
    norm_global = normalize_subscription_filter(global_filter, allow_lock=True)
    norm_reseller = normalize_subscription_filter(reseller_filter, allow_lock=False)

    if is_policy_configured(norm_global) and norm_global["lock_resellers"]:
        return norm_global, "global_locked"
    if is_policy_configured(norm_reseller):
        return norm_reseller, "reseller"
    if is_policy_configured(norm_global):
        return norm_global, "global_default"
    return default_subscription_filter(), "none"


def is_info_banner_node(remark: str, host: str = "") -> bool:
    """Detect upstream status/info pseudo-nodes (e.g. username/traffic/expiry banners)."""
    clean_host = str(host or "").strip().lower().strip("[]")
    if clean_host in {"127.0.0.1", "0.0.0.0", "localhost", "::1"}:
        return True
    return bool(_INFO_BANNER_RE.search(str(remark or "")))


def detect_country(text: str) -> CountryEntry:
    """Detect country from flag emoji, English/Persian country/city name, or ISO-2 token."""
    raw = str(text or "")
    if not raw.strip():
        return COUNTRY_BY_CODE["OTHER"]

    # 1. Flag emojis (highest confidence)
    for entry in COUNTRY_CATALOG:
        if entry.code != "OTHER" and entry.flag in raw:
            return entry

    # 2. Country / major city keywords (English & Persian)
    folded = raw.casefold()
    for entry in COUNTRY_CATALOG:
        if entry.code == "OTHER":
            continue
        for kw in entry.keywords:
            if kw in folded:
                return entry

    # 3. Standalone ISO-2 code tokens (strip gigabyte units like "14.8 GB" first!)
    iso_scan_text = _GB_UNIT_RE.sub(" ", raw)
    for entry in COUNTRY_CATALOG:
        if entry.code == "OTHER":
            continue
        pattern = _CODE_TOKEN_RE_CACHE[entry.code]
        if pattern.search(iso_scan_text):
            return entry

    return COUNTRY_BY_CODE["OTHER"]


def _decode_b64(encoded: str) -> bytes | None:
    compact = re.sub(r"\s+", "", encoded)
    if not compact or not _BASE64_RE.fullmatch(compact):
        return None
    padded = compact + "=" * (-len(compact) % 4)
    try:
        if "-" in padded or "_" in padded:
            return base64.urlsafe_b64decode(padded.encode("ascii"))
        return base64.b64decode(padded.encode("ascii"), validate=False)
    except Exception:
        return None


def extract_uri_node_meta(line: str) -> dict[str, Any] | None:
    """Extract protocol, remark, detected country, and host:port from a proxy URI line."""
    stripped = str(line or "").strip()
    if not stripped or "://" not in stripped:
        return None
    scheme, rest = stripped.split("://", 1)
    proto = _PROTOCOL_ALIASES.get(scheme.lower(), scheme.lower())
    if proto not in _SUPPORTED_PROTOCOL_SET:
        return None

    remark = ""
    host = ""
    port = 0

    if proto == "vmess":
        decoded = _decode_b64(rest.strip())
        if decoded is not None:
            try:
                obj = json.loads(decoded.decode("utf-8"))
                if isinstance(obj, dict):
                    remark = str(obj.get("ps") or "").strip()
                    host = str(obj.get("add") or "").strip().lower().strip("[]")
                    try:
                        port = int(obj.get("port") or 0)
                    except (TypeError, ValueError):
                        port = 0
            except Exception:
                pass
    else:
        base_part = stripped
        if "#" in stripped:
            base_part, raw_frag = stripped.split("#", 1)
            remark = unquote(raw_frag).strip()
        try:
            parsed = urlparse(base_part)
            host = (parsed.hostname or "").strip().lower().strip("[]")
            port = int(parsed.port or 0)
            # Legacy ss://base64(method:pass@host:port)#remark support
            if proto == "ss" and not port and "@" not in base_part:
                b64_part = base_part.split("://", 1)[1].split("?", 1)[0]
                decoded_ss = _decode_b64(b64_part)
                if decoded_ss:
                    ss_text = decoded_ss.decode("utf-8", errors="ignore")
                    if "@" in ss_text:
                        hp = ss_text.rsplit("@", 1)[1]
                        if ":" in hp:
                            h, p = hp.rsplit(":", 1)
                            host = h.strip().lower().strip("[]")
                            if p.isdigit():
                                port = int(p)
        except Exception:
            pass

    info_banner = is_info_banner_node(remark, host)
    country = COUNTRY_BY_CODE["OTHER"] if info_banner else detect_country(remark or host)
    return {
        "protocol": proto,
        "remark": remark,
        "country": country.code,
        "country_fa": country.name_fa,
        "flag": country.flag,
        "host": host,
        "port": port if 1 <= port <= 65535 else 0,
        "is_info": info_banner,
    }


def extract_xray_item_meta(item: Any) -> dict[str, Any] | None:
    """Extract protocol, remark, detected country, and host:port from one Xray JSON config entry."""
    if not isinstance(item, dict) or not isinstance(item.get("outbounds"), list):
        return None
    remark = str(item.get("remarks") or item.get("remark") or "").strip()
    proxy_ob: dict[str, Any] | None = None
    for ob in item["outbounds"]:
        if not isinstance(ob, dict):
            continue
        proto_raw = str(ob.get("protocol") or "").strip().lower()
        if not proto_raw or proto_raw in _XRAY_BUILTIN_PROTOCOLS:
            continue
        proxy_ob = ob
        break
    if proxy_ob is None:
        return None

    proto_raw = str(proxy_ob.get("protocol") or "").strip().lower()
    proto = _PROTOCOL_ALIASES.get(proto_raw, proto_raw)
    settings = proxy_ob.get("settings") if isinstance(proxy_ob.get("settings"), dict) else {}
    host = ""
    port = 0

    for list_key in ("vnext", "servers"):
        entries = settings.get(list_key)
        if isinstance(entries, list) and entries and isinstance(entries[0], dict):
            host = (
                str(entries[0].get("address") or entries[0].get("server") or "").strip().lower().strip("[]")
            )
            try:
                port = int(entries[0].get("port") or entries[0].get("server_port") or 0)
            except (TypeError, ValueError):
                port = 0
            break
    if not host and isinstance(settings.get("peers"), list) and settings["peers"]:
        peer0 = settings["peers"][0]
        if isinstance(peer0, dict) and isinstance(peer0.get("endpoint"), str):
            ep = peer0["endpoint"].strip()
            if ":" in ep:
                h, p = ep.rsplit(":", 1)
                host = h.strip().lower().strip("[]")
                if p.isdigit():
                    port = int(p)

    info_banner = is_info_banner_node(remark, host)
    country = COUNTRY_BY_CODE["OTHER"] if info_banner else detect_country(remark or host)
    return {
        "protocol": proto,
        "remark": remark,
        "country": country.code,
        "country_fa": country.name_fa,
        "flag": country.flag,
        "host": host,
        "port": port if 1 <= port <= 65535 else 0,
        "is_info": info_banner,
    }


def _is_disallowed_ip(ip_obj: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if isinstance(ip_obj, ipaddress.IPv6Address):
        if ip_obj.ipv4_mapped is not None and _is_disallowed_ip(ip_obj.ipv4_mapped):
            return True
        if any(ip_obj in net for net in _NAT64_NETS):
            return True
    return bool(
        not ip_obj.is_global
        or ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
    )


def _resolve_public_probe_ip(host: str) -> str | None:
    """Resolve host once, validate every returned IP is public, and return a pinned IP to connect to."""
    cleaned = str(host or "").strip().lower().rstrip(".")
    if not cleaned or cleaned == "localhost" or cleaned.endswith(_FORBIDDEN_HOST_SUFFIXES):
        return None
    try:
        ip_lit = ipaddress.ip_address(cleaned)
    except ValueError:
        ip_lit = None
    if ip_lit is not None:
        return str(ip_lit) if not _is_disallowed_ip(ip_lit) else None
    if "." not in cleaned:
        return None
    try:
        infos = socket.getaddrinfo(cleaned, None, type=socket.SOCK_STREAM)
    except OSError:
        return None
    if not infos:
        return None
    first_safe: str | None = None
    for info in infos:
        try:
            resolved = ipaddress.ip_address(info[4][0])
        except ValueError:
            return None
        if _is_disallowed_ip(resolved):
            return None
        if first_safe is None:
            first_safe = str(resolved)
    return first_safe


def is_public_probe_host(host: str) -> bool:
    """Ensure TCP health checks can ONLY ever touch public internet hosts (strict SSRF protection)."""
    return _resolve_public_probe_ip(host) is not None


def _tcp_probe_once(host: str, port: int, timeout: float) -> tuple[bool, int | None]:
    if not host or not (1 <= port <= 65535):
        return False, None
    pinned_ip = _resolve_public_probe_ip(host)
    if not pinned_ip:
        return False, None
    start = time.monotonic()
    try:
        with socket.create_connection((pinned_ip, port), timeout=timeout):
            elapsed_ms = max(1, int((time.monotonic() - start) * 1000))
            return True, elapsed_ms
    except OSError:
        return False, None


def probe_nodes_health(
    targets: list[tuple[str, int]],
    *,
    force_refresh: bool = False,
    timeout: float = 1.6,
) -> dict[tuple[str, int], dict[str, Any]]:
    """Probe public (host, port) TCP reachability in parallel with 5-minute TTL caching."""
    unique_targets = list(
        dict.fromkeys((h.strip().lower(), int(p)) for h, p in targets if h and 1 <= int(p) <= 65535)
    )
    if not unique_targets:
        return {}

    now = time.monotonic()
    results: dict[tuple[str, int], dict[str, Any]] = {}
    to_probe: list[tuple[str, int]] = []

    with _HEALTH_LOCK:
        for key in unique_targets:
            cached = _HEALTH_CACHE.get(key)
            if not force_refresh and cached is not None and (now - cached[0]) < _HEALTH_CACHE_TTL_SECONDS:
                results[key] = {"healthy": cached[1], "latency_ms": cached[2]}
            else:
                to_probe.append(key)

    if to_probe:
        bounded = to_probe[:32]
        with ThreadPoolExecutor(max_workers=min(8, len(bounded))) as pool:
            futures = {pool.submit(_tcp_probe_once, h, p, timeout): (h, p) for h, p in bounded}
            checked_at = time.monotonic()
            for fut, key in futures.items():
                try:
                    healthy, latency_ms = fut.result()
                except Exception:
                    healthy, latency_ms = False, None
                results[key] = {"healthy": healthy, "latency_ms": latency_ms}
                with _HEALTH_LOCK:
                    if len(_HEALTH_CACHE) >= _HEALTH_CACHE_MAX_ENTRIES:
                        # Evict expired entries first, then oldest entry
                        cutoff = checked_at - _HEALTH_CACHE_TTL_SECONDS
                        expired = [k for k, v in _HEALTH_CACHE.items() if v[0] < cutoff]
                        for k in expired:
                            _HEALTH_CACHE.pop(k, None)
                        while len(_HEALTH_CACHE) >= _HEALTH_CACHE_MAX_ENTRIES:
                            oldest = min(_HEALTH_CACHE, key=lambda k: _HEALTH_CACHE[k][0])
                            _HEALTH_CACHE.pop(oldest, None)
                    _HEALTH_CACHE[key] = (checked_at, healthy, latency_ms)

    return results


def _matches_country_selection(meta: dict[str, Any], selected: list[str]) -> bool:
    if not selected:
        return False
    code = str(meta.get("country") or "OTHER").upper()
    remark_folded = str(meta.get("remark") or "").casefold()
    country_fa_folded = str(meta.get("country_fa") or "").casefold()
    for item in selected:
        upper = item.upper()
        if upper == code:
            return True
        if upper == "UK" and code == "GB":
            return True
        low = item.casefold()
        if low and (low in remark_folded or low == country_fa_folded):
            return True
    return False


def _order_key(meta: dict[str, Any], order_list: list[str], original_idx: int) -> tuple[int, int]:
    code = str(meta.get("country") or "OTHER").upper()
    for pos, item in enumerate(order_list):
        if item.upper() == code or (item.upper() == "UK" and code == "GB"):
            return (pos, original_idx)
    return (len(order_list) + 100, original_idx)


def _passes_node_filter(
    meta: dict[str, Any],
    config: dict[str, Any],
    health_map: dict[tuple[str, int], dict[str, Any]] | None,
) -> bool:
    # 1. Health check filter (only drops explicitly unreachable nodes)
    if config["only_healthy"] and health_map is not None:
        host = str(meta.get("host") or "")
        port = int(meta.get("port") or 0)
        if host and port:
            probe = health_map.get((host, port))
            if probe is not None and not probe["healthy"]:
                return False

    # 2. Country allowlist / blocklist
    mode = config["mode"]
    countries = config["countries"]
    if mode == "allow" and countries:
        if not _matches_country_selection(meta, countries):
            return False
    elif mode == "block" and countries:
        if _matches_country_selection(meta, countries):
            return False

    # 3. Protocol allowlist
    protocols = config["protocols"]
    if protocols and str(meta.get("protocol") or "").lower() not in protocols:
        return False

    # 4. Keyword include / exclude on remark
    remark_folded = str(meta.get("remark") or "").casefold()
    inc_kw = config["include_keywords"]
    if inc_kw and not any(kw.casefold() in remark_folded for kw in inc_kw):
        return False

    exc_kw = config["exclude_keywords"]
    if exc_kw and any(kw.casefold() in remark_folded for kw in exc_kw):
        return False

    return True


def apply_filter_to_uri_lines(
    lines: list[str],
    config: dict[str, Any],
    *,
    health_map: dict[tuple[str, int], dict[str, Any]] | None = None,
) -> tuple[list[str], bool]:
    """Filter and priority-order URI lines with mandatory Fail-Safe (never empties a non-empty list)."""
    if not lines or not config.get("enabled"):
        return lines, False

    parsed: list[tuple[int, str, dict[str, Any] | None]] = [
        (idx, line, extract_uri_node_meta(line)) for idx, line in enumerate(lines)
    ]
    proxy_entries = [
        (idx, line, meta) for idx, line, meta in parsed if meta is not None and not meta.get("is_info")
    ]
    if not proxy_entries:
        return lines, False

    if config["only_healthy"] and health_map is None:
        targets = [(m["host"], m["port"]) for _, _, m in proxy_entries if m and m["host"] and m["port"]]
        health_map = probe_nodes_health(targets)

    matched = [
        (idx, line, meta)
        for idx, line, meta in proxy_entries
        if _passes_node_filter(meta, config, health_map)
    ]

    failsafe_used = False
    if not matched:
        # Fail-Safe: prefer healthy nodes, otherwise keep all original nodes
        failsafe_used = True
        if health_map:
            healthy_only = [
                (idx, line, meta)
                for idx, line, meta in proxy_entries
                if health_map.get((meta["host"], meta["port"]), {}).get("healthy", True)
            ]
            matched = healthy_only or proxy_entries
        else:
            matched = proxy_entries

    order_list = config["country_order"]
    if order_list:
        matched.sort(key=lambda item: _order_key(item[2], order_list, item[0]))

    max_nodes = config["max_nodes"]
    if max_nodes > 0 and len(matched) > max_nodes:
        matched = matched[:max_nodes]

    return [line for _, line, _ in matched], failsafe_used


def apply_filter_to_singbox_config(
    data: dict[str, Any],
    config: dict[str, Any],
    *,
    health_map: dict[tuple[str, int], dict[str, Any]] | None = None,
) -> tuple[dict[str, Any], bool]:
    """Filter and order Sing-box proxy outbounds while keeping selector/urltest references valid."""
    if not config.get("enabled"):
        return data, False
    outbounds = data.get("outbounds")
    if not isinstance(outbounds, list):
        return data, False

    proxy_entries: list[tuple[int, dict[str, Any], dict[str, Any]]] = []
    other_entries: list[tuple[int, dict[str, Any]]] = []

    for idx, ob in enumerate(outbounds):
        if not isinstance(ob, dict):
            continue
        ob_type = str(ob.get("type") or "").lower()
        if ob_type in _BUILTIN_SINGBOX_TYPES or ob_type in _GROUP_SINGBOX_TYPES:
            other_entries.append((idx, ob))
            continue
        proto = _PROTOCOL_ALIASES.get(ob_type, ob_type)
        tag = str(ob.get("tag") or "")
        host = str(ob.get("server") or "").strip().lower().strip("[]")
        try:
            port = int(ob.get("server_port") or 0)
        except (TypeError, ValueError):
            port = 0
        country = detect_country(tag or host)
        meta = {
            "protocol": proto,
            "remark": tag,
            "country": country.code,
            "country_fa": country.name_fa,
            "flag": country.flag,
            "host": host,
            "port": port if 1 <= port <= 65535 else 0,
        }
        proxy_entries.append((idx, ob, meta))

    if not proxy_entries:
        return data, False

    if config["only_healthy"] and health_map is None:
        targets = [(m["host"], m["port"]) for _, _, m in proxy_entries if m["host"] and m["port"]]
        health_map = probe_nodes_health(targets)

    matched = [
        (idx, ob, meta) for idx, ob, meta in proxy_entries if _passes_node_filter(meta, config, health_map)
    ]

    failsafe_used = False
    if not matched:
        failsafe_used = True
        matched = proxy_entries

    order_list = config["country_order"]
    if order_list:
        matched.sort(key=lambda item: _order_key(item[2], order_list, item[0]))

    max_nodes = config["max_nodes"]
    if max_nodes > 0 and len(matched) > max_nodes:
        matched = matched[:max_nodes]

    kept_proxy_tags = {str(ob.get("tag") or "") for _, ob, _ in matched if ob.get("tag")}
    all_proxy_tags = {str(ob.get("tag") or "") for _, ob, _ in proxy_entries if ob.get("tag")}
    dropped_tags = all_proxy_tags - kept_proxy_tags

    rebuilt_outbounds: list[dict[str, Any]] = []
    ordered_kept_proxies = [ob for _, ob, _ in matched]
    for _idx, ob in sorted(other_entries, key=lambda pair: pair[0]):
        ob_copy = dict(ob)
        ob_type = str(ob_copy.get("type") or "").lower()
        if ob_type in _GROUP_SINGBOX_TYPES and isinstance(ob_copy.get("outbounds"), list):
            filtered_refs = [
                ref for ref in ob_copy["outbounds"] if not (isinstance(ref, str) and ref in dropped_tags)
            ]
            # Splice ordered proxy tags in place of the original proxy block so leading groups (e.g. Auto)
            # and trailing built-ins (e.g. direct) keep their original positions.
            first_proxy_pos = next(
                (i for i, ref in enumerate(filtered_refs) if isinstance(ref, str) and ref in kept_proxy_tags),
                None,
            )
            if first_proxy_pos is not None:
                before = [
                    r
                    for r in filtered_refs[:first_proxy_pos]
                    if not (isinstance(r, str) and r in kept_proxy_tags)
                ]
                after = [
                    r
                    for r in filtered_refs[first_proxy_pos:]
                    if not (isinstance(r, str) and r in kept_proxy_tags)
                ]
                ordered_proxy_refs = [
                    str(p.get("tag")) for p in ordered_kept_proxies if str(p.get("tag")) in filtered_refs
                ]
                ob_copy["outbounds"] = before + ordered_proxy_refs + after
            else:
                ob_copy["outbounds"] = filtered_refs
            if isinstance(ob_copy.get("default"), str) and ob_copy["default"] in dropped_tags:
                if ob_copy["outbounds"]:
                    ob_copy["default"] = ob_copy["outbounds"][0]
                else:
                    ob_copy.pop("default", None)
        rebuilt_outbounds.append(ob_copy)

    rebuilt_outbounds.extend(ordered_kept_proxies)
    # Clean dangling detour references pointing to dropped proxy tags
    fallback_tag = str(ordered_kept_proxies[0].get("tag")) if ordered_kept_proxies else None
    for ob in rebuilt_outbounds:
        if isinstance(ob.get("detour"), str) and ob["detour"] in dropped_tags:
            ob.pop("detour", None)
    result = dict(data)
    result["outbounds"] = rebuilt_outbounds
    if isinstance(result.get("route"), dict):
        route_copy = dict(result["route"])
        if isinstance(route_copy.get("final"), str) and route_copy["final"] in dropped_tags:
            if fallback_tag:
                route_copy["final"] = fallback_tag
            else:
                route_copy.pop("final", None)
        if isinstance(route_copy.get("rules"), list):
            new_rules = []
            for rule in route_copy["rules"]:
                if (
                    isinstance(rule, dict)
                    and isinstance(rule.get("outbound"), str)
                    and rule["outbound"] in dropped_tags
                ):
                    if fallback_tag:
                        rule = {**rule, "outbound": fallback_tag}
                    else:
                        continue
                new_rules.append(rule)
            route_copy["rules"] = new_rules
        result["route"] = route_copy
    return result, failsafe_used


def apply_filter_to_xray_array(
    items: list[Any],
    config: dict[str, Any],
    *,
    health_map: dict[tuple[str, int], dict[str, Any]] | None = None,
) -> tuple[list[Any], bool]:
    """Filter and priority-order Xray JSON config array items (v2rayNG/Happ/Streisand) with Fail-Safe."""
    if not items or not config.get("enabled"):
        return items, False

    proxy_entries: list[tuple[int, Any, dict[str, Any]]] = []
    for idx, item in enumerate(items):
        meta = extract_xray_item_meta(item)
        if meta is not None and not meta.get("is_info"):
            proxy_entries.append((idx, item, meta))

    if not proxy_entries:
        return items, False

    if config["only_healthy"] and health_map is None:
        targets = [(m["host"], m["port"]) for _, _, m in proxy_entries if m["host"] and m["port"]]
        health_map = probe_nodes_health(targets)

    matched = [
        (idx, item, meta)
        for idx, item, meta in proxy_entries
        if _passes_node_filter(meta, config, health_map)
    ]

    failsafe_used = False
    if not matched:
        failsafe_used = True
        if health_map:
            healthy_only = [
                (idx, item, meta)
                for idx, item, meta in proxy_entries
                if health_map.get((meta["host"], meta["port"]), {}).get("healthy", True)
            ]
            matched = healthy_only or proxy_entries
        else:
            matched = proxy_entries

    order_list = config["country_order"]
    if order_list:
        matched.sort(key=lambda entry: _order_key(entry[2], order_list, entry[0]))

    max_nodes = config["max_nodes"]
    if max_nodes > 0 and len(matched) > max_nodes:
        matched = matched[:max_nodes]

    return [item for _, item, _ in matched], failsafe_used


def inspect_subscription_payload(
    raw_bytes: bytes,
    *,
    clean_remark_fn,
    probe_health: bool = False,
    force_refresh: bool = False,
) -> dict[str, Any]:
    """Parse raw upstream subscription bytes into sanitized country/protocol/node inventory (no secrets)."""
    nodes_meta: list[dict[str, Any]] = []
    if not raw_bytes:
        return _format_inspection([], None)

    try:
        text = raw_bytes.decode("utf-8").lstrip("\ufeff").strip()
    except UnicodeDecodeError:
        return _format_inspection([], None)

    if not text:
        return _format_inspection([], None)

    # 1. Xray JSON config array (v2rayNG / Happ / Streisand)
    if text.startswith("[") and text.endswith("]"):
        try:
            parsed_arr = json.loads(text)
        except Exception:
            parsed_arr = None
        if isinstance(parsed_arr, list):
            for item in parsed_arr:
                meta = extract_xray_item_meta(item)
                if meta is None or meta.get("is_info"):
                    continue
                nodes_meta.append(
                    {
                        **meta,
                        "clean_remark": clean_remark_fn(meta["remark"]),
                    }
                )
            if nodes_meta:
                health_map = (
                    probe_nodes_health(
                        [(n["host"], n["port"]) for n in nodes_meta if n["host"] and n["port"]],
                        force_refresh=force_refresh,
                    )
                    if probe_health
                    else None
                )
                return _format_inspection(nodes_meta, health_map)

    # 2. Sing-box JSON object
    if text.startswith("{") and text.endswith("}"):
        try:
            parsed = json.loads(text)
        except Exception:
            parsed = None
        if isinstance(parsed, dict) and isinstance(parsed.get("outbounds"), list):
            for ob in parsed["outbounds"]:
                if not isinstance(ob, dict):
                    continue
                ob_type = str(ob.get("type") or "").lower()
                if ob_type in _BUILTIN_SINGBOX_TYPES or ob_type in _GROUP_SINGBOX_TYPES:
                    continue
                proto = _PROTOCOL_ALIASES.get(ob_type, ob_type)
                tag = str(ob.get("tag") or "")
                host = str(ob.get("server") or "").strip().lower().strip("[]")
                try:
                    port = int(ob.get("server_port") or 0)
                except (TypeError, ValueError):
                    port = 0
                country = detect_country(tag or host)
                nodes_meta.append(
                    {
                        "protocol": proto,
                        "remark": tag,
                        "clean_remark": clean_remark_fn(tag),
                        "country": country.code,
                        "country_fa": country.name_fa,
                        "flag": country.flag,
                        "host": host,
                        "port": port if 1 <= port <= 65535 else 0,
                    }
                )
            health_map = (
                probe_nodes_health(
                    [(n["host"], n["port"]) for n in nodes_meta if n["host"] and n["port"]],
                    force_refresh=force_refresh,
                )
                if probe_health
                else None
            )
            return _format_inspection(nodes_meta, health_map)

    # 2. Plaintext or Base64 URI list
    lines = text.splitlines()
    extracted = [m for m in (extract_uri_node_meta(line) for line in lines) if m is not None]
    if not extracted:
        decoded = _decode_b64(text)
        if decoded is not None:
            decoded_text = decoded.decode("utf-8", errors="ignore")
            extracted = [
                m
                for m in (extract_uri_node_meta(line) for line in decoded_text.splitlines())
                if m is not None
            ]

    for m in extracted:
        if m.get("is_info"):
            continue
        nodes_meta.append(
            {
                **m,
                "clean_remark": clean_remark_fn(m["remark"]),
            }
        )

    health_map = (
        probe_nodes_health(
            [(n["host"], n["port"]) for n in nodes_meta if n["host"] and n["port"]],
            force_refresh=force_refresh,
        )
        if probe_health
        else None
    )
    return _format_inspection(nodes_meta, health_map)


def _format_inspection(
    nodes_meta: list[dict[str, Any]],
    health_map: dict[tuple[str, int], dict[str, Any]] | None,
) -> dict[str, Any]:
    country_counts: dict[str, dict[str, Any]] = {}
    proto_counts: dict[str, int] = {}
    sanitized_nodes: list[dict[str, Any]] = []
    healthy_count = 0

    for item in nodes_meta:
        code = item["country"]
        proto = item["protocol"]
        probe = (
            health_map.get((item["host"], item["port"]))
            if health_map is not None and item["host"] and item["port"]
            else None
        )
        healthy = probe["healthy"] if probe is not None else None
        latency_ms = probe["latency_ms"] if probe is not None else None
        if healthy is True:
            healthy_count += 1

        if code not in country_counts:
            country_counts[code] = {
                "code": code,
                "name_fa": item["country_fa"],
                "flag": item["flag"],
                "total": 0,
                "healthy": 0,
            }
        country_counts[code]["total"] += 1
        if healthy is True:
            country_counts[code]["healthy"] += 1

        proto_counts[proto] = proto_counts.get(proto, 0) + 1
        sanitized_nodes.append(
            {
                "clean_remark": item["clean_remark"],
                "country": code,
                "country_fa": item["country_fa"],
                "flag": item["flag"],
                "protocol": proto,
                "healthy": healthy,
                "latency_ms": latency_ms,
            }
        )

    countries_sorted = sorted(country_counts.values(), key=lambda c: (-c["total"], c["code"]))
    protocols_sorted = [
        {"id": p, "count": count} for p, count in sorted(proto_counts.items(), key=lambda kv: (-kv[1], kv[0]))
    ]
    return {
        "total_nodes": len(sanitized_nodes),
        "healthy_nodes": healthy_count if health_map is not None else None,
        "health_checked": health_map is not None,
        "countries": countries_sorted,
        "protocols": protocols_sorted,
        "nodes": sanitized_nodes,
    }


def country_catalog_payload() -> list[dict[str, str]]:
    return [
        {
            "code": c.code,
            "name_fa": c.name_fa,
            "name_en": COUNTRY_NAME_EN.get(c.code, c.code),
            "flag": c.flag,
        }
        for c in COUNTRY_CATALOG
        if c.code != "OTHER"
    ]
