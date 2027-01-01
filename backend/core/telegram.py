"""Telegram Bot API client, QR generator, and encrypted token custody.

Tokens are encrypted at rest with Fernet / MultiFernet and are never exposed to
frontend responses, audit logs, error strings, or unauthenticated endpoints.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import io
import ipaddress
import json
import logging
import os
import re
import secrets
import time
from typing import Any
from urllib.parse import quote

import httpx
import segno
from cryptography.fernet import Fernet, InvalidToken, MultiFernet
from django.conf import settings

logger = logging.getLogger(__name__)
TELEGRAM_API_BASE = "https://api.telegram.org"

_BOT_TOKEN_RE = re.compile(r"^\d{5,15}:[A-Za-z0-9_-]{10,100}$")
_BOT_URL_TOKEN_RE = re.compile(r"bot\d+(:|%3A)[A-Za-z0-9_-]+", re.IGNORECASE)
_MAX_MESSAGE_CHARS = 4096
_MAX_CAPTION_CHARS = 1024
_MAX_RETRY_AFTER_SECONDS = 2.0


def redact_bot_secrets(text: str, bot_token: str = "") -> str:
    """Remove any literal, URL-encoded, or URL-embedded Telegram bot tokens from text."""
    out = str(text or "")
    if bot_token:
        out = out.replace(bot_token, "[redacted]")
        encoded = quote(bot_token, safe="")
        if encoded != bot_token:
            out = out.replace(encoded, "[redacted]")
    return _BOT_URL_TOKEN_RE.sub("bot[redacted]", out)


class TelegramTokenRedactionFilter(logging.Filter):
    """Logging filter that guarantees Telegram bot tokens never appear in log output."""

    def filter(self, record: logging.LogRecord) -> bool:
        try:
            if isinstance(record.msg, str):
                record.msg = redact_bot_secrets(record.msg)
            if record.args:
                if isinstance(record.args, dict):
                    record.args = {
                        k: redact_bot_secrets(v) if isinstance(v, str) else v for k, v in record.args.items()
                    }
                elif isinstance(record.args, tuple):
                    record.args = tuple(
                        redact_bot_secrets(a) if isinstance(a, str) else a for a in record.args
                    )
            if isinstance(record.exc_text, str):
                record.exc_text = redact_bot_secrets(record.exc_text)
        except Exception:
            pass
        return True


def is_valid_bot_token(raw_token: str) -> bool:
    return bool(_BOT_TOKEN_RE.match(str(raw_token or "").strip()))


def _derive_fernet(secret_material: str) -> Fernet:
    digest = hashlib.sha256(f"nexora-tg-token:{secret_material}".encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def _fernet() -> MultiFernet:
    """Support optional NEXORA_BOT_ENCRYPTION_KEYS rotation, SECRET_KEY, and SECRET_KEY_FALLBACKS."""
    fernets: list[Fernet] = []
    seen: set[str] = set()
    extra = os.environ.get("NEXORA_BOT_ENCRYPTION_KEYS", "").strip()
    if extra:
        for item in extra.split(","):
            piece = item.strip()
            if piece and piece not in seen:
                seen.add(piece)
                fernets.append(_derive_fernet(piece))
    for secret in [settings.SECRET_KEY, *(getattr(settings, "SECRET_KEY_FALLBACKS", None) or [])]:
        piece = str(secret or "").strip()
        if piece and piece not in seen:
            seen.add(piece)
            fernets.append(_derive_fernet(piece))
    return MultiFernet(fernets)


def encrypt_token(raw_token: str) -> str:
    clean = raw_token.strip()
    if not clean:
        return ""
    return _fernet().encrypt(clean.encode("utf-8")).decode("ascii")


def decrypt_token(encrypted_token: str) -> str:
    if not encrypted_token:
        return ""
    try:
        return _fernet().decrypt(encrypted_token.encode("ascii")).decode("utf-8")
    except (InvalidToken, UnicodeEncodeError, UnicodeDecodeError, ValueError):
        logger.warning("Failed to decrypt Telegram bot token")
        return ""


def rotate_token(encrypted_token: str) -> str:
    """Re-encrypt an existing Fernet token under the current primary key."""
    if not encrypted_token:
        return ""
    try:
        return _fernet().rotate(encrypted_token.encode("ascii")).decode("ascii")
    except (InvalidToken, UnicodeEncodeError, ValueError):
        logger.warning("Failed to rotate Telegram bot token")
        return ""


def token_hint(raw_token: str) -> str:
    clean = raw_token.strip()
    if len(clean) <= 6:
        return "••••"
    return f"••••{clean[-4:]}"


def generate_webhook_secret() -> tuple[str, str]:
    """Return (plaintext_secret_returned_once, sha256_hash_stored_in_db)."""
    secret = secrets.token_urlsafe(32)
    return secret, hash_webhook_secret(secret)


def hash_webhook_secret(secret: str) -> str:
    return hashlib.sha256(secret.encode("utf-8")).hexdigest()


def verify_webhook_secret(presented: str, stored_hash: str) -> bool:
    if not presented or not stored_hash:
        return False
    return hmac.compare_digest(hash_webhook_secret(presented.strip()), stored_hash)


def _safe_retry_after(payload: Any) -> float | None:
    if not isinstance(payload, dict):
        return None
    params = payload.get("parameters")
    if not isinstance(params, dict):
        return None
    raw = params.get("retry_after")
    if raw is None or isinstance(raw, bool):
        return None
    try:
        val = float(raw)
    except (TypeError, ValueError):
        return None
    if 0 < val <= _MAX_RETRY_AFTER_SECONDS:
        return val
    return None


def _telegram_api_base() -> str:
    configured = str(getattr(settings, "TELEGRAM_API_BASE_URL", "") or "").strip().rstrip("/")
    if configured.startswith(("https://", "http://")):
        return configured
    return TELEGRAM_API_BASE


def _telegram_proxy() -> str | None:
    proxy = str(getattr(settings, "TELEGRAM_PROXY_URL", "") or "").strip()
    return proxy or None


def _post_bot(
    bot_token: str,
    method: str,
    payload: dict[str, Any] | None = None,
    *,
    transport: httpx.BaseTransport | None = None,
    retry_transient: bool = True,
    retry_on_429: bool = True,
    timeout: float | None = None,
) -> tuple[bool, Any, str]:
    eff_timeout = (
        float(timeout)
        if timeout is not None
        else float(getattr(settings, "TELEGRAM_TIMEOUT_SECONDS", 6.0) or 6.0)
    )
    eff_timeout = max(1.0, min(20.0, eff_timeout))
    httpx_timeout = httpx.Timeout(
        connect=min(4.0, eff_timeout), read=eff_timeout, write=eff_timeout, pool=4.0
    )
    attempts = 2 if (retry_transient or retry_on_429) else 1
    last_err = "خطای ارتباط با سرور تلگرام"
    base_url = _telegram_api_base()
    proxy_url = None if transport is not None else _telegram_proxy()
    client_kwargs: dict[str, Any] = {
        "base_url": base_url,
        "timeout": httpx_timeout,
        "transport": transport,
        "trust_env": False,
    }
    if proxy_url:
        client_kwargs["proxy"] = proxy_url
    for attempt in range(attempts):
        try:
            with httpx.Client(**client_kwargs) as client:
                resp = client.post(f"/bot{bot_token}/{method}", json=payload or {})
                try:
                    data = resp.json()
                except Exception:
                    data = None
                if resp.status_code == 200 and isinstance(data, dict) and data.get("ok") is True:
                    return True, data.get("result"), ""

                # Respect Telegram 429 retry_after (bounded) or transient 5xx (idempotent calls only)
                if attempt + 1 < attempts:
                    if resp.status_code == 429 and retry_on_429:
                        retry_after = _safe_retry_after(data)
                        if retry_after is not None:
                            time.sleep(retry_after)
                            continue
                    elif retry_transient and 500 <= resp.status_code < 600:
                        time.sleep(0.35)
                        continue

                desc = (
                    data.get("description") if isinstance(data, dict) else None
                ) or f"HTTP {resp.status_code}"
                return False, None, redact_bot_secrets(str(desc), bot_token)[:240]
        except httpx.TimeoutException:
            logger.warning("Telegram Bot API call %s timed out (attempt %d)", method, attempt + 1)
            last_err = (
                "پاسخ از سرور تلگرام دریافت نشد (زمان انتظار به پایان رسید؛ "
                "در صورت محدودیت شبکهٔ سرور، TELEGRAM_API_BASE_URL یا TELEGRAM_PROXY_URL را در .env تنظیم کنید)"
            )
            if retry_transient and attempt + 1 < attempts:
                time.sleep(0.25)
                continue
            break
        except httpx.ConnectError:
            logger.warning("Telegram Bot API call %s connect error (attempt %d)", method, attempt + 1)
            last_err = (
                "اتصال سرور به api.telegram.org برقرار نشد؛ "
                "در صورت قرار داشتن سرور در شبکهٔ محدود، TELEGRAM_API_BASE_URL یا TELEGRAM_PROXY_URL را در .env تنظیم کنید"
            )
            if retry_transient and attempt + 1 < attempts:
                time.sleep(0.25)
                continue
            break
        except Exception:
            # HTTP exceptions can contain /bot<TOKEN>/ URLs. Never return or log them.
            logger.warning("Telegram Bot API call %s failed (attempt %d)", method, attempt + 1)
            last_err = "خطای ارتباط با سرور تلگرام"
            if retry_transient and attempt + 1 < attempts:
                time.sleep(0.25)
                continue
            break
    return False, None, last_err


def get_me(
    bot_token: str,
    *,
    transport: httpx.BaseTransport | None = None,
    retry_transient: bool = True,
    timeout: float | None = None,
) -> tuple[bool, dict | None, str]:
    return _post_bot(
        bot_token, "getMe", transport=transport, retry_transient=retry_transient, timeout=timeout
    )


def get_webhook_ip() -> str:
    """Return optional validated public IPv4 override for Telegram setWebhook(ip_address=...)."""
    raw = str(
        getattr(settings, "TELEGRAM_WEBHOOK_IP", "") or os.environ.get("TELEGRAM_WEBHOOK_IP", "") or ""
    ).strip()
    if not raw:
        return ""
    try:
        ip = ipaddress.IPv4Address(raw)
    except ValueError:
        return ""
    if not ip.is_global or ip.is_private or ip.is_loopback or ip.is_reserved or ip.is_multicast:
        return ""
    return str(ip)


def set_webhook(
    bot_token: str,
    url: str,
    *,
    secret_token: str = "",
    ip_address: str | None = None,
    allowed_updates: list[str] | None = None,
    drop_pending_updates: bool = False,
    transport: httpx.BaseTransport | None = None,
    retry_transient: bool = True,
    timeout: float | None = None,
) -> tuple[bool, Any, str]:
    payload: dict[str, Any] = {
        "url": url,
        "allowed_updates": allowed_updates or ["message", "callback_query"],
        "drop_pending_updates": bool(drop_pending_updates),
    }
    if secret_token:
        payload["secret_token"] = secret_token
    resolved_ip = get_webhook_ip() if ip_address is None else str(ip_address or "").strip()
    if resolved_ip:
        payload["ip_address"] = resolved_ip
    return _post_bot(
        bot_token,
        "setWebhook",
        payload,
        transport=transport,
        retry_transient=retry_transient,
        timeout=timeout,
    )


def delete_webhook(
    bot_token: str,
    *,
    drop_pending_updates: bool = False,
    transport: httpx.BaseTransport | None = None,
) -> tuple[bool, Any, str]:
    return _post_bot(
        bot_token,
        "deleteWebhook",
        {"drop_pending_updates": bool(drop_pending_updates)},
        transport=transport,
    )


def get_webhook_info(
    bot_token: str,
    *,
    transport: httpx.BaseTransport | None = None,
) -> tuple[bool, dict | None, str]:
    return _post_bot(bot_token, "getWebhookInfo", transport=transport)


def set_my_commands(
    bot_token: str,
    commands: list[dict[str, str]],
    *,
    transport: httpx.BaseTransport | None = None,
) -> tuple[bool, Any, str]:
    return _post_bot(bot_token, "setMyCommands", {"commands": commands}, transport=transport)


def send_chat_action(
    bot_token: str,
    chat_id: int,
    action: str = "typing",
    *,
    transport: httpx.BaseTransport | None = None,
) -> tuple[bool, Any, str]:
    return _post_bot(
        bot_token,
        "sendChatAction",
        {"chat_id": chat_id, "action": action},
        transport=transport,
        retry_transient=False,
        timeout=4.0,
    )


def edit_message_reply_markup(
    bot_token: str,
    chat_id: int,
    message_id: int,
    reply_markup: dict[str, Any] | None = None,
    *,
    transport: httpx.BaseTransport | None = None,
) -> tuple[bool, Any, str]:
    payload: dict[str, Any] = {
        "chat_id": chat_id,
        "message_id": message_id,
        "reply_markup": reply_markup if reply_markup is not None else {"inline_keyboard": []},
    }
    return _post_bot(
        bot_token,
        "editMessageReplyMarkup",
        payload,
        transport=transport,
        retry_transient=False,
        timeout=5.0,
    )


def generate_pairing_code() -> tuple[str, str]:
    """Return (high-entropy one_time_code, sha256_hash) for Telegram operator binding."""
    # 64 bits of entropy + 5-attempt lockout on TelegramBot
    raw = secrets.token_hex(8).upper()
    code = f"NX-{raw[:4]}-{raw[4:8]}-{raw[8:12]}-{raw[12:16]}"
    return code, hash_webhook_secret(code)


def verify_pairing_code(presented: str, stored_hash: str) -> bool:
    if not presented or not stored_hash:
        return False
    return hmac.compare_digest(hash_webhook_secret(presented.strip().upper()), stored_hash)


def build_qr_png(content: str, *, scale: int = 8) -> bytes:
    """Render standard ISO-18004 QR PNG bytes using segno without Pillow."""
    qr = segno.make(content, error="M")
    buf = io.BytesIO()
    qr.save(buf, kind="png", scale=scale, border=2)
    return buf.getvalue()


def build_qr_svg_data_uri(content: str) -> str:
    """Render SVG QR as base64 data URI safe for <img> rendering."""
    qr = segno.make(content, error="M")
    buf = io.BytesIO()
    qr.save(buf, kind="svg", xmldecl=False, scale=5, border=2)
    encoded = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/svg+xml;base64,{encoded}"


def _chunk_message_text(text: str, limit: int = _MAX_MESSAGE_CHARS) -> list[str]:
    if len(text) <= limit:
        return [text]
    chunks: list[str] = []
    remaining = text
    while remaining:
        if len(remaining) <= limit:
            chunks.append(remaining)
            break
        split_at = remaining.rfind("\n", 0, limit)
        if split_at < limit // 2:
            split_at = limit
        chunks.append(remaining[:split_at].rstrip())
        remaining = remaining[split_at:].lstrip("\n")
    return [c for c in chunks if c]


def send_message(
    bot_token: str,
    chat_id: int,
    text: str,
    *,
    reply_markup: dict[str, Any] | None = None,
    parse_mode: str | None = None,
    disable_web_page_preview: bool = True,
    transport: httpx.BaseTransport | None = None,
) -> tuple[bool, dict | None, str]:
    chunks = _chunk_message_text(str(text or ""))
    if not chunks:
        return True, None, ""
    last_result: dict | None = None
    for idx, chunk in enumerate(chunks):
        payload: dict[str, Any] = {
            "chat_id": chat_id,
            "text": chunk,
            "disable_web_page_preview": disable_web_page_preview,
        }
        if parse_mode:
            payload["parse_mode"] = parse_mode
        if reply_markup is not None and idx == len(chunks) - 1:
            payload["reply_markup"] = reply_markup
        ok, res, err = _post_bot(
            bot_token,
            "sendMessage",
            payload,
            transport=transport,
            retry_transient=False,
            retry_on_429=True,
            timeout=5.0,
        )
        if not ok:
            return False, None, err
        last_result = res
    return True, last_result, ""


def edit_message_text(
    bot_token: str,
    chat_id: int,
    message_id: int,
    text: str,
    *,
    reply_markup: dict[str, Any] | None = None,
    parse_mode: str | None = None,
    disable_web_page_preview: bool = True,
    transport: httpx.BaseTransport | None = None,
) -> tuple[bool, dict | None, str]:
    payload: dict[str, Any] = {
        "chat_id": chat_id,
        "message_id": message_id,
        "text": str(text or "")[:_MAX_MESSAGE_CHARS],
        "disable_web_page_preview": disable_web_page_preview,
    }
    if parse_mode:
        payload["parse_mode"] = parse_mode
    if reply_markup is not None:
        payload["reply_markup"] = reply_markup
    return _post_bot(
        bot_token,
        "editMessageText",
        payload,
        transport=transport,
        retry_transient=False,
        retry_on_429=True,
        timeout=5.0,
    )


def answer_callback_query(
    bot_token: str,
    callback_query_id: str,
    *,
    text: str = "",
    show_alert: bool = False,
    transport: httpx.BaseTransport | None = None,
) -> tuple[bool, dict | None, str]:
    payload: dict[str, Any] = {"callback_query_id": callback_query_id, "show_alert": show_alert}
    if text:
        payload["text"] = text[:180]
    return _post_bot(
        bot_token,
        "answerCallbackQuery",
        payload,
        transport=transport,
        retry_transient=False,
        timeout=5.0,
    )


def send_photo(
    bot_token: str,
    chat_id: int,
    photo_bytes: bytes,
    *,
    caption: str = "",
    filename: str = "qrcode.png",
    reply_markup: dict[str, Any] | None = None,
    parse_mode: str | None = None,
    transport: httpx.BaseTransport | None = None,
) -> tuple[bool, dict | None, str]:
    """Upload QR PNG bytes to Telegram sendPhoto via multipart/form-data."""
    data: dict[str, str] = {"chat_id": str(chat_id)}
    if caption:
        data["caption"] = caption[:_MAX_CAPTION_CHARS]
    if parse_mode:
        data["parse_mode"] = parse_mode
    if reply_markup is not None:
        data["reply_markup"] = json.dumps(reply_markup, ensure_ascii=False)
    attempts = 2
    last_err = "خطای ارتباط با سرور تلگرام"
    eff_timeout = max(4.0, min(20.0, float(getattr(settings, "TELEGRAM_TIMEOUT_SECONDS", 6.0) or 6.0)))
    httpx_timeout = httpx.Timeout(
        connect=min(4.0, eff_timeout),
        read=max(8.0, eff_timeout),
        write=max(8.0, eff_timeout),
        pool=4.0,
    )
    base_url = _telegram_api_base()
    proxy_url = None if transport is not None else _telegram_proxy()
    client_kwargs: dict[str, Any] = {
        "base_url": base_url,
        "timeout": httpx_timeout,
        "transport": transport,
        "trust_env": False,
    }
    if proxy_url:
        client_kwargs["proxy"] = proxy_url
    for attempt in range(attempts):
        try:
            with httpx.Client(**client_kwargs) as client:
                resp = client.post(
                    f"/bot{bot_token}/sendPhoto",
                    data=data,
                    files={"photo": (filename, photo_bytes, "image/png")},
                )
                try:
                    payload = resp.json()
                except Exception:
                    payload = None
                if resp.status_code == 200 and isinstance(payload, dict) and payload.get("ok") is True:
                    return True, payload.get("result"), ""
                if attempt + 1 < attempts and resp.status_code == 429:
                    retry_after = _safe_retry_after(payload)
                    if retry_after is not None:
                        time.sleep(retry_after)
                        continue
                desc = (
                    payload.get("description") if isinstance(payload, dict) else None
                ) or f"HTTP {resp.status_code}"
                return False, None, redact_bot_secrets(str(desc), bot_token)[:240]
        except Exception:
            logger.warning("Telegram Bot API call sendPhoto failed (attempt %d)", attempt + 1)
            return False, None, "خطای ارتباط با سرور تلگرام"
    return False, None, last_err
