"""Telegram Bot API client, QR generator, and encrypted token custody.

Tokens are encrypted at rest with Fernet / MultiFernet and are never exposed to
frontend responses, audit logs, error strings, or unauthenticated endpoints.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import io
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
_MAX_RETRY_AFTER_SECONDS = 5.0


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
    """Support optional NEXORA_BOT_ENCRYPTION_KEYS rotation plus SECRET_KEY compatibility."""
    fernets: list[Fernet] = []
    extra = os.environ.get("NEXORA_BOT_ENCRYPTION_KEYS", "").strip()
    if extra:
        for item in extra.split(","):
            piece = item.strip()
            if piece:
                fernets.append(_derive_fernet(piece))
    fernets.append(_derive_fernet(settings.SECRET_KEY))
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
    except InvalidToken:
        logger.warning("Failed to decrypt Telegram bot token")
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


def _post_bot(
    bot_token: str,
    method: str,
    payload: dict[str, Any] | None = None,
    *,
    transport: httpx.BaseTransport | None = None,
    retry_transient: bool = True,
    timeout: float = 8.0,
) -> tuple[bool, Any, str]:
    attempts = 2 if retry_transient else 1
    last_err = "خطای ارتباط با سرور تلگرام"
    for attempt in range(attempts):
        try:
            with httpx.Client(base_url=TELEGRAM_API_BASE, timeout=timeout, transport=transport) as client:
                resp = client.post(f"/bot{bot_token}/{method}", json=payload or {})
                try:
                    data = resp.json()
                except Exception:
                    data = None
                if resp.status_code == 200 and isinstance(data, dict) and data.get("ok") is True:
                    return True, data.get("result"), ""

                # Respect Telegram 429 retry_after (bounded) or transient 5xx once
                if attempt + 1 < attempts:
                    if resp.status_code == 429 and isinstance(data, dict):
                        retry_after = float((data.get("parameters") or {}).get("retry_after") or 1.0)
                        if 0 < retry_after <= _MAX_RETRY_AFTER_SECONDS:
                            time.sleep(retry_after)
                            continue
                    elif 500 <= resp.status_code < 600:
                        time.sleep(0.35)
                        continue

                desc = (
                    data.get("description") if isinstance(data, dict) else None
                ) or f"HTTP {resp.status_code}"
                return False, None, redact_bot_secrets(str(desc), bot_token)[:240]
        except httpx.TimeoutException:
            logger.warning("Telegram Bot API call %s timed out (attempt %d)", method, attempt + 1)
            last_err = "پاسخ از سرور تلگرام دریافت نشد (زمان انتظار به پایان رسید)"
            if attempt + 1 < attempts:
                time.sleep(0.25)
                continue
        except Exception:
            # HTTP exceptions can contain /bot<TOKEN>/ URLs. Never return or log them.
            logger.warning("Telegram Bot API call %s failed (attempt %d)", method, attempt + 1)
            last_err = "خطای ارتباط با سرور تلگرام"
            if attempt + 1 < attempts:
                time.sleep(0.25)
                continue
    return False, None, last_err


def get_me(bot_token: str, *, transport: httpx.BaseTransport | None = None) -> tuple[bool, dict | None, str]:
    return _post_bot(bot_token, "getMe", transport=transport)


def set_webhook(
    bot_token: str,
    url: str,
    *,
    secret_token: str = "",
    allowed_updates: list[str] | None = None,
    drop_pending_updates: bool = False,
    transport: httpx.BaseTransport | None = None,
) -> tuple[bool, Any, str]:
    payload: dict[str, Any] = {
        "url": url,
        "allowed_updates": allowed_updates or ["message", "callback_query"],
        "drop_pending_updates": bool(drop_pending_updates),
    }
    if secret_token:
        payload["secret_token"] = secret_token
    return _post_bot(bot_token, "setWebhook", payload, transport=transport)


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
    transport: httpx.BaseTransport | None = None,
) -> tuple[bool, dict | None, str]:
    chunks = _chunk_message_text(str(text or ""))
    if not chunks:
        return True, None, ""
    last_result: dict | None = None
    for idx, chunk in enumerate(chunks):
        payload: dict[str, Any] = {"chat_id": chat_id, "text": chunk}
        if parse_mode:
            payload["parse_mode"] = parse_mode
        if reply_markup is not None and idx == len(chunks) - 1:
            payload["reply_markup"] = reply_markup
        ok, res, err = _post_bot(bot_token, "sendMessage", payload, transport=transport)
        if not ok:
            return False, None, err
        last_result = res
    return True, last_result, ""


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
    transport: httpx.BaseTransport | None = None,
) -> tuple[bool, dict | None, str]:
    """Upload QR PNG bytes to Telegram sendPhoto via multipart/form-data."""
    data: dict[str, str] = {"chat_id": str(chat_id)}
    if caption:
        data["caption"] = caption[:_MAX_CAPTION_CHARS]
    if reply_markup is not None:
        data["reply_markup"] = json.dumps(reply_markup, ensure_ascii=False)
    attempts = 2
    last_err = "خطای ارتباط با سرور تلگرام"
    for attempt in range(attempts):
        try:
            with httpx.Client(base_url=TELEGRAM_API_BASE, timeout=10.0, transport=transport) as client:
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
                if attempt + 1 < attempts:
                    if resp.status_code == 429 and isinstance(payload, dict):
                        retry_after = float((payload.get("parameters") or {}).get("retry_after") or 1.0)
                        if 0 < retry_after <= _MAX_RETRY_AFTER_SECONDS:
                            time.sleep(retry_after)
                            continue
                    elif 500 <= resp.status_code < 600:
                        time.sleep(0.35)
                        continue
                desc = (
                    payload.get("description") if isinstance(payload, dict) else None
                ) or f"HTTP {resp.status_code}"
                return False, None, redact_bot_secrets(str(desc), bot_token)[:240]
        except Exception:
            logger.warning("Telegram Bot API call sendPhoto failed (attempt %d)", attempt + 1)
            last_err = "خطای ارتباط با سرور تلگرام"
            if attempt + 1 < attempts:
                time.sleep(0.25)
                continue
    return False, None, last_err
