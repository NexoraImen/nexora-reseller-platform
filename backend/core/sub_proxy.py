"""White-label V2Ray / Xray / Sing-box subscription proxy and multi-format rewriter.

Serves customer subscription configs at `/sub/<token>` under the deployment's
own domain (or dedicated neutral `NEXORA_SUB_DOMAIN`), stripping upstream brand
names and seller prefixes from node remarks and response headers while keeping
all cryptographic/network transport parameters byte-for-byte intact.
"""

from __future__ import annotations

import base64
import ipaddress
import json
import logging
import re
import secrets
import socket
from collections.abc import Iterable, Mapping
from typing import TYPE_CHECKING
from urllib.parse import quote, unquote, urlparse

import httpx
from django.conf import settings
from django.http import HttpResponse, HttpResponseNotAllowed

from . import connectix as cx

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


class _UnsafeRedirectError(Exception):
    """Raised when an upstream redirect points to an unsafe/internal target."""


def get_white_label_base_url() -> str:
    """Return `https://<NEXORA_SUB_DOMAIN>` or `https://<NEXORA_DOMAIN>`, or empty string if unconfigured."""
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
    """Ensure customer has a unique white-label subscription token and cached upstream URL."""
    changed: list[str] = []
    clean_upstream = str(upstream_url or "").strip()
    if rotate or not customer.subscription_token:
        customer.subscription_token = secrets.token_urlsafe(24)
        changed.append("subscription_token")
    if clean_upstream and customer.upstream_subscription_url != clean_upstream:
        customer.upstream_subscription_url = clean_upstream
        changed.append("upstream_subscription_url")
    if changed:
        customer.save(using="control", update_fields=changed)
    return str(customer.subscription_token)


def resolve_public_subscription_link(customer: Customer | None, upstream_url: str) -> str:
    """Persist upstream URL & token on customer and return white-label link if domain is configured."""
    clean_upstream = str(upstream_url or "").strip()
    if not clean_upstream:
        return ""
    if customer is not None and getattr(customer, "pk", None) is not None:
        token = ensure_customer_subscription_token(customer, upstream_url=clean_upstream)
        base = get_white_label_base_url()
        if base:
            return f"{base}/sub/{token}"
    return clean_upstream


def _is_disallowed_ip(ip_obj: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if isinstance(ip_obj, ipaddress.IPv6Address) and ip_obj.ipv4_mapped is not None:
        if _is_disallowed_ip(ip_obj.ipv4_mapped):
            return True
    return bool(
        ip_obj.is_private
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
        # Unresolvable hostnames cannot connect to internal networks; let HTTP client fail cleanly
        return True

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
    if folded_cleaned.startswith(folded_brand) and cleaned[len(clean_brand)] in " |-_:•·/":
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


def rewrite_uri_line(line: str, *, brand: str, strip_terms: list[str]) -> str:
    """Rewrite only the human-readable remark/ps of a proxy URI line, leaving transport fields intact."""
    stripped = line.strip()
    if not stripped:
        return line
    lower = stripped.lower()

    if lower.startswith("vmess://"):
        raw_b64 = stripped[8:].strip()
        decoded = _decode_base64_tolerant(raw_b64)
        if decoded is None:
            return line
        try:
            obj = json.loads(decoded.decode("utf-8"))
        except Exception:
            return line
        if not isinstance(obj, dict):
            return line
        obj["ps"] = clean_remark(str(obj.get("ps") or ""), brand=brand, strip_terms=strip_terms)
        encoded_json = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        return "vmess://" + base64.b64encode(encoded_json).decode("ascii")

    for scheme in _FRAGMENT_URI_SCHEMES:
        if lower.startswith(scheme):
            if "#" in stripped:
                base_part, raw_frag = stripped.split("#", 1)
                new_frag = clean_remark(unquote(raw_frag), brand=brand, strip_terms=strip_terms)
                return f"{base_part}#{quote(new_frag, safe='')}"
            if scheme == "ssr://":
                return line
            new_frag = clean_remark("", brand=brand, strip_terms=strip_terms)
            return f"{stripped}#{quote(new_frag, safe='')}"

    return line


def _rewrite_singbox_json(data: dict, *, brand: str, strip_terms: list[str]) -> dict:
    outbounds = data.get("outbounds")
    if not isinstance(outbounds, list):
        return data

    all_terms_folded = [t.casefold() for t in build_strip_terms(extra_terms=strip_terms)]
    used_tags: set[str] = set()
    tag_map: dict[str, str] = {}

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

        candidate = clean_remark(old_tag, brand=brand, strip_terms=strip_terms)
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


def rewrite_subscription_body(raw_bytes: bytes, *, brand: str, strip_terms: list[str]) -> bytes:
    """Rewrite Base64 URI lists, plaintext URI lists, or Sing-box JSON subscriptions fail-safely."""
    if not raw_bytes:
        return raw_bytes
    try:
        text = raw_bytes.decode("utf-8")
    except UnicodeDecodeError:
        return raw_bytes

    trimmed = text.strip()
    if not trimmed:
        return raw_bytes

    # 1. Sing-box JSON
    if trimmed.startswith("{") and trimmed.endswith("}"):
        try:
            parsed = json.loads(trimmed)
        except Exception:
            return raw_bytes
        if isinstance(parsed, dict) and isinstance(parsed.get("outbounds"), list):
            rewritten = _rewrite_singbox_json(parsed, brand=brand, strip_terms=strip_terms)
            return json.dumps(rewritten, ensure_ascii=False, indent=2).encode("utf-8")
        return raw_bytes

    # 2. Plaintext URI list
    if _contains_proxy_uri(text):
        trailing_nl = text.endswith("\n")
        rewritten_lines = [
            rewrite_uri_line(line, brand=brand, strip_terms=strip_terms) for line in text.splitlines()
        ]
        out = "\n".join(rewritten_lines) + ("\n" if trailing_nl else "")
        return out.encode("utf-8")

    # 3. Pure Base64 URI list
    decoded = _decode_base64_tolerant(trimmed)
    if decoded is not None:
        try:
            decoded_text = decoded.decode("utf-8")
        except UnicodeDecodeError:
            return raw_bytes
        if _contains_proxy_uri(decoded_text):
            rewritten_lines = [
                rewrite_uri_line(line, brand=brand, strip_terms=strip_terms)
                for line in decoded_text.splitlines()
                if line.strip()
            ]
            rewritten_payload = "\n".join(rewritten_lines).encode("utf-8")
            return base64.b64encode(rewritten_payload)

    # 4. Unknown format: never corrupt a valid config
    return raw_bytes


def build_proxy_response_headers(
    upstream_headers: Mapping[str, str],
    *,
    brand: str,
    support_username: str = "",
) -> dict[str, str]:
    """Build sanitized subscription HTTP headers with white-label profile-title and support link."""
    lowered = {str(k).lower(): str(v) for k, v in upstream_headers.items()}
    clean_brand = str(brand or "").strip() or _DEFAULT_BRAND
    headers: dict[str, str] = {
        "profile-title": "base64:" + base64.b64encode(clean_brand.encode("utf-8")).decode("ascii"),
        "Cache-Control": "no-store, no-cache",
    }
    for passthrough in ("subscription-userinfo", "profile-update-interval"):
        val = lowered.get(passthrough, "").strip()
        if val:
            headers[passthrough] = val

    clean_support = str(support_username or "").strip().lstrip("@")
    if clean_support:
        headers["support-url"] = f"https://t.me/{clean_support}"
    return headers


def _fetch_upstream_subscription(
    url: str,
    request_headers: dict[str, str],
    *,
    transport: httpx.BaseTransport | None = None,
) -> httpx.Response:
    def _validate_request_url(req: httpx.Request) -> None:
        if not is_safe_upstream_url(str(req.url)):
            raise _UnsafeRedirectError("Blocked unsafe upstream URL")

    with httpx.Client(
        timeout=12.0,
        follow_redirects=True,
        max_redirects=5,
        transport=transport,
        event_hooks={"request": [_validate_request_url]},
    ) as client:
        return client.get(url, headers=request_headers)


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


def white_label_subscription(request, token: str) -> HttpResponse:
    """Public GET endpoint proxying & white-labeling a customer's V2Ray subscription config."""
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

    brand = effective_brand_for_reseller(customer.reseller)
    strip_terms = build_strip_terms(customer.connectix_username)
    rewritten_body = rewrite_subscription_body(upstream_resp.content, brand=brand, strip_terms=strip_terms)

    support_username = _lookup_support_username(customer.reseller_id)
    out_headers = build_proxy_response_headers(
        upstream_resp.headers,
        brand=brand,
        support_username=support_username,
    )
    content_type = upstream_resp.headers.get("content-type") or "text/plain; charset=utf-8"
    response = HttpResponse(rewritten_body, content_type=content_type)
    for key, value in out_headers.items():
        response[key] = value
    return response
