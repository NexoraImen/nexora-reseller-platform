"""Read-only Connectix External API client (Phase 1 + Phase 2 client reads).

Provides cached, thread-safe, error-tolerant access to the upstream Connectix
seller API. Never logs or exposes the API token. All upstream read helpers
return ``None`` on failure so the dashboard and detail views degrade gracefully.
"""

import hashlib
import logging
import math
import threading
import time
import uuid
from datetime import date, datetime
from typing import Any
from zoneinfo import ZoneInfo

import httpx
from django.conf import settings

logger = logging.getLogger(__name__)

_cache_lock = threading.Lock()
_cache: dict[str, tuple[float, Any]] = {}
_live_clients_cache: dict[str, tuple[float, dict[str, dict[str, Any]], int, int]] = {}
_CACHE_TTL = 60  # seconds
_CACHE_MAX_ENTRIES = 512
_CLIENT_CACHE_TTL = 15  # fresher telemetry for individual client views
_LIVE_CLIENTS_CACHE_TTL = 20  # short-TTL live service index cache for customer lists


def _scope_key(key: str) -> str:
    base_url = getattr(settings, "CONNECTIX_API_BASE_URL", "")
    token = getattr(settings, "CONNECTIX_API_TOKEN", "")
    digest = hashlib.sha256(f"{base_url}|{token}".encode("utf-8")).hexdigest()[:16]
    return f"{digest}:{key}"


def _get_cached(key: str, *, ttl: int = _CACHE_TTL) -> Any | None:
    scoped = _scope_key(key)
    with _cache_lock:
        entry = _cache.get(scoped)
        if entry and time.monotonic() - entry[0] < ttl:
            return entry[1]
    return None


def _set_cached(key: str, value: Any) -> None:
    scoped = _scope_key(key)
    now = time.monotonic()
    with _cache_lock:
        if len(_cache) >= _CACHE_MAX_ENTRIES and scoped not in _cache:
            expired = [k for k, v in _cache.items() if now - v[0] >= _CACHE_TTL]
            for k in expired:
                _cache.pop(k, None)
            while len(_cache) >= _CACHE_MAX_ENTRIES:
                oldest = min(_cache, key=lambda k: _cache[k][0])
                _cache.pop(oldest, None)
        _cache[scoped] = (now, value)


def invalidate_live_clients_cache() -> None:
    """Drop the short-TTL live clients index cache (called after client mutations)."""
    with _cache_lock:
        _live_clients_cache.clear()


def invalidate_cache() -> None:
    """Drop every cached response (called on manual refresh or in tests)."""
    with _cache_lock:
        _cache.clear()
        _live_clients_cache.clear()


def is_configured() -> bool:
    """Return True when CONNECTIX_API_TOKEN is set (non-empty)."""
    return bool(getattr(settings, "CONNECTIX_API_TOKEN", "").strip())


def _base_url() -> str:
    # Trailing slash + relative request paths without leading '/' ensure httpx
    # keeps the '/externel/v1/' base path intact.
    return (
        getattr(
            settings,
            "CONNECTIX_API_BASE_URL",
            "https://seller-api.connectix.vip/externel/v1",
        ).rstrip("/")
        + "/"
    )


def _client(transport: httpx.BaseTransport | None = None) -> httpx.Client:
    token = getattr(settings, "CONNECTIX_API_TOKEN", "").strip()
    return httpx.Client(
        base_url=_base_url(),
        headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/json",
        },
        timeout=float(getattr(settings, "CONNECTIX_TIMEOUT_SECONDS", 10.0)),
        transport=transport,
    )


def _as_float(value: Any, default: float = 0.0) -> float:
    if value is None or value == "" or isinstance(value, bool):
        return default
    try:
        parsed = float(value)
    except (TypeError, ValueError, OverflowError):
        return default
    return parsed if math.isfinite(parsed) else default


def _as_int(value: Any, default: int = 0) -> int:
    if value is None or value == "" or isinstance(value, bool):
        return default
    try:
        parsed = float(value)
        if not math.isfinite(parsed):
            return default
        return int(parsed)
    except (TypeError, ValueError, OverflowError):
        return default


def _fetch_json(
    cache_key: str,
    path: str,
    *,
    params: dict[str, Any] | None = None,
    ttl: int = _CACHE_TTL,
    transport: httpx.BaseTransport | None = None,
) -> dict | None:
    if not is_configured():
        return None
    cached = _get_cached(cache_key, ttl=ttl) if ttl > 0 else None
    if cached is not None:
        return cached
    try:
        with _client(transport=transport) as client:
            resp = client.get(path.lstrip("/"), params=params)
            resp.raise_for_status()
            payload = resp.json()
            if not isinstance(payload, dict):
                logger.warning("Connectix %s returned non-object payload", path)
                return None
            if ttl > 0:
                _set_cached(cache_key, payload)
            return payload
    except Exception:
        logger.warning("Connectix %s fetch failed", path, exc_info=True)
        return None


def _normalize_client_plan(plan: Any) -> dict | None:
    if not isinstance(plan, dict):
        return None
    traffic = plan.get("traffic_amount")
    return {
        "id": str(plan.get("id") or ""),
        "plan_id": str(plan.get("plan_id") or ""),
        "title": str(plan.get("title") or ""),
        "is_active": _as_bool(plan.get("is_active"), default=False),
        "is_in_queue": _as_bool(plan.get("is_in_queue"), default=False),
        "used_traffic": _as_float(plan.get("used_traffic")),
        "traffic_amount": (traffic if traffic in (None, "Unlimited") else _as_float(traffic)),
        "activated_at": plan.get("activated_at"),
        "expire_date": plan.get("expire_date"),
        "expired_at": plan.get("expired_at"),
    }


def _normalize_client(raw: Any, *, include_details: bool = False) -> dict | None:
    if not isinstance(raw, dict):
        return None
    item: dict[str, Any] = {
        "id": str(raw.get("id") or ""),
        "username": str(raw.get("username") or ""),
        "name": str(raw.get("name") or ""),
        "is_active": _as_bool(raw.get("is_active"), default=False),
        "is_activated": _as_bool(raw.get("is_activated"), default=False),
        "is_expired": _as_bool(raw.get("is_expired"), default=False),
        "count_of_devices": _as_int(raw.get("count_of_devices")),
        "created_at": raw.get("created_at"),
        "expire_date": raw.get("expire_date"),
        "active_plan": _normalize_client_plan(raw.get("active_plan")),
    }
    if include_details:
        item["subscription_link"] = str(raw.get("subscription_link") or "")
        item["is_child_protection_enabled"] = _as_bool(raw.get("is_child_protection_enabled"), default=False)
        item["email"] = str(raw.get("email") or "")
        item["phone"] = str(raw.get("phone") or "")
        item["telegram_id"] = str(raw.get("telegram_id") or "")
        item["notes"] = str(raw.get("notes") or "")
        # Connectix External API v1.2.0 does not expose live online/last-connection fields
        item["online_status"] = None
        item["last_connection_at"] = None
        raw_plans = raw.get("plans")
        plans = raw_plans if isinstance(raw_plans, list) else []
        item["plans"] = [p for p in (_normalize_client_plan(entry) for entry in plans) if p is not None]
    return item


def normalize_balance(raw: dict | None) -> dict | None:
    if not isinstance(raw, dict):
        return None
    return {
        **raw,
        "wallet_balance": _as_float(raw.get("wallet_balance")),
        "currency": str(raw.get("currency") or "IRT"),
        "debt_amount": _as_float(raw.get("debt_amount")),
        "current_invoice_amount": _as_float(raw.get("current_invoice_amount")),
        "unpaid_invoices_amount": _as_float(raw.get("unpaid_invoices_amount")),
        "credit_limit": _as_float(raw.get("credit_limit")),
        "available_credit": _as_float(raw.get("available_credit")),
        "is_blocked_by_unpaid_invoice": _as_bool(raw.get("is_blocked_by_unpaid_invoice"), default=False),
    }


def get_balance(*, transport: httpx.BaseTransport | None = None) -> dict | None:
    """Fetch seller balance. Returns the normalized upstream JSON dict or None."""
    raw = _fetch_json("balance", "seller/balance", transport=transport)
    return normalize_balance(raw)


def get_enabled_plans(*, transport: httpx.BaseTransport | None = None) -> list[dict] | None:
    """Fetch enabled plans. Returns a list of plan dicts or None."""
    cached = _get_cached("enabled_plans")
    if cached is not None:
        return cached
    payload = _fetch_json("enabled_plans_raw", "clients/get-enabled-plans", transport=transport)
    if payload is None:
        return None
    plans = payload.get("plans")
    if not isinstance(plans, list):
        logger.warning("Connectix clients/get-enabled-plans missing plans list")
        return None
    clean_plans = [p for p in plans if isinstance(p, dict)]
    _set_cached("enabled_plans", clean_plans)
    return clean_plans


def list_all_plans(*, transport: httpx.BaseTransport | None = None) -> list[dict] | None:
    """Fetch full upstream seller plan catalog (/plans) including groups and base price."""
    cached = _get_cached("all_plans")
    if cached is not None:
        return cached
    payload = _fetch_json("all_plans_raw", "plans", transport=transport)
    if payload is None:
        return None
    plans = payload.get("plans")
    if not isinstance(plans, list):
        return None
    clean_plans = [p for p in plans if isinstance(p, dict)]
    _set_cached("all_plans", clean_plans)
    return clean_plans


def get_plan_options(*, transport: httpx.BaseTransport | None = None) -> dict | None:
    """Fetch upstream plan groups and credit times (/plans/options)."""
    return _fetch_json("plan_options", "plans/options", transport=transport)


def check_plan_price(
    *,
    group_id: str,
    count_of_devices: int,
    credit_time_id: int,
    is_unlimited: bool = False,
    traffic_amount: float | None = None,
    include_gift_days: bool = False,
    transport: httpx.BaseTransport | None = None,
) -> dict:
    """Preview upstream plan base cost & generated title (/plans/check-price)."""
    if not is_configured():
        return {"outcome": "rejected", "status_code": None, "data": None, "message": "not_configured"}
    body: dict[str, Any] = {
        "group_id": str(group_id),
        "count_of_devices": int(count_of_devices),
        "credit_time_id": int(credit_time_id),
        "is_unlimited": bool(is_unlimited),
        "include_gift_days": bool(include_gift_days),
    }
    if not is_unlimited and traffic_amount is not None:
        body["traffic_amount"] = float(traffic_amount)
    try:
        with _client(transport=transport) as client:
            resp = client.post("plans/check-price", json=body)
            outcome, payload, msg = _classify_write_response(resp)
            return {"outcome": outcome, "status_code": resp.status_code, "data": payload, "message": msg}
    except Exception:
        return {
            "outcome": "ambiguous",
            "status_code": None,
            "data": None,
            "message": "Upstream connection failed",
        }


def create_upstream_plan(
    *,
    group_id: str,
    count_of_devices: int,
    credit_time_id: int,
    net_profit: int,
    sell_price: int,
    is_unlimited: bool = False,
    traffic_amount: float | None = None,
    include_gift_days: bool = False,
    seller_persian_title: str | None = None,
    seller_english_title: str | None = None,
    transport: httpx.BaseTransport | None = None,
) -> dict:
    """Create a plan upstream via POST /plans/store."""
    if not is_configured():
        return {"outcome": "rejected", "status_code": None, "data": None, "message": "not_configured"}
    body: dict[str, Any] = {
        "group_id": str(group_id),
        "count_of_devices": int(count_of_devices),
        "credit_time_id": int(credit_time_id),
        "net_profit": int(net_profit),
        "sell_price": int(sell_price),
        "is_unlimited": bool(is_unlimited),
        "include_gift_days": bool(include_gift_days),
    }
    if not is_unlimited and traffic_amount is not None:
        body["traffic_amount"] = float(traffic_amount)
    if seller_persian_title and seller_persian_title.strip():
        body["seller_persian_title"] = seller_persian_title.strip()[:50]
    if seller_english_title and seller_english_title.strip():
        body["seller_english_title"] = seller_english_title.strip()[:50]
    try:
        with _client(transport=transport) as client:
            resp = client.post("plans/store", json=body)
            outcome, payload, msg = _classify_write_response(resp)
            if outcome == "succeeded":
                invalidate_cache()
            return {"outcome": outcome, "status_code": resp.status_code, "data": payload, "message": msg}
    except Exception:
        return {
            "outcome": "ambiguous",
            "status_code": None,
            "data": None,
            "message": "Upstream timeout or network error",
        }


create_plan = create_upstream_plan


def update_plan(
    plan_id: str,
    *,
    net_profit: int,
    sell_price: int,
    seller_persian_title: str | None = None,
    seller_english_title: str | None = None,
    transport: httpx.BaseTransport | None = None,
) -> dict:
    """Edit upstream plan via POST /plans/update."""
    if not is_configured():
        return {"outcome": "rejected", "status_code": None, "data": None, "message": "not_configured"}
    body: dict[str, Any] = {
        "id": str(plan_id),
        "net_profit": int(net_profit),
        "sell_price": int(sell_price),
    }
    if seller_persian_title is not None:
        body["seller_persian_title"] = seller_persian_title.strip()[:50] or None
    if seller_english_title is not None:
        body["seller_english_title"] = seller_english_title.strip()[:50] or None
    try:
        with _client(transport=transport) as client:
            resp = client.post("plans/update", json=body)
            outcome, payload, msg = _classify_write_response(resp)
            if outcome == "succeeded":
                invalidate_cache()
            return {"outcome": outcome, "status_code": resp.status_code, "data": payload, "message": msg}
    except Exception:
        return {
            "outcome": "ambiguous",
            "status_code": None,
            "data": None,
            "message": "Upstream timeout or network error",
        }


def update_upstream_plan(
    *,
    plan_id: str,
    net_profit: int,
    sell_price: int,
    seller_persian_title: str | None = None,
    seller_english_title: str | None = None,
    transport: httpx.BaseTransport | None = None,
) -> dict:
    """Edit upstream plan via POST /plans/update (keyword-arg wrapper)."""
    return update_plan(
        plan_id,
        net_profit=net_profit,
        sell_price=sell_price,
        seller_persian_title=seller_persian_title,
        seller_english_title=seller_english_title,
        transport=transport,
    )


def delete_plan(plan_id: str, *, transport: httpx.BaseTransport | None = None) -> dict:
    """Delete an upstream seller plan via POST /plans/delete."""
    if not is_configured():
        return {"outcome": "rejected", "status_code": None, "data": None, "message": "not_configured"}
    try:
        with _client(transport=transport) as client:
            resp = client.post("plans/delete", json={"id": str(plan_id)})
            outcome, payload, msg = _classify_write_response(resp)
            if outcome == "succeeded":
                invalidate_cache()
            return {"outcome": outcome, "status_code": resp.status_code, "data": payload, "message": msg}
    except Exception:
        logger.warning("Connectix plans/delete failed", exc_info=True)
        return {
            "outcome": "ambiguous",
            "status_code": None,
            "data": None,
            "message": "Upstream timeout or network error",
        }


def update_plan_indexes(items: list[dict[str, Any]], *, transport: httpx.BaseTransport | None = None) -> dict:
    """Reorder upstream seller plans via POST /plans/update-index."""
    if not is_configured():
        return {"outcome": "rejected", "status_code": None, "data": None, "message": "not_configured"}
    normalized = [{"id": str(item["id"]), "index": int(item["index"])} for item in items]
    try:
        with _client(transport=transport) as client:
            resp = client.post("plans/update-index", json={"plans": normalized})
            outcome, payload, msg = _classify_write_response(resp)
            if outcome == "succeeded":
                invalidate_cache()
            return {"outcome": outcome, "status_code": resp.status_code, "data": payload, "message": msg}
    except Exception:
        logger.warning("Connectix plans/update-index failed", exc_info=True)
        return {
            "outcome": "ambiguous",
            "status_code": None,
            "data": None,
            "message": "Upstream timeout or network error",
        }


def update_upstream_client(
    *,
    client_id: str,
    name: str | None = None,
    password: str | None = None,
    notes: str | None = None,
    is_child_protection_enabled: bool | None = None,
    transport: httpx.BaseTransport | None = None,
) -> dict:
    """Update upstream client attributes via POST /clients/update."""
    if not is_configured():
        return {"outcome": "rejected", "status_code": None, "data": None, "message": "not_configured"}
    body: dict[str, Any] = {"id": str(client_id)}
    if name is not None:
        body["name"] = name.strip()
    if password is not None and password != "":
        body["password"] = password
    if notes is not None:
        body["notes"] = notes.strip() or None
    if is_child_protection_enabled is not None:
        body["is_child_protection_enabled"] = bool(is_child_protection_enabled)
    try:
        with _client(transport=transport) as client:
            resp = client.post("clients/update", json=body)
            outcome, payload, msg = _classify_write_response(resp)
            if outcome == "succeeded":
                invalidate_cache()
                invalidate_live_clients_cache()
            return {"outcome": outcome, "status_code": resp.status_code, "data": payload, "message": msg}
    except Exception:
        return {
            "outcome": "ambiguous",
            "status_code": None,
            "data": None,
            "message": "Upstream timeout or network error",
        }


def _compute_days_remaining(expire_date: Any) -> int | None:
    if not expire_date or not isinstance(expire_date, str):
        return None
    raw = expire_date.strip()
    if not raw:
        return None
    try:
        if len(raw) == 10:
            exp_date = date.fromisoformat(raw)
        else:
            dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
            if dt.tzinfo is not None:
                dt = dt.astimezone(ZoneInfo("Asia/Tehran"))
            exp_date = dt.date()
        today = datetime.now(ZoneInfo("Asia/Tehran")).date()
        return (exp_date - today).days
    except ValueError:
        return None


def _build_live_service_summary(client: dict[str, Any]) -> dict[str, Any]:
    plan = client.get("active_plan") if isinstance(client.get("active_plan"), dict) else None
    expire_date = client.get("expire_date") or (plan.get("expire_date") if plan else None)
    days_remaining = _compute_days_remaining(expire_date)
    used_traffic = round(_as_float(plan.get("used_traffic")) if plan else 0.0, 2)
    raw_total = plan.get("traffic_amount") if plan else None

    if raw_total == "Unlimited":
        traffic_amount: float | str | None = "Unlimited"
        remaining_traffic: float | str | None = "Unlimited"
        remaining_percent: int | None = None
    elif raw_total is None:
        traffic_amount = None
        remaining_traffic = None
        remaining_percent = None
    else:
        total_f = round(_as_float(raw_total), 2)
        traffic_amount = total_f
        rem_f = round(max(0.0, total_f - used_traffic), 2)
        remaining_traffic = rem_f
        remaining_percent = max(0, min(100, round((rem_f / total_f) * 100))) if total_f > 0 else 0

    is_active = _as_bool(client.get("is_active"), default=False)
    is_activated = _as_bool(client.get("is_activated"), default=False)
    is_expired = _as_bool(client.get("is_expired"), default=False)
    finite_exhausted = isinstance(remaining_traffic, (int, float)) and remaining_traffic <= 0

    if not is_active:
        status_tone = "disabled"
        status_label = "غیرفعال"
    elif is_expired or finite_exhausted:
        status_tone = "expired"
        status_label = "منقضی / اتمام حجم"
    elif (days_remaining is not None and days_remaining <= 3) or (
        remaining_percent is not None and remaining_percent <= 20
    ):
        status_tone = "warning"
        status_label = "نزدیک انقضا / حجم کم"
    elif not is_activated:
        status_tone = "ready"
        status_label = "آمادهٔ اولین اتصال"
    else:
        status_tone = "active"
        status_label = "فعال و متصل‌شده"

    return {
        "username": str(client.get("username") or ""),
        "is_active": is_active,
        "is_activated": is_activated,
        "is_expired": is_expired,
        "expire_date": expire_date,
        "days_remaining": days_remaining,
        "count_of_devices": _as_int(client.get("count_of_devices")),
        "plan_title": str(plan.get("title") or "") or None if plan else None,
        "used_traffic": used_traffic,
        "traffic_amount": traffic_amount,
        "remaining_traffic": remaining_traffic,
        "remaining_percent": remaining_percent,
        "status_tone": status_tone,
        "status_label": status_label,
    }


def get_live_clients_map(
    client_ids: list[str],
    *,
    transport: httpx.BaseTransport | None = None,
) -> dict[str, dict[str, Any]]:
    """Return a short-TTL cached map of Connectix client_id -> compact live_service metrics."""
    if not is_configured() or not client_ids:
        return {}
    wanted = {str(cid).strip() for cid in client_ids if cid and str(cid).strip()}
    if not wanted:
        return {}

    scope = _scope_key("live_clients_index")
    now = time.monotonic()
    with _cache_lock:
        entry = _live_clients_cache.get(scope)
        if entry and (now - entry[0]) < _LIVE_CLIENTS_CACHE_TTL:
            by_id = dict(entry[1])
            fetched_pages = entry[2]
            total_pages = entry[3]
        else:
            by_id = {}
            fetched_pages = 0
            total_pages = 1

    max_pages = 3
    if fetched_pages == 0:
        first = list_clients(page=1, per_page=100, transport=transport)
        if first is None:
            return {}
        for row in first["data"]:
            if row.get("id"):
                by_id[row["id"]] = _build_live_service_summary(row)
        fetched_pages = 1
        total_pages = max(1, int(first["meta"].get("total_pages") or 1))
        with _cache_lock:
            _live_clients_cache[scope] = (time.monotonic(), dict(by_id), fetched_pages, total_pages)

    while (wanted - set(by_id)) and fetched_pages < min(max_pages, total_pages):
        next_page = fetched_pages + 1
        page_res = list_clients(page=next_page, per_page=100, transport=transport)
        if page_res is None:
            break
        for row in page_res["data"]:
            if row.get("id"):
                by_id[row["id"]] = _build_live_service_summary(row)
        fetched_pages = next_page
        with _cache_lock:
            _live_clients_cache[scope] = (time.monotonic(), dict(by_id), fetched_pages, total_pages)

    return {cid: by_id[cid] for cid in wanted if cid in by_id}


def list_clients(
    *,
    page: int = 1,
    per_page: int = 20,
    query: str = "",
    search_by: str = "username",
    transport: httpx.BaseTransport | None = None,
) -> dict | None:
    """Fetch paginated upstream clients (Admin quarantine browse only)."""
    params: dict[str, Any] = {"page": page, "recordPerPage": per_page}
    clean = query.strip()
    if clean:
        field = "name" if search_by == "name" or not clean.isascii() or " " in clean else "username"
        params[field] = clean
    payload = _fetch_json(
        f"clients:{page}:{per_page}:{search_by}:{clean}",
        "clients",
        params=params,
        ttl=_CLIENT_CACHE_TTL,
        transport=transport,
    )
    if payload is None:
        return None
    clients_obj = payload.get("clients")
    if not isinstance(clients_obj, dict):
        return None
    raw_rows = clients_obj.get("data")
    rows = [
        item
        for item in (
            _normalize_client(c, include_details=False)
            for c in (raw_rows if isinstance(raw_rows, list) else [])
        )
        if item is not None
    ]
    return {
        "data": rows,
        "meta": {
            "page": _as_int(clients_obj.get("current_page"), page),
            "per_page": _as_int(clients_obj.get("per_page"), per_page),
            "total": _as_int(clients_obj.get("total"), len(rows)),
            "total_pages": max(1, _as_int(clients_obj.get("last_page"), 1)),
            "total_clients": _as_int(payload.get("total_clients"), len(rows)),
        },
    }


def show_client(client_id: str, *, transport: httpx.BaseTransport | None = None) -> dict | None:
    """Fetch full read-only subscription details for one mapped Connectix client UUID."""
    cid = str(client_id).strip()
    if not cid:
        return None
    payload = _fetch_json(
        f"show_client:{cid}",
        "clients/show",
        params={"id": cid},
        ttl=_CLIENT_CACHE_TTL,
        transport=transport,
    )
    if payload is None:
        return None
    return _normalize_client(payload.get("client"), include_details=True)


def _redact_upstream_text(text: str) -> str:
    out = str(text or "")
    token = getattr(settings, "CONNECTIX_API_TOKEN", "").strip()
    if token and len(token) >= 8:
        out = out.replace(token, "[redacted]")
    return out


def _extract_error_message(resp: httpx.Response) -> str:
    try:
        data = resp.json()
        if isinstance(data, dict):
            if isinstance(data.get("message"), str) and data["message"].strip():
                return _redact_upstream_text(data["message"].strip())[:240]
    except Exception:
        pass
    return f"HTTP {resp.status_code}"


def _classify_write_response(resp: httpx.Response) -> tuple[str, dict | None, str]:
    """Return ('succeeded'|'rejected'|'ambiguous', payload_dict_or_none, message)."""
    if 200 <= resp.status_code < 300:
        try:
            payload = resp.json()
        except Exception:
            return "ambiguous", None, "Invalid JSON in upstream 2xx response"
        if not isinstance(payload, dict):
            return "ambiguous", None, "Non-object JSON in upstream 2xx response"
        return "succeeded", payload, _redact_upstream_text(str(payload.get("message") or ""))
    if resp.status_code == 429:
        return "rejected", None, "تعداد درخواست‌ها به سرور مرکزی بیش از حد مجاز است؛ کمی بعد تلاش کنید."
    if resp.status_code in {400, 401, 403, 404, 422}:
        return "rejected", None, _extract_error_message(resp)
    return "ambiguous", None, _extract_error_message(resp)


def create_client(
    *,
    password: str,
    plan_id: str,
    name: str = "",
    phone: str = "",
    email: str = "",
    telegram_id: str = "",
    enable_plan_after_first_login: bool | None = None,
    is_child_protection_enabled: bool | None = None,
    transport: httpx.BaseTransport | None = None,
) -> dict:
    """Call POST /clients/store using multipart/form-data. Never retries automatically."""
    if not is_configured():
        return {"outcome": "rejected", "status_code": None, "data": None, "message": "not_configured"}

    form_fields: list[tuple[str, tuple[None, str]]] = [
        ("password", (None, password)),
        ("plan_id", (None, str(plan_id))),
    ]
    for key, val in (
        ("name", name),
        ("phone", phone),
        ("email", email),
        ("telegram_id", telegram_id),
    ):
        clean = str(val or "").strip()
        if clean:
            form_fields.append((key, (None, clean)))
    if enable_plan_after_first_login is not None:
        form_fields.append(
            ("enable_plan_after_first_login", (None, "1" if enable_plan_after_first_login else "0"))
        )
    if is_child_protection_enabled is not None:
        form_fields.append(
            ("is_child_protection_enabled", (None, "1" if is_child_protection_enabled else "0"))
        )

    try:
        with _client(transport=transport) as client:
            resp = client.post("clients/store", files=form_fields)
            outcome, payload, msg = _classify_write_response(resp)
            if outcome == "succeeded":
                raw_client_id = str((payload or {}).get("client_id") or "").strip()
                try:
                    valid_client_id = str(uuid.UUID(raw_client_id))
                except (ValueError, AttributeError):
                    return {
                        "outcome": "ambiguous",
                        "status_code": resp.status_code,
                        "data": None,
                        "message": "Missing or invalid client_id in store response",
                    }
                payload = {**(payload or {}), "client_id": valid_client_id}
                invalidate_cache()
                invalidate_live_clients_cache()
            return {"outcome": outcome, "status_code": resp.status_code, "data": payload, "message": msg}
    except Exception:
        logger.warning("Connectix clients/store transport failure", exc_info=True)
        return {
            "outcome": "ambiguous",
            "status_code": None,
            "data": None,
            "message": "Upstream timeout or network error",
        }


def add_plan_to_client(
    *,
    client_id: str,
    plan_id: str,
    transport: httpx.BaseTransport | None = None,
) -> dict:
    """Call POST /clients/add-plan using JSON body. Never retries automatically."""
    if not is_configured():
        return {"outcome": "rejected", "status_code": None, "data": None, "message": "not_configured"}
    try:
        with _client(transport=transport) as client:
            resp = client.post("clients/add-plan", json={"id": str(client_id), "plan_id": str(plan_id)})
            outcome, payload, msg = _classify_write_response(resp)
            if outcome == "succeeded":
                invalidate_cache()
                invalidate_live_clients_cache()
            return {"outcome": outcome, "status_code": resp.status_code, "data": payload, "message": msg}
    except Exception:
        logger.warning("Connectix clients/add-plan transport failure", exc_info=True)
        return {
            "outcome": "ambiguous",
            "status_code": None,
            "data": None,
            "message": "Upstream timeout or network error",
        }


def set_client_active(
    *,
    client_id: str,
    is_active: bool,
    transport: httpx.BaseTransport | None = None,
) -> dict:
    """Call POST /clients/update-is-active."""
    if not is_configured():
        return {"outcome": "rejected", "status_code": None, "data": None, "message": "not_configured"}
    try:
        with _client(transport=transport) as client:
            resp = client.post(
                "clients/update-is-active", json={"id": str(client_id), "is_active": bool(is_active)}
            )
            outcome, payload, msg = _classify_write_response(resp)
            if outcome == "succeeded":
                invalidate_cache()
                invalidate_live_clients_cache()
            return {"outcome": outcome, "status_code": resp.status_code, "data": payload, "message": msg}
    except Exception:
        logger.warning("Connectix clients/update-is-active failed", exc_info=True)
        return {
            "outcome": "ambiguous",
            "status_code": None,
            "data": None,
            "message": "Upstream timeout or network error",
        }


def extend_client_plan(
    *,
    client_id: str,
    client_plan_id: str,
    extend_days: int,
    transport: httpx.BaseTransport | None = None,
) -> dict:
    """Call POST /clients/extend-plan."""
    if not is_configured():
        return {"outcome": "rejected", "status_code": None, "data": None, "message": "not_configured"}
    try:
        with _client(transport=transport) as client:
            resp = client.post(
                "clients/extend-plan",
                json={
                    "id": str(client_id),
                    "client_plan_id": str(client_plan_id),
                    "extend_days": int(extend_days),
                },
            )
            outcome, payload, msg = _classify_write_response(resp)
            if outcome == "succeeded":
                invalidate_cache()
                invalidate_live_clients_cache()
            return {"outcome": outcome, "status_code": resp.status_code, "data": payload, "message": msg}
    except Exception:
        logger.warning("Connectix clients/extend-plan failed", exc_info=True)
        return {
            "outcome": "ambiguous",
            "status_code": None,
            "data": None,
            "message": "Upstream timeout or network error",
        }


def delete_client(client_id: str, *, transport: httpx.BaseTransport | None = None) -> dict:
    """Call POST /clients/delete."""
    if not is_configured():
        return {
            "outcome": "rejected",
            "message": "not_configured",
            "refund_message": "",
            "status_code": None,
            "data": None,
        }
    try:
        with _client(transport=transport) as client:
            resp = client.post("clients/delete", json={"id": str(client_id)})
            outcome, payload, msg = _classify_write_response(resp)
            if outcome == "succeeded":
                invalidate_cache()
                invalidate_live_clients_cache()
            return {
                "outcome": outcome,
                "message": msg,
                "refund_message": str((payload or {}).get("refund_message") or ""),
                "status_code": resp.status_code,
                "data": payload,
            }
    except Exception:
        logger.warning("Connectix clients/delete failed", exc_info=True)
        return {
            "outcome": "ambiguous",
            "message": "Upstream timeout or network error",
            "refund_message": "",
            "status_code": None,
            "data": None,
        }


def delete_client_plan(
    client_id: str,
    client_plan_id: str,
    *,
    transport: httpx.BaseTransport | None = None,
) -> dict:
    """Call POST /clients/delete-plan."""
    if not is_configured():
        return {
            "outcome": "rejected",
            "message": "not_configured",
            "refund_message": "",
            "status_code": None,
            "data": None,
        }
    try:
        with _client(transport=transport) as client:
            resp = client.post(
                "clients/delete-plan",
                json={"id": str(client_id), "client_plan_id": str(client_plan_id)},
            )
            outcome, payload, msg = _classify_write_response(resp)
            if outcome == "succeeded":
                invalidate_cache()
                invalidate_live_clients_cache()
            return {
                "outcome": outcome,
                "message": msg,
                "refund_message": str((payload or {}).get("refund_message") or ""),
                "status_code": resp.status_code,
                "data": payload,
            }
    except Exception:
        logger.warning("Connectix clients/delete-plan failed", exc_info=True)
        return {
            "outcome": "ambiguous",
            "message": "Upstream timeout or network error",
            "refund_message": "",
            "status_code": None,
            "data": None,
        }


def set_upstream_plan_visibility(
    *,
    plan_id: str,
    target: str,
    value: bool,
    transport: httpx.BaseTransport | None = None,
) -> dict:
    """Toggle official v1.2.0 Connectix plan panel/robot visibility or archive state."""
    if not is_configured():
        return {"outcome": "rejected", "status_code": None, "data": None, "message": "not_configured"}
    routes = {
        "panel": ("plans/update-is-displayed-in-panel", {"id": str(plan_id), "is_displayed": bool(value)}),
        "robot": ("plans/update-is-displayed-in-robot", {"id": str(plan_id), "is_displayed": bool(value)}),
        "archive": ("plans/update-is-archived", {"id": str(plan_id), "is_archived": bool(value)}),
    }
    if target not in routes:
        return {"outcome": "rejected", "status_code": 400, "data": None, "message": "Invalid target"}
    path, body = routes[target]
    try:
        with _client(transport=transport) as client:
            resp = client.post(path, json=body)
            outcome, payload, msg = _classify_write_response(resp)
            if outcome == "succeeded":
                invalidate_cache()
            return {"outcome": outcome, "status_code": resp.status_code, "data": payload, "message": msg}
    except Exception:
        logger.warning("Connectix %s failed", path, exc_info=True)
        return {
            "outcome": "ambiguous",
            "status_code": None,
            "data": None,
            "message": "Upstream timeout or network error",
        }


def _as_optional_int(value: Any) -> int | None:
    if value is None or value == "" or isinstance(value, bool):
        return None
    try:
        parsed = float(value)
        if not math.isfinite(parsed):
            return None
        return int(parsed)
    except (TypeError, ValueError, OverflowError):
        return None


def _as_bool(value: Any, default: bool = False) -> bool:
    if value is None or value == "":
        return default
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return bool(value)
    if isinstance(value, str):
        return value.strip().lower() in {"1", "true", "yes", "on"}
    return bool(value)


def _normalize_coupon(raw: dict[str, Any]) -> dict[str, Any]:
    return {
        **raw,
        "amount": _as_optional_int(raw.get("amount")),
        "per_cent": _as_optional_int(raw.get("per_cent")),
        "using_count": _as_optional_int(raw.get("using_count")),
        "used_count": _as_optional_int(raw.get("used_count")),
        "is_active": _as_bool(raw.get("is_active"), default=False),
        "is_applied_to_all_plans": _as_bool(raw.get("is_applied_to_all_plans"), default=False),
    }


def list_coupons(*, transport: httpx.BaseTransport | None = None) -> list[dict] | None:
    """Fetch upstream Connectix seller coupons (GET /coupons)."""
    payload = _fetch_json("coupons_raw", "coupons", ttl=20, transport=transport)
    if payload is None:
        return None
    coupons = payload.get("coupons")
    if isinstance(coupons, list):
        return [_normalize_coupon(c) for c in coupons if isinstance(c, dict)]
    if isinstance(coupons, dict) and isinstance(coupons.get("data"), list):
        return [_normalize_coupon(c) for c in coupons["data"] if isinstance(c, dict)]
    return []


def create_coupon(
    *,
    coupon_code: str,
    is_applied_to_all_plans: bool = True,
    seller_plans_ids: list[str] | None = None,
    amount: int | None = None,
    per_cent: int | None = None,
    using_count: int | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
    transport: httpx.BaseTransport | None = None,
) -> dict:
    """Create a Connectix seller coupon via POST /coupons/store."""
    if not is_configured():
        return {"outcome": "rejected", "status_code": None, "data": None, "message": "not_configured"}
    body: dict[str, Any] = {
        "coupon_code": coupon_code.strip(),
        "is_applied_to_all_plans": bool(is_applied_to_all_plans),
    }
    if not is_applied_to_all_plans and seller_plans_ids:
        body["seller_plans_ids"] = [str(pid) for pid in seller_plans_ids]
    if amount is not None and amount > 0:
        body["amount"] = int(amount)
    if per_cent is not None and per_cent > 0:
        body["per_cent"] = int(per_cent)
    if using_count is not None and using_count > 0:
        body["using_count"] = int(using_count)
    if start_date and start_date.strip():
        body["start_date"] = start_date.strip()
    if end_date and end_date.strip():
        body["end_date"] = end_date.strip()
    try:
        with _client(transport=transport) as client:
            resp = client.post("coupons/store", json=body)
            outcome, payload, msg = _classify_write_response(resp)
            if outcome == "succeeded":
                invalidate_cache()
            return {"outcome": outcome, "status_code": resp.status_code, "data": payload, "message": msg}
    except Exception:
        logger.warning("Connectix coupons/store failed", exc_info=True)
        return {
            "outcome": "ambiguous",
            "status_code": None,
            "data": None,
            "message": "Upstream timeout or network error",
        }


def update_coupon(
    coupon_id: str,
    *,
    transport: httpx.BaseTransport | None = None,
    **fields: Any,
) -> dict:
    """Update a Connectix seller coupon via POST /coupons/update."""
    if not is_configured():
        return {"outcome": "rejected", "status_code": None, "data": None, "message": "not_configured"}
    body: dict[str, Any] = {"id": str(coupon_id)}
    for key, val in fields.items():
        if val is None:
            continue
        if key == "coupon_code":
            clean = str(val).strip()
            if clean:
                body["coupon_code"] = clean
        elif key in {"is_applied_to_all_plans", "is_active"}:
            body[key] = bool(val)
        elif key == "seller_plans_ids":
            body["seller_plans_ids"] = [str(pid) for pid in val]
        elif key in {"amount", "per_cent", "using_count"}:
            iv = int(val)
            if iv > 0:
                body[key] = iv
        elif key in {"start_date", "end_date"}:
            clean = str(val).strip()
            if clean:
                body[key] = clean
        else:
            body[key] = val
    try:
        with _client(transport=transport) as client:
            resp = client.post("coupons/update", json=body)
            outcome, payload, msg = _classify_write_response(resp)
            if outcome == "succeeded":
                invalidate_cache()
            return {"outcome": outcome, "status_code": resp.status_code, "data": payload, "message": msg}
    except Exception:
        logger.warning("Connectix coupons/update failed", exc_info=True)
        return {
            "outcome": "ambiguous",
            "status_code": None,
            "data": None,
            "message": "Upstream timeout or network error",
        }


def update_coupon_status(
    *,
    coupon_id: str,
    is_active: bool,
    transport: httpx.BaseTransport | None = None,
) -> dict:
    """Enable or disable a Connectix coupon via POST /coupons/update-status."""
    if not is_configured():
        return {"outcome": "rejected", "status_code": None, "data": None, "message": "not_configured"}
    try:
        with _client(transport=transport) as client:
            resp = client.post(
                "coupons/update-status",
                json={"id": str(coupon_id), "is_active": bool(is_active)},
            )
            outcome, payload, msg = _classify_write_response(resp)
            if outcome == "succeeded":
                invalidate_cache()
            return {"outcome": outcome, "status_code": resp.status_code, "data": payload, "message": msg}
    except Exception:
        logger.warning("Connectix coupons/update-status failed", exc_info=True)
        return {
            "outcome": "ambiguous",
            "status_code": None,
            "data": None,
            "message": "Upstream timeout or network error",
        }


def delete_coupon(*, coupon_id: str, transport: httpx.BaseTransport | None = None) -> dict:
    """Delete a Connectix coupon via POST /coupons/delete."""
    if not is_configured():
        return {"outcome": "rejected", "status_code": None, "data": None, "message": "not_configured"}
    try:
        with _client(transport=transport) as client:
            resp = client.post("coupons/delete", json={"id": str(coupon_id)})
            outcome, payload, msg = _classify_write_response(resp)
            if outcome == "succeeded":
                invalidate_cache()
            return {"outcome": outcome, "status_code": resp.status_code, "data": payload, "message": msg}
    except Exception:
        logger.warning("Connectix coupons/delete failed", exc_info=True)
        return {
            "outcome": "ambiguous",
            "status_code": None,
            "data": None,
            "message": "Upstream timeout or network error",
        }


def build_dashboard_info(is_admin: bool) -> dict:
    """Build the ``connectix`` section for the dashboard API response."""
    if not is_configured():
        return {"available": False, "reason": "not_configured"}

    balance_raw = get_balance() if is_admin else None
    plans_raw = get_enabled_plans()

    if balance_raw is None and plans_raw is None:
        return {"available": False, "reason": "connection_failed"}

    info: dict[str, Any] = {
        "available": True,
        "enabled_plans_count": len(plans_raw) if plans_raw is not None else 0,
    }

    if balance_raw is not None:
        norm = normalize_balance(balance_raw) or {}
        info["balance"] = {
            "wallet_balance": norm.get("wallet_balance", 0.0),
            "currency": norm.get("currency", "IRT"),
            "debt_amount": norm.get("debt_amount", 0.0),
            "current_invoice_amount": norm.get("current_invoice_amount", 0.0),
            "unpaid_invoices_amount": norm.get("unpaid_invoices_amount", 0.0),
            "credit_limit": norm.get("credit_limit", 0.0),
            "available_credit": norm.get("available_credit", 0.0),
            "is_blocked": bool(norm.get("is_blocked_by_unpaid_invoice", False)),
            "is_blocked_by_unpaid_invoice": bool(norm.get("is_blocked_by_unpaid_invoice", False)),
        }

    if plans_raw is not None:
        info["enabled_plans"] = [
            {
                "id": str(p.get("id") or ""),
                "title": str(p.get("title") or ""),
                "sell_price": _as_int(p.get("sell_price")),
                "traffic_amount": p.get("traffic_amount"),
                "full_period_text": str(p.get("full_period_text") or ""),
                "type": str(p.get("type") or ""),
                "count_of_devices": _as_int(p.get("count_of_devices")),
            }
            for p in plans_raw
            if isinstance(p, dict)
        ]

    return info
