"""Telegram Bot API client, QR generator, and encrypted token custody.

Tokens are encrypted at rest with Fernet (derived from SECRET_KEY) and are
never exposed to frontend responses, audit logs, or unauthenticated endpoints.
"""

import base64
import hashlib
import hmac
import io
import logging
import secrets
from typing import Any

import httpx
import segno
from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings

logger = logging.getLogger(__name__)
TELEGRAM_API_BASE = "https://api.telegram.org"


def _fernet() -> Fernet:
    digest = hashlib.sha256(f"nexora-tg-token:{settings.SECRET_KEY}".encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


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
) -> tuple[bool, dict | None, str]:
    try:
        with httpx.Client(base_url=TELEGRAM_API_BASE, timeout=8.0, transport=transport) as client:
            resp = client.post(f"/bot{bot_token}/{method}", json=payload or {})
            data = resp.json()
            if resp.status_code == 200 and isinstance(data, dict) and data.get("ok") is True:
                return True, data.get("result"), ""
            desc = (data.get("description") if isinstance(data, dict) else None) or f"HTTP {resp.status_code}"
            return False, None, str(desc).replace(bot_token, "[redacted]")[:240]
    except Exception:
        # HTTP exceptions can contain /bot<TOKEN>/ URLs. Never return or log them.
        logger.warning("Telegram Bot API call %s failed", method)
        return False, None, "خطای ارتباط با سرور تلگرام"


def get_me(bot_token: str, *, transport: httpx.BaseTransport | None = None) -> tuple[bool, dict | None, str]:
    return _post_bot(bot_token, "getMe", transport=transport)


def generate_pairing_code() -> tuple[str, str]:
    """Return (one_time_code, sha256_hash) for reseller Telegram operator binding."""
    code = f"NX-{secrets.token_hex(4).upper()}"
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


def send_message(
    bot_token: str,
    chat_id: int,
    text: str,
    *,
    reply_markup: dict[str, Any] | None = None,
    transport: httpx.BaseTransport | None = None,
) -> tuple[bool, dict | None, str]:
    payload: dict[str, Any] = {"chat_id": chat_id, "text": text}
    if reply_markup is not None:
        payload["reply_markup"] = reply_markup
    return _post_bot(bot_token, "sendMessage", payload, transport=transport)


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
    return _post_bot(bot_token, "answerCallbackQuery", payload, transport=transport)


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
    import json

    data: dict[str, str] = {"chat_id": str(chat_id)}
    if caption:
        data["caption"] = caption[:1000]
    if reply_markup is not None:
        data["reply_markup"] = json.dumps(reply_markup, ensure_ascii=False)
    try:
        with httpx.Client(base_url=TELEGRAM_API_BASE, timeout=10.0, transport=transport) as client:
            resp = client.post(
                f"/bot{bot_token}/sendPhoto",
                data=data,
                files={"photo": (filename, photo_bytes, "image/png")},
            )
            payload = resp.json()
            if resp.status_code == 200 and isinstance(payload, dict) and payload.get("ok") is True:
                return True, payload.get("result"), ""
            desc = (
                payload.get("description") if isinstance(payload, dict) else None
            ) or f"HTTP {resp.status_code}"
            return False, None, str(desc).replace(bot_token, "[redacted]")[:240]
    except Exception:
        logger.warning("Telegram Bot API call sendPhoto failed")
        return False, None, "خطای ارتباط با سرور تلگرام"
