"""White-label V2Ray / Xray / Sing-box subscription proxy and multi-format rewriter.

Serves customer subscription configs at `/sub/<token>` under the deployment's
own domain (or dedicated neutral `NEXORA_SUB_DOMAIN`), stripping upstream brand
names and seller prefixes from node remarks and response headers while keeping
all cryptographic/network transport parameters byte-for-byte intact.
"""

from __future__ import annotations

import base64
import html
import ipaddress
import json
import logging
import math
import mimetypes
import re
import secrets
import socket
from collections.abc import Iterable, Mapping
from datetime import UTC, datetime
from pathlib import Path
from typing import TYPE_CHECKING, Any
from urllib.parse import quote, unquote, urlparse

import httpx
from django.conf import settings
from django.http import HttpResponse, HttpResponseNotAllowed
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from . import connectix as cx
from . import sub_filter, sub_guard
from . import telegram as tg

if TYPE_CHECKING:
    from .models import Customer, Reseller

logger = logging.getLogger(__name__)

_FRAGMENT_URI_SCHEMES = (
    "vless://",
    "trojan://",
    "ss://",
    "ssr://",
    "hysteria2://",
    "hy2://",
    "tuic://",
    "wireguard://",
)
_ALL_PROXY_SCHEMES = ("vmess://", *_FRAGMENT_URI_SCHEMES)
_BASE64_RE = re.compile(r"^[A-Za-z0-9+/=_-]+$")
_FORBIDDEN_HOST_SUFFIXES = (".localhost", ".local", ".internal", ".lan", ".arpa")
_BUILTIN_SINGBOX_TYPES = {"direct", "block", "dns"}
_GROUP_SINGBOX_TYPES = {"selector", "urltest"}
_DEFAULT_BRAND = "VIP"
_MAX_UPSTREAM_BYTES = 4 * 1024 * 1024

DEFAULT_SUBSCRIPTION_TEMPLATE = "obsidian-orb"
SUBSCRIPTION_TEMPLATES: tuple[dict[str, str], ...] = (
    {
        "id": "obsidian-orb",
        "name": "گوی ابسیدین",
        "mode": "dark",
        "theme_color": "#06090e",
        "accent": "#10b981",
    },
    {
        "id": "aurora-ribbon",
        "name": "شفق قطبی",
        "mode": "dark",
        "theme_color": "#05101b",
        "accent": "#06b6d4",
    },
    {
        "id": "cyber-tunnel",
        "name": "تونل نوری",
        "mode": "dark",
        "theme_color": "#05070b",
        "accent": "#38bdf8",
    },
    {
        "id": "porcelain-prism",
        "name": "منشور روشن",
        "mode": "light",
        "theme_color": "#f6f7f5",
        "accent": "#0f766e",
    },
    {
        "id": "solar-ring",
        "name": "مدار طلایی",
        "mode": "dark",
        "theme_color": "#0d0a07",
        "accent": "#e5a93c",
    },
)
_TEMPLATE_META_BY_ID: dict[str, dict[str, str]] = {item["id"]: item for item in SUBSCRIPTION_TEMPLATES}

_RAW_CLIENT_UA_TOKENS = (
    "v2rayng",
    "v2rayn",
    "v2ray",
    "xray",
    "hiddify",
    "happ",
    "streisand",
    "shadowrocket",
    "sing-box",
    "singbox",
    "clash",
    "mihomo",
    "stash",
    "loon",
    "quantumult",
    "surge",
    "nekobox",
    "nekoray",
    "matsuri",
    "karing",
    "flclash",
    "v2box",
    "foxray",
    "fair",
    "wingsx",
    "curl",
    "wget",
    "httpie",
    "python-",
    "go-http-client",
    "okhttp",
    "dart/",
    "cfnetwork",
    "alamofire",
    "libcurl",
)
_BROWSER_UA_TOKENS = (
    "mozilla/",
    "safari",
    "chrome/",
    "firefox/",
    "edg/",
    "opr/",
    "applewebkit",
    "telegram",
)
_TELEGRAM_HANDLE_RE = re.compile(r"^[A-Za-z0-9_]{3,64}$")
_STATIC_MIME_TYPES = {
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".woff2": "font/woff2",
    ".svg": "image/svg+xml; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".map": "application/json; charset=utf-8",
}


def resolve_subscription_template(value: Any) -> str:
    """Normalize and validate a reseller subscription page template identifier."""
    candidate = str(value or "").strip().lower()
    if candidate in _TEMPLATE_META_BY_ID:
        return candidate
    return DEFAULT_SUBSCRIPTION_TEMPLATE


def is_browser_html_request(request) -> bool:
    """Return True only for genuine browser HTML page requests, defaulting safely to raw VPN proxy."""
    raw_param = str(request.GET.get("raw", "") or "").strip().lower()
    if raw_param in {"1", "true", "yes"}:
        return False

    ua = str(request.headers.get("User-Agent", "") or "").strip().lower()
    if not ua:
        return False
    if any(token in ua for token in _RAW_CLIENT_UA_TOKENS):
        return False

    accept = str(request.headers.get("Accept", "") or "").strip().lower()
    if "text/html" not in accept:
        return False

    return any(token in ua for token in _BROWSER_UA_TOKENS)


class _UnsafeRedirectError(Exception):
    """Raised when an upstream redirect points to an unsafe/internal target."""


def get_white_label_base_url(reseller: Reseller | None = None) -> str:
    """Return custom HTTPS sub CDN/Worker URL, `https://<NEXORA_SUB_DOMAIN>`, or `https://<NEXORA_DOMAIN>`."""
    if reseller is not None:
        try:
            reseller_raw = getattr(reseller, "subscription_filter", None)
            global_filter = (
                sub_filter.normalize_subscription_filter(reseller_raw, allow_lock=True)
                if getattr(reseller, "is_direct_admin", False)
                else _lookup_global_subscription_filter()
            )
            effective, _ = sub_filter.resolve_effective_filter(reseller_raw, global_filter)
            custom_base = (
                str(effective.get("public_sub_base_url") or global_filter.get("public_sub_base_url") or "")
                .strip()
                .rstrip("/")
            )
            if custom_base:
                return custom_base
        except Exception:
            pass
    sub_domain = str(getattr(settings, "NEXORA_SUB_DOMAIN", "") or "").strip().lower()
    if sub_domain:
        return f"https://{sub_domain}"
    panel_domain = str(getattr(settings, "NEXORA_DOMAIN", "") or "").strip().lower()
    if panel_domain:
        return f"https://{panel_domain}"
    return ""


def get_configured_strip_terms() -> list[str]:
    """Return normalized strip terms from settings, always including nexora and connectix."""
    raw = str(getattr(settings, "NEXORA_SUB_STRIP_TERMS", "nexora,connectix") or "")
    seen: set[str] = set()
    terms: list[str] = []
    for piece in [*raw.split(","), "nexora", "connectix"]:
        cleaned = piece.strip()
        if not cleaned:
            continue
        folded = cleaned.casefold()
        if folded not in seen:
            seen.add(folded)
            terms.append(cleaned)
    return terms


def build_strip_terms(connectix_username: str = "", extra_terms: Iterable[str] | None = None) -> list[str]:
    """Build complete deduplicated list of terms to strip from subscription remarks."""
    candidates: list[str] = list(get_configured_strip_terms())
    username = str(connectix_username or "").strip()
    if username:
        candidates.append(username)
        if "_" in username:
            prefix = username.split("_", 1)[0].strip()
            if len(prefix) >= 2:
                candidates.append(prefix)
    if extra_terms:
        candidates.extend(str(t).strip() for t in extra_terms if str(t).strip())

    seen: set[str] = set()
    result: list[str] = []
    for item in candidates:
        folded = item.casefold()
        if folded and folded not in seen:
            seen.add(folded)
            result.append(item)
    return result


def effective_brand_for_reseller(reseller: Reseller | None) -> str:
    """Resolve the display brand for a reseller's white-label subscriptions."""
    if reseller is None:
        return _DEFAULT_BRAND
    custom = str(getattr(reseller, "subscription_brand", "") or "").strip()[:64]
    if custom:
        return custom
    if getattr(reseller, "is_direct_admin", False):
        return _DEFAULT_BRAND
    raw_name = str(getattr(reseller, "name", "") or "").strip()[:48]
    if not raw_name:
        return _DEFAULT_BRAND
    cleaned = raw_name
    for term in sorted(get_configured_strip_terms(), key=len, reverse=True):
        cleaned = re.sub(re.escape(term), " ", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" \t\r\n-_|•·:/\\,")
    return cleaned or _DEFAULT_BRAND


def ensure_customer_subscription_token(
    customer: Customer,
    *,
    upstream_url: str = "",
    rotate: bool = False,
) -> str:
    """Ensure customer has a unique white-label subscription token and cached upstream URL atomically."""
    from django.db import transaction

    from .models import Customer as CustomerModel

    clean_upstream = str(upstream_url or "").strip()
    if (
        not rotate
        and customer.subscription_token
        and (not clean_upstream or customer.upstream_subscription_url == clean_upstream)
    ):
        return str(customer.subscription_token)

    with transaction.atomic(using="control"):
        locked = CustomerModel.objects.using("control").select_for_update().get(pk=customer.pk)
        changed: list[str] = []
        if rotate or not locked.subscription_token:
            locked.subscription_token = secrets.token_urlsafe(24)
            changed.append("subscription_token")
        if clean_upstream and locked.upstream_subscription_url != clean_upstream:
            locked.upstream_subscription_url = clean_upstream
            changed.append("upstream_subscription_url")
        if changed:
            locked.save(using="control", update_fields=changed)
        customer.subscription_token = locked.subscription_token
        customer.upstream_subscription_url = locked.upstream_subscription_url
        return str(locked.subscription_token)


def resolve_public_subscription_link(customer: Customer | None, upstream_url: str) -> str:
    """Persist upstream URL & token on customer and return white-label link if domain is configured."""
    clean_upstream = str(upstream_url or "").strip()
    if not clean_upstream:
        return ""
    if customer is not None and getattr(customer, "pk", None) is not None:
        token = ensure_customer_subscription_token(customer, upstream_url=clean_upstream)
        base = get_white_label_base_url(getattr(customer, "reseller", None))
        if base:
            return f"{base}/sub/{token}"
    return clean_upstream


_NAT64_NETS = (
    ipaddress.ip_network("64:ff9b::/96"),
    ipaddress.ip_network("64:ff9b:1::/48"),
)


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


def is_safe_upstream_url(url: str) -> bool:
    """Validate that an upstream subscription URL is public HTTP(S) and never targets internal addresses."""
    cleaned = str(url or "").strip()
    if not cleaned or any(ch.isspace() or ord(ch) < 32 or ord(ch) == 127 for ch in cleaned):
        return False
    try:
        parsed = urlparse(cleaned)
    except ValueError:
        return False
    if parsed.scheme not in {"http", "https"}:
        return False
    host = (parsed.hostname or "").strip().lower().rstrip(".")
    if not host or host == "localhost" or host.endswith(_FORBIDDEN_HOST_SUFFIXES):
        return False

    try:
        ip_literal = ipaddress.ip_address(host)
    except ValueError:
        ip_literal = None

    if ip_literal is not None:
        return not _is_disallowed_ip(ip_literal)

    # Reject single-label hostnames (e.g., Docker service names like db, app, web, redis)
    if "." not in host:
        return False

    try:
        infos = socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)
    except OSError:
        # Fail closed on DNS lookup failures to prevent DNS-error / rebinding SSRF bypasses
        return False

    for info in infos:
        addr = info[4][0]
        try:
            resolved_ip = ipaddress.ip_address(addr)
        except ValueError:
            return False
        if _is_disallowed_ip(resolved_ip):
            return False
    return True


def clean_remark(text: str, *, brand: str, strip_terms: list[str]) -> str:
    """Strip upstream/seller terms from a node remark and prepend the reseller's brand cleanly."""
    clean_brand = str(brand or "").strip() or _DEFAULT_BRAND
    all_terms = build_strip_terms(extra_terms=strip_terms)
    cleaned = str(text or "")
    for term in sorted(all_terms, key=len, reverse=True):
        cleaned = re.sub(re.escape(term), " ", cleaned, flags=re.IGNORECASE)

    cleaned = re.sub(r"\s+", " ", cleaned)
    cleaned = re.sub(r"\(\s*[-_|•·:/\\,]*\s*\)", " ", cleaned)
    cleaned = re.sub(r"\[\s*[-_|•·:/\\,]*\s*\]", " ", cleaned)
    cleaned = re.sub(r"\s*[|•·]\s*(?:[|•·_\-]\s*)+", " | ", cleaned)
    cleaned = re.sub(r"\s*[-_]\s*(?:[-_]\s*)+", " - ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" \t\r\n-_|•·:/\\,")

    if not cleaned:
        return clean_brand
    folded_cleaned = cleaned.casefold()
    folded_brand = clean_brand.casefold()
    if folded_cleaned == folded_brand:
        return clean_brand
    if (
        folded_cleaned.startswith(folded_brand)
        and len(cleaned) > len(clean_brand)
        and cleaned[len(clean_brand)] in " |-_:•·/"
    ):
        return cleaned
    return f"{clean_brand} | {cleaned}"


def _decode_base64_tolerant(encoded: str) -> bytes | None:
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


def rewrite_uri_line(
    line: str,
    *,
    brand: str,
    strip_terms: list[str],
    custom_remark: str | None = None,
) -> str:
    """Rewrite only the human-readable remark/ps of a proxy URI line, leaving transport fields intact."""
    stripped = line.strip()
    if not stripped:
        return line
    lower = stripped.lower()

    if lower.startswith("vmess://"):
        raw_b64 = stripped[8:].split("#", 1)[0].strip()
        decoded = _decode_base64_tolerant(raw_b64)
        if decoded is None:
            return line
        try:
            obj = json.loads(decoded.decode("utf-8"))
        except Exception:
            return line
        if not isinstance(obj, dict):
            return line
        obj["ps"] = (
            custom_remark
            if custom_remark is not None
            else clean_remark(str(obj.get("ps") or ""), brand=brand, strip_terms=strip_terms)
        )
        encoded_json = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        return "vmess://" + base64.b64encode(encoded_json).decode("ascii")

    for scheme in _FRAGMENT_URI_SCHEMES:
        if lower.startswith(scheme):
            if "#" in stripped:
                base_part, raw_frag = stripped.split("#", 1)
                new_frag = (
                    custom_remark
                    if custom_remark is not None
                    else clean_remark(unquote(raw_frag), brand=brand, strip_terms=strip_terms)
                )
                return f"{base_part}#{quote(new_frag, safe='')}"
            if scheme == "ssr://":
                return line
            new_frag = (
                custom_remark
                if custom_remark is not None
                else clean_remark("", brand=brand, strip_terms=strip_terms)
            )
            return f"{stripped}#{quote(new_frag, safe='')}"

    return line


def _rewrite_singbox_json(
    data: dict,
    *,
    brand: str,
    strip_terms: list[str],
    filter_config: dict[str, Any] | None = None,
) -> dict:
    outbounds = data.get("outbounds")
    if not isinstance(outbounds, list):
        return data

    all_terms_folded = [t.casefold() for t in build_strip_terms(extra_terms=strip_terms)]
    used_tags: set[str] = set()
    tag_map: dict[str, str] = {}
    use_custom_naming = sub_filter.has_custom_naming(filter_config)

    country_totals: dict[str, int] = {}
    if use_custom_naming:
        for ob in outbounds:
            if not isinstance(ob, dict) or not isinstance(ob.get("tag"), str):
                continue
            ob_type = str(ob.get("type") or "").lower()
            if ob_type in _BUILTIN_SINGBOX_TYPES or ob_type in _GROUP_SINGBOX_TYPES:
                continue
            c = sub_filter.detect_country(ob["tag"] or str(ob.get("server") or ""))
            country_totals[c.code] = country_totals.get(c.code, 0) + 1

    for ob in outbounds:
        if not isinstance(ob, dict) or not isinstance(ob.get("tag"), str):
            continue
        ob_type = str(ob.get("type") or "").lower()
        old_tag = ob["tag"]
        if ob_type in _BUILTIN_SINGBOX_TYPES:
            used_tags.add(old_tag)
        elif ob_type in _GROUP_SINGBOX_TYPES:
            if not any(term in old_tag.casefold() for term in all_terms_folded):
                used_tags.add(old_tag)

    country_seen: dict[str, int] = {}
    global_idx = 0
    for ob in outbounds:
        if not isinstance(ob, dict) or not isinstance(ob.get("tag"), str):
            continue
        ob_type = str(ob.get("type") or "").lower()
        old_tag = ob["tag"]
        if ob_type in _BUILTIN_SINGBOX_TYPES:
            continue
        if ob_type in _GROUP_SINGBOX_TYPES and not any(
            term in old_tag.casefold() for term in all_terms_folded
        ):
            continue

        cleaned_orig = clean_remark(old_tag, brand=brand, strip_terms=strip_terms)
        if use_custom_naming and filter_config is not None and ob_type not in _GROUP_SINGBOX_TYPES:
            global_idx += 1
            c = sub_filter.detect_country(old_tag or str(ob.get("server") or ""))
            country_seen[c.code] = country_seen.get(c.code, 0) + 1
            meta = {"country": c.code, "protocol": ob_type, "remark": old_tag}
            candidate = sub_filter.format_custom_node_remark(
                meta,
                config=filter_config,
                brand=brand,
                cleaned_orig=cleaned_orig,
                country_num=country_seen[c.code],
                global_index=global_idx,
                country_total=country_totals.get(c.code, 1),
            )
        else:
            candidate = cleaned_orig
        unique_tag = candidate
        suffix = 2
        while unique_tag in used_tags:
            unique_tag = f"{candidate} #{suffix}"
            suffix += 1
        used_tags.add(unique_tag)
        tag_map[old_tag] = unique_tag

    if not tag_map:
        return data

    for ob in outbounds:
        if not isinstance(ob, dict):
            continue
        if isinstance(ob.get("tag"), str) and ob["tag"] in tag_map:
            ob["tag"] = tag_map[ob["tag"]]
        if isinstance(ob.get("outbounds"), list):
            ob["outbounds"] = [
                tag_map.get(item, item) if isinstance(item, str) else item for item in ob["outbounds"]
            ]
        if isinstance(ob.get("default"), str) and ob["default"] in tag_map:
            ob["default"] = tag_map[ob["default"]]
        if isinstance(ob.get("detour"), str) and ob["detour"] in tag_map:
            ob["detour"] = tag_map[ob["detour"]]

    route = data.get("route")
    if isinstance(route, dict):
        if isinstance(route.get("final"), str) and route["final"] in tag_map:
            route["final"] = tag_map[route["final"]]
        if isinstance(route.get("rules"), list):
            for rule in route["rules"]:
                if (
                    isinstance(rule, dict)
                    and isinstance(rule.get("outbound"), str)
                    and rule["outbound"] in tag_map
                ):
                    rule["outbound"] = tag_map[rule["outbound"]]

    return data


def _contains_proxy_uri(text: str) -> bool:
    for line in text.splitlines():
        lower = line.strip().lower()
        if any(lower.startswith(scheme) for scheme in _ALL_PROXY_SCHEMES):
            return True
    return False


def _rewrite_uri_lines_batch(
    lines: list[str],
    *,
    brand: str,
    strip_terms: list[str],
    filter_config: dict[str, Any] | None = None,
) -> list[str]:
    use_custom_naming = sub_filter.has_custom_naming(filter_config)
    if not use_custom_naming or filter_config is None:
        return [rewrite_uri_line(line, brand=brand, strip_terms=strip_terms) for line in lines]

    metas = [sub_filter.extract_uri_node_meta(line) for line in lines]
    country_totals: dict[str, int] = {}
    for m in metas:
        if m is not None and not m.get("is_info"):
            code = str(m["country"])
            country_totals[code] = country_totals.get(code, 0) + 1

    country_seen: dict[str, int] = {}
    global_idx = 0
    out: list[str] = []
    for line, m in zip(lines, metas):
        if m is None or m.get("is_info"):
            out.append(rewrite_uri_line(line, brand=brand, strip_terms=strip_terms))
            continue
        code = str(m["country"])
        country_seen[code] = country_seen.get(code, 0) + 1
        global_idx += 1
        cleaned_orig = clean_remark(str(m.get("remark") or ""), brand=brand, strip_terms=strip_terms)
        custom = sub_filter.format_custom_node_remark(
            m,
            config=filter_config,
            brand=brand,
            cleaned_orig=cleaned_orig,
            country_num=country_seen[code],
            global_index=global_idx,
            country_total=country_totals.get(code, 1),
        )
        out.append(rewrite_uri_line(line, brand=brand, strip_terms=strip_terms, custom_remark=custom))
    return out


def _rewrite_xray_json_array(
    items: list[Any],
    *,
    brand: str,
    strip_terms: list[str],
    filter_config: dict[str, Any] | None = None,
) -> list[Any]:
    """Rewrite only `remarks`/`remark` fields of an Xray JSON config array without touching transport."""
    use_custom_naming = sub_filter.has_custom_naming(filter_config)
    metas = (
        [sub_filter.extract_xray_item_meta(item) for item in items]
        if use_custom_naming
        else [None] * len(items)
    )
    country_totals: dict[str, int] = {}
    if use_custom_naming:
        for m in metas:
            if m is not None and not m.get("is_info"):
                code = str(m["country"])
                country_totals[code] = country_totals.get(code, 0) + 1

    country_seen: dict[str, int] = {}
    global_idx = 0
    out: list[Any] = []
    for item, m in zip(items, metas):
        if not isinstance(item, dict):
            out.append(item)
            continue
        copied = dict(item)
        key_name = (
            "remarks"
            if isinstance(copied.get("remarks"), str)
            else ("remark" if isinstance(copied.get("remark"), str) else "")
        )
        if key_name:
            orig_val = copied[key_name]
            cleaned_orig = clean_remark(orig_val, brand=brand, strip_terms=strip_terms)
            if use_custom_naming and filter_config is not None and m is not None and not m.get("is_info"):
                code = str(m["country"])
                country_seen[code] = country_seen.get(code, 0) + 1
                global_idx += 1
                copied[key_name] = sub_filter.format_custom_node_remark(
                    m,
                    config=filter_config,
                    brand=brand,
                    cleaned_orig=cleaned_orig,
                    country_num=country_seen[code],
                    global_index=global_idx,
                    country_total=country_totals.get(code, 1),
                )
            else:
                copied[key_name] = cleaned_orig
        out.append(copied)
    return out


def _rewrite_plaintext_comment_line(line: str, *, brand: str) -> str | None:
    """Scrub upstream profile-title/support comments in plaintext URI lists; return None to strip."""
    stripped = line.strip()
    if not stripped.startswith("#"):
        return line
    low = stripped.lower()
    if low.startswith("#profile-title:"):
        clean_brand = str(brand or "").strip() or _DEFAULT_BRAND
        encoded = base64.b64encode(clean_brand.encode("utf-8")).decode("ascii")
        return f"#profile-title: base64:{encoded}"
    if low.startswith(("#profile-web-page-url:", "#support-url:")):
        return None
    return line


def rewrite_subscription_body(
    raw_bytes: bytes,
    *,
    brand: str,
    strip_terms: list[str],
    filter_config: dict[str, Any] | None = None,
) -> bytes:
    """Rewrite and optionally filter Xray JSON arrays, Sing-box JSON, plaintext or Base64 URI lists."""
    if not raw_bytes:
        return raw_bytes
    try:
        text = raw_bytes.decode("utf-8").lstrip("\ufeff")
    except UnicodeDecodeError:
        return raw_bytes

    trimmed = text.strip()
    if not trimmed:
        return raw_bytes

    norm_filter = (
        sub_filter.normalize_subscription_filter(filter_config, allow_lock=True) if filter_config else None
    )

    # 1. Xray JSON config array (v2rayNG / Happ / Streisand)
    if trimmed.startswith("[") and trimmed.endswith("]"):
        try:
            parsed_arr = json.loads(trimmed)
        except Exception:
            return raw_bytes
        if isinstance(parsed_arr, list) and any(
            isinstance(item, dict) and isinstance(item.get("outbounds"), list) for item in parsed_arr
        ):
            working = parsed_arr
            if norm_filter and norm_filter["enabled"]:
                working, _ = sub_filter.apply_filter_to_xray_array(working, norm_filter)
            rewritten_arr = _rewrite_xray_json_array(
                working, brand=brand, strip_terms=strip_terms, filter_config=norm_filter
            )
            return json.dumps(rewritten_arr, ensure_ascii=False).encode("utf-8")
        return raw_bytes

    # 2. Sing-box JSON object
    if trimmed.startswith("{") and trimmed.endswith("}"):
        try:
            parsed = json.loads(trimmed)
        except Exception:
            return raw_bytes
        if isinstance(parsed, dict) and isinstance(parsed.get("outbounds"), list):
            working_sb = parsed
            if norm_filter and norm_filter["enabled"]:
                working_sb, _ = sub_filter.apply_filter_to_singbox_config(working_sb, norm_filter)
            rewritten = _rewrite_singbox_json(
                working_sb, brand=brand, strip_terms=strip_terms, filter_config=norm_filter
            )
            return json.dumps(rewritten, ensure_ascii=False, indent=2).encode("utf-8")
        return raw_bytes

    # 3. Plaintext URI list (including #profile-title comments used by Hiddify)
    if _contains_proxy_uri(text):
        trailing_nl = text.endswith("\n")
        comment_lines: list[str] = []
        uri_lines: list[str] = []
        for raw_line in text.splitlines():
            if raw_line.strip().startswith("#"):
                scrubbed = _rewrite_plaintext_comment_line(raw_line, brand=brand)
                if scrubbed is not None:
                    comment_lines.append(scrubbed)
            elif raw_line.strip():
                uri_lines.append(raw_line)
        if norm_filter and norm_filter["enabled"]:
            uri_lines, _ = sub_filter.apply_filter_to_uri_lines(uri_lines, norm_filter)
        rewritten_uris = _rewrite_uri_lines_batch(
            uri_lines, brand=brand, strip_terms=strip_terms, filter_config=norm_filter
        )
        combined = comment_lines + rewritten_uris
        out = "\n".join(combined) + ("\n" if trailing_nl else "")
        return out.encode("utf-8")

    # 4. Pure Base64 URI list
    decoded = _decode_base64_tolerant(trimmed)
    if decoded is not None:
        try:
            decoded_text = decoded.decode("utf-8")
        except UnicodeDecodeError:
            return raw_bytes
        if _contains_proxy_uri(decoded_text):
            raw_lines = [line for line in decoded_text.splitlines() if line.strip()]
            if norm_filter and norm_filter["enabled"]:
                raw_lines, _ = sub_filter.apply_filter_to_uri_lines(raw_lines, norm_filter)
            rewritten_lines = _rewrite_uri_lines_batch(
                raw_lines, brand=brand, strip_terms=strip_terms, filter_config=norm_filter
            )
            rewritten_payload = "\n".join(rewritten_lines).encode("utf-8")
            return base64.b64encode(rewritten_payload)

    # 5. Unknown format: never corrupt a valid config
    return raw_bytes


def build_proxy_response_headers(
    upstream_headers: Mapping[str, str],
    *,
    brand: str,
    support_username: str = "",
    filter_config: dict[str, Any] | None = None,
) -> dict[str, str]:
    """Build sanitized subscription HTTP headers with white-label profile-title, support link & Happ guard."""
    lowered = {str(k).lower(): str(v) for k, v in upstream_headers.items()}
    clean_brand = str(brand or "").strip() or _DEFAULT_BRAND
    headers: dict[str, str] = {
        "profile-title": "base64:" + base64.b64encode(clean_brand.encode("utf-8")).decode("ascii"),
        "Cache-Control": "no-store, no-cache",
    }
    for passthrough in ("subscription-userinfo", "profile-update-interval"):
        val = lowered.get(passthrough, "").strip()
        if val and re.fullmatch(r"[A-Za-z0-9_=; .,:/-]{1,256}", val):
            headers[passthrough] = val

    clean_support = _sanitize_support_username(support_username)
    if clean_support:
        headers["support-url"] = f"https://t.me/{clean_support}"

    if isinstance(filter_config, dict):
        if filter_config.get("guard_enabled"):
            if filter_config.get("guard_hwid_enabled", True):
                headers["subscription-always-hwid-enable"] = "1"
            if filter_config.get("happ_hide_settings", True):
                headers["hide-settings"] = "1"
        announce_text = str(filter_config.get("happ_announce") or "").strip()
        if announce_text:
            headers["announce"] = "base64:" + base64.b64encode(announce_text.encode("utf-8")).decode("ascii")
    return headers


def _fetch_upstream_subscription(
    url: str,
    request_headers: dict[str, str],
    *,
    transport: httpx.BaseTransport | None = None,
    max_bytes: int = _MAX_UPSTREAM_BYTES,
) -> httpx.Response:
    def _validate_request_url(req: httpx.Request) -> None:
        if not is_safe_upstream_url(str(req.url)):
            raise _UnsafeRedirectError("Blocked unsafe upstream URL")

    with httpx.Client(
        timeout=12.0,
        follow_redirects=True,
        max_redirects=5,
        trust_env=False,
        transport=transport,
        event_hooks={"request": [_validate_request_url]},
    ) as client:
        with client.stream("GET", url, headers=request_headers) as resp:
            chunks: list[bytes] = []
            total = 0
            for chunk in resp.iter_bytes():
                total += len(chunk)
                if total > max_bytes:
                    return httpx.Response(status_code=502, headers=resp.headers, content=b"")
                chunks.append(chunk)
            return httpx.Response(
                status_code=resp.status_code,
                headers=resp.headers,
                content=b"".join(chunks),
            )


def _lookup_global_subscription_filter() -> dict[str, Any]:
    from .models import Reseller

    raw = (
        Reseller.objects.using("control")
        .filter(is_direct_admin=True)
        .values_list("subscription_filter", flat=True)
        .first()
    )
    return sub_filter.normalize_subscription_filter(raw, allow_lock=True)


def _lookup_customer_by_token(token: str):
    from .models import Customer

    return (
        Customer.objects.using("control").select_related("reseller").filter(subscription_token=token).first()
    )


def _lookup_support_username(reseller_id) -> str:
    from .models import TelegramBot

    return (
        TelegramBot.objects.using("control")
        .filter(reseller_id=reseller_id)
        .values_list("support_username", flat=True)
        .first()
        or ""
    )


def _sanitize_support_username(raw: Any) -> str:
    handle = str(raw or "").strip().lstrip("@")
    if _TELEGRAM_HANDLE_RE.fullmatch(handle):
        return handle
    return ""


def _scrub_upstream_terms(text: str) -> str:
    cleaned = str(text or "").strip()
    if not cleaned:
        return ""
    for term in sorted(get_configured_strip_terms(), key=len, reverse=True):
        cleaned = re.sub(re.escape(term), " ", cleaned, flags=re.IGNORECASE)
    return re.sub(r"\s+", " ", cleaned).strip(" \t\r\n-_|•·:/\\,")


def parse_subscription_userinfo(header_value: str) -> dict[str, Any]:
    """Parse standard `subscription-userinfo` header (`upload=...; download=...; total=...; expire=...`)."""
    parsed: dict[str, int] = {}
    for part in str(header_value or "").split(";"):
        if "=" not in part:
            continue
        k, v = part.split("=", 1)
        key = k.strip().lower()
        val_str = v.strip()
        if key in {"upload", "download", "total", "expire"} and val_str.isdigit():
            parsed[key] = int(val_str)

    if not parsed:
        return {}

    gb_div = float(1024**3)
    upload = parsed.get("upload", 0)
    download = parsed.get("download", 0)
    used_gb = round((upload + download) / gb_div, 2)
    total_raw = parsed.get("total")
    is_unlimited = total_raw == 0
    total_gb = None if (total_raw is None or total_raw == 0) else round(total_raw / gb_div, 2)
    expire_ts = parsed.get("expire")
    expire_iso = None
    if expire_ts and expire_ts > 0:
        # Normalize millisecond epoch timestamps and guard against out-of-range values
        normalized_ts = expire_ts // 1000 if expire_ts > 10**11 else expire_ts
        try:
            expire_iso = datetime.fromtimestamp(normalized_ts, tz=UTC).isoformat()
        except (ValueError, OverflowError, OSError):
            expire_iso = None
    return {
        "used_gb": used_gb,
        "total_gb": total_gb,
        "is_unlimited": is_unlimited,
        "expire_at": expire_iso,
    }


def _parse_iso_datetime(value: Any) -> datetime | None:
    if not value:
        return None
    dt = parse_datetime(str(value).strip())
    if dt is None:
        return None
    if timezone.is_naive(dt):
        dt = dt.replace(tzinfo=UTC)
    return dt


def _build_public_sub_url(request, token: str, reseller: Reseller | None = None) -> str:
    base = get_white_label_base_url(reseller)
    if base:
        return f"{base}/sub/{token}"
    url = request.build_absolute_uri(f"/sub/{token}")
    proto = str(request.headers.get("X-Forwarded-Proto", "") or "").strip().lower()
    if proto == "https" and url.startswith("http://"):
        return "https://" + url[len("http://") :]
    return url


def build_subscription_page_payload(
    request,
    customer: Customer,
    token: str,
    *,
    details: dict[str, Any] | None = None,
    userinfo_header: str = "",
) -> dict[str, Any]:
    """Assemble sanitized, white-label telemetry payload for the browser subscription page."""
    brand = effective_brand_for_reseller(customer.reseller)
    template = resolve_subscription_template(getattr(customer.reseller, "subscription_template", ""))
    sub_url = _build_public_sub_url(request, token, getattr(customer, "reseller", None))
    raw_url = f"{sub_url}?raw=1"
    support_username = _sanitize_support_username(_lookup_support_username(customer.reseller_id))

    now = timezone.now()
    used_gb: float | None = None
    total_gb: float | None = None
    remaining_gb: float | None = None
    remaining_percent: float | None = None
    is_unlimited = False
    expire_at: str | None = None
    activated_at: str | None = None
    days_remaining: int | None = None
    plan_title = ""
    count_of_devices: int | None = None
    status = "unavailable"

    if isinstance(details, dict) and details:
        active_plan = details.get("active_plan") if isinstance(details.get("active_plan"), dict) else None
        is_active = bool(details.get("is_active", False))
        is_activated = bool(details.get("is_activated", True))
        is_expired = bool(details.get("is_expired", False))
        raw_devices = details.get("count_of_devices")
        if isinstance(raw_devices, int) and raw_devices > 0:
            count_of_devices = raw_devices

        raw_expire = details.get("expire_date") or (active_plan.get("expire_date") if active_plan else None)
        expire_dt = _parse_iso_datetime(raw_expire)
        expire_at = expire_dt.isoformat() if expire_dt else (str(raw_expire) if raw_expire else None)

        raw_activated = active_plan.get("activated_at") if active_plan else None
        activated_dt = _parse_iso_datetime(raw_activated)
        activated_at = (
            activated_dt.isoformat() if activated_dt else (str(raw_activated) if raw_activated else None)
        )

        if expire_dt is not None:
            delta_seconds = (expire_dt - now).total_seconds()
            days_remaining = max(0, math.ceil(delta_seconds / 86400)) if delta_seconds > 0 else 0

        if active_plan:
            plan_title = _scrub_upstream_terms(str(active_plan.get("title") or ""))[:80]
            used_val = active_plan.get("used_traffic")
            used_gb = round(max(0.0, float(used_val)), 2) if used_val is not None else 0.0
            traffic_amt = active_plan.get("traffic_amount")
            if traffic_amt in (None, "Unlimited"):
                is_unlimited = True
                total_gb = None
                remaining_gb = None
                remaining_percent = 100.0
            else:
                total_gb = round(max(0.0, float(traffic_amt)), 2)
                remaining_gb = round(max(0.0, total_gb - used_gb), 2)
                remaining_percent = round((remaining_gb / total_gb) * 100.0, 1) if total_gb > 0 else 0.0

        # Exact status precedence: expired/disabled -> ready -> warning -> active
        if (
            is_expired
            or not is_active
            or (not is_unlimited and total_gb is not None and total_gb > 0 and (remaining_gb or 0.0) <= 0.0)
            or (expire_dt is not None and expire_dt <= now)
        ):
            status = "expired"
        elif not is_activated:
            status = "ready"
        elif (not is_unlimited and remaining_percent is not None and remaining_percent <= 20.0) or (
            days_remaining is not None and days_remaining <= 5
        ):
            status = "warning"
        else:
            status = "active"
    elif userinfo_header:
        ui = parse_subscription_userinfo(userinfo_header)
        if ui:
            used_gb = ui["used_gb"]
            total_gb = ui["total_gb"]
            is_unlimited = bool(ui["is_unlimited"])
            expire_at = ui["expire_at"]
            expire_dt = _parse_iso_datetime(expire_at)
            if expire_dt is not None:
                delta_seconds = (expire_dt - now).total_seconds()
                days_remaining = max(0, math.ceil(delta_seconds / 86400)) if delta_seconds > 0 else 0
            if is_unlimited:
                remaining_percent = 100.0
            elif total_gb is not None and total_gb > 0:
                remaining_gb = round(max(0.0, total_gb - (used_gb or 0.0)), 2)
                remaining_percent = round((remaining_gb / total_gb) * 100.0, 1)

            if (
                not is_unlimited and total_gb is not None and total_gb > 0 and (remaining_gb or 0.0) <= 0.0
            ) or (expire_dt is not None and expire_dt <= now):
                status = "expired"
            elif (not is_unlimited and remaining_percent is not None and remaining_percent <= 20.0) or (
                days_remaining is not None and days_remaining <= 5
            ):
                status = "warning"
            else:
                status = "active"

    return {
        "brand": brand,
        "template": template,
        "subscription_url": sub_url,
        "raw_url": raw_url,
        "qr_svg_data_uri": tg.build_qr_svg_data_uri(sub_url) if sub_url else "",
        "support_username": support_username,
        "status": status,
        "traffic": {
            "used_gb": used_gb,
            "total_gb": total_gb,
            "remaining_gb": remaining_gb,
            "remaining_percent": remaining_percent,
            "is_unlimited": is_unlimited,
        },
        "time": {
            "expire_at": expire_at,
            "activated_at": activated_at,
            "days_remaining": days_remaining,
        },
        "plan": {
            "title": plan_title or None,
            "count_of_devices": count_of_devices,
        },
    }


def _frontend_dist_dir() -> Path:
    configured = getattr(settings, "FRONTEND_DIST_DIR", None)
    if configured:
        return Path(configured)
    return Path(settings.BASE_DIR).parent / "frontend" / "dist"


def _neutral_favicon_data_uri(accent: str) -> str:
    clean_accent = accent if re.fullmatch(r"#[0-9a-fA-F]{6}", accent or "") else "#10b981"
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">'
        '<rect width="32" height="32" rx="9" fill="#0b0f17"/>'
        f'<circle cx="16" cy="16" r="8" fill="none" stroke="{clean_accent}" stroke-width="2.5"/>'
        f'<circle cx="16" cy="16" r="3" fill="{clean_accent}"/>'
        "</svg>"
    )
    return "data:image/svg+xml," + quote(svg, safe="")


def _safe_inline_json(payload: dict[str, Any]) -> str:
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    return raw.replace("&", "\\u0026").replace("<", "\\u003c").replace(">", "\\u003e")


def render_subscription_html(payload: dict[str, Any]) -> str:
    """Render the white-label browser HTML page from the built Vite `sub.html` entry."""
    tpl_meta = _TEMPLATE_META_BY_ID.get(
        str(payload.get("template") or ""),
        _TEMPLATE_META_BY_ID[DEFAULT_SUBSCRIPTION_TEMPLATE],
    )
    brand = str(payload.get("brand") or _DEFAULT_BRAND)
    escaped_brand = html.escape(brand)
    theme_color = tpl_meta["theme_color"]
    favicon_uri = _neutral_favicon_data_uri(tpl_meta["accent"])
    payload_script = f'<script id="sub-data" type="application/json">{_safe_inline_json(payload)}</script>'

    sub_html_path = _frontend_dist_dir() / "sub.html"
    if sub_html_path.is_file():
        template_html = sub_html_path.read_text(encoding="utf-8")
        rendered = (
            template_html.replace("__SUB_TITLE__", escaped_brand)
            .replace("__SUB_THEME_COLOR__", theme_color)
            .replace("__SUB_FAVICON__", favicon_uri)
            .replace("<!--__SUB_DATA__-->", payload_script)
        )
        if 'id="sub-data"' not in rendered:
            rendered = rendered.replace("</body>", f"{payload_script}</body>", 1)
        return rendered

    # Minimal white-label SSR fallback when Vite dist/sub.html is absent (e.g., isolated Django tests)
    sub_url_escaped = html.escape(str(payload.get("subscription_url") or ""))
    return (
        "<!doctype html>"
        '<html lang="fa" dir="rtl">'
        "<head>"
        '<meta charset="UTF-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">'
        '<meta name="robots" content="noindex, nofollow, noarchive">'
        f'<meta name="theme-color" content="{theme_color}">'
        f'<link rel="icon" type="image/svg+xml" href="{favicon_uri}">'
        f"<title>{escaped_brand}</title>"
        "</head>"
        f'<body data-template="{html.escape(tpl_meta["id"])}">'
        f'<main id="sub-root"><h1>{escaped_brand}</h1>'
        f'<p><a href="{sub_url_escaped}?raw=1">دریافت لینک اشتراک</a></p></main>'
        f"{payload_script}"
        "</body></html>"
    )


def serve_subscription_asset(request, asset_path: str) -> HttpResponse:
    """Serve static assets built for the subscription page under `/sub-assets/*` safely."""
    if request.method not in {"GET", "HEAD"}:
        return HttpResponseNotAllowed(["GET", "HEAD"])

    base_dir = (_frontend_dist_dir() / "sub-assets").resolve()
    if not base_dir.is_dir():
        return HttpResponse(status=404)

    rel = str(asset_path or "").lstrip("/")
    if not rel or ".." in rel.split("/") or "\\" in rel:
        return HttpResponse(status=404)

    target = (base_dir / rel).resolve()
    try:
        target.relative_to(base_dir)
    except ValueError:
        return HttpResponse(status=404)
    if not target.is_file():
        return HttpResponse(status=404)

    suffix = target.suffix.lower()
    content_type = (
        _STATIC_MIME_TYPES.get(suffix) or mimetypes.guess_type(target.name)[0] or "application/octet-stream"
    )
    body = b"" if request.method == "HEAD" else target.read_bytes()
    response = HttpResponse(body, content_type=content_type)
    response["Cache-Control"] = "public, max-age=31536000, immutable"
    response["X-Content-Type-Options"] = "nosniff"
    return response


def white_label_subscription(request, token: str) -> HttpResponse:
    """Public GET endpoint serving white-label V2Ray config to VPN clients and 3D status page to browsers."""
    if request.method != "GET":
        return HttpResponseNotAllowed(["GET"])

    clean_token = str(token or "").strip()
    if not clean_token or len(clean_token) > 64:
        return HttpResponse(status=404)

    customer = _lookup_customer_by_token(clean_token)
    if (
        customer is None
        or customer.status != "active"
        or customer.reseller.status != "active"
        or not customer.connectix_client_id
    ):
        return HttpResponse(status=404)

    if is_browser_html_request(request):
        details = cx.show_client(str(customer.connectix_client_id))
        userinfo_header = ""
        if details is None:
            upstream_url = str(customer.upstream_subscription_url or "").strip()
            if upstream_url and is_safe_upstream_url(upstream_url):
                try:
                    probe = _fetch_upstream_subscription(upstream_url, {"User-Agent": "v2rayNG/1.8.5"})
                    if probe.status_code == 200:
                        userinfo_header = str(probe.headers.get("subscription-userinfo", "") or "")
                except Exception:
                    userinfo_header = ""
        payload = build_subscription_page_payload(
            request,
            customer,
            clean_token,
            details=details,
            userinfo_header=userinfo_header,
        )
        html_doc = render_subscription_html(payload)
        response = HttpResponse(html_doc, content_type="text/html; charset=utf-8")
        response["Cache-Control"] = "no-store, no-cache"
        response["X-Robots-Tag"] = "noindex, nofollow, noarchive"
        response["Vary"] = "Accept, User-Agent"
        return response

    brand = effective_brand_for_reseller(customer.reseller)
    reseller_raw_filter = getattr(customer.reseller, "subscription_filter", None)
    global_filter = (
        sub_filter.normalize_subscription_filter(reseller_raw_filter, allow_lock=True)
        if getattr(customer.reseller, "is_direct_admin", False)
        else _lookup_global_subscription_filter()
    )
    effective_filter, _ = sub_filter.resolve_effective_filter(reseller_raw_filter, global_filter)
    effective_guard_policy, _ = sub_guard.resolve_effective_guard_policy(customer, effective_filter)

    # Enforce per-customer HWID (Happ) and/or IP lock before touching upstream VPN configs
    guard_decision = sub_guard.evaluate_subscription_access(customer, request, effective_filter)
    if not guard_decision.allowed:
        denied = HttpResponse(
            guard_decision.reason_fa,
            status=403,
            content_type="text/plain; charset=utf-8",
        )
        denied["Cache-Control"] = "no-store, no-cache"
        denied["Vary"] = "Accept, User-Agent"
        denied["X-Sub-Guard-Reason"] = guard_decision.action
        denied["profile-title"] = "base64:" + base64.b64encode(brand.encode("utf-8")).decode("ascii")
        denied["announce"] = "base64:" + base64.b64encode(guard_decision.reason_fa.encode("utf-8")).decode(
            "ascii"
        )
        return denied

    upstream_url = str(customer.upstream_subscription_url or "").strip()
    if not upstream_url:
        details = cx.show_client(str(customer.connectix_client_id))
        upstream_url = str((details or {}).get("subscription_link") or "").strip()
        if upstream_url:
            changed = ["upstream_subscription_url"]
            customer.upstream_subscription_url = upstream_url
            if not customer.connectix_username and details and details.get("username"):
                customer.connectix_username = str(details["username"])[:150]
                changed.append("connectix_username")
            customer.save(using="control", update_fields=changed)

    if not upstream_url or not is_safe_upstream_url(upstream_url):
        return HttpResponse(status=404)

    forward_headers: dict[str, str] = {}
    if user_agent := request.headers.get("User-Agent"):
        forward_headers["User-Agent"] = str(user_agent)[:256]
    if accept := request.headers.get("Accept"):
        forward_headers["Accept"] = str(accept)[:256]

    try:
        upstream_resp = _fetch_upstream_subscription(upstream_url, forward_headers)
    except _UnsafeRedirectError:
        return HttpResponse(status=404)
    except Exception:
        logger.warning("White-label subscription upstream fetch failed for customer %s", customer.id)
        return HttpResponse(status=502)

    if upstream_resp.status_code == 404:
        return HttpResponse(status=404)
    if upstream_resp.status_code != 200 or len(upstream_resp.content) > _MAX_UPSTREAM_BYTES:
        return HttpResponse(status=502)

    strip_terms = build_strip_terms(customer.connectix_username)
    rewritten_body = rewrite_subscription_body(
        upstream_resp.content,
        brand=brand,
        strip_terms=strip_terms,
        filter_config=effective_filter,
    )

    support_username = _lookup_support_username(customer.reseller_id)
    out_headers = build_proxy_response_headers(
        upstream_resp.headers,
        brand=brand,
        support_username=support_username,
        filter_config=effective_guard_policy,
    )
    # Never forward arbitrary upstream Content-Type (e.g. text/html / image/svg+xml) on panel origin
    stripped_out = rewritten_body.lstrip()
    is_json_body = stripped_out.startswith((b"{", b"["))
    safe_content_type = "application/json; charset=utf-8" if is_json_body else "text/plain; charset=utf-8"
    response = HttpResponse(rewritten_body, content_type=safe_content_type)
    for key, value in out_headers.items():
        response[key] = value
    response["Content-Security-Policy"] = "default-src 'none'; sandbox"
    response["X-Content-Type-Options"] = "nosniff"
    response["X-Robots-Tag"] = "noindex, nofollow, noarchive"
    response["Vary"] = "Accept, User-Agent"
    return response
