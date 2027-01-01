"""Interactive Telegram bot operational handlers for Nexora resellers and customers.

All financial, customer, plan, and provisioning logic delegates strictly to
core.services and core.connectix using the reseller's tenant boundary.
No secrets are stored in state or returned to chat messages.
"""

from __future__ import annotations

import logging
import math
import re
import secrets
import uuid
from datetime import timedelta

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework.exceptions import APIException

from . import connectix as cx
from . import sub_proxy
from . import telegram as tg
from .db import tenant_context
from .models import (
    Customer,
    PlanRule,
    PurchaseOrder,
    Reseller,
    TelegramBot,
    TelegramConversationState,
    TelegramUpdateLog,
    User,
)
from .policy import PERMISSIONS

logger = logging.getLogger(__name__)

_INT64_MIN = -(1 << 63)
_INT64_MAX = (1 << 63) - 1
_STATE_TTL = timedelta(minutes=15)
_MAX_PAIRING_ATTEMPTS = 5
_VPN_PASSWORD_RE = re.compile(r"^[A-Za-z0-9]{5,8}$")
_PERSIAN_DIGIT_MAP = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")

ORDER_STATUS_FA = {
    PurchaseOrder.Status.RESERVED: "رزروشده",
    PurchaseOrder.Status.DISPATCHING: "در حال ارسال",
    PurchaseOrder.Status.SUCCEEDED: "تکمیل‌شده",
    PurchaseOrder.Status.FAILED: "ناموفق",
    PurchaseOrder.Status.UNKNOWN: "نیازمند بررسی دستی",
}

PERMISSION_FA = PERMISSIONS

STANDARD_MENU_CALLBACKS = {
    "account": "nx:account",
    "wallet": "nx:wallet",
    "plans": "nx:plans:1",
    "buy": "nx:buy:1",
    "customers": "nx:customers:1",
    "search": "nx:search",
    "orders": "nx:orders:1",
    "support": "nx:support",
}


def _is_int64(value) -> bool:
    return type(value) is int and _INT64_MIN <= value <= _INT64_MAX


def _parse_uuid(raw) -> str | None:
    try:
        return str(uuid.UUID(str(raw or "").strip()))
    except (ValueError, TypeError, AttributeError):
        return None


def _parse_page(raw, *, max_page: int = 1000) -> int:
    try:
        val = int(str(raw or "1").strip())
    except (ValueError, TypeError):
        return 1
    return max(1, min(max_page, val))


def _normalize_digits(raw: str) -> str:
    return str(raw or "").translate(_PERSIAN_DIGIT_MAP)


def _format_api_error(exc: APIException) -> str:
    """Recursively extract readable Persian message(s) from DRF APIException.detail."""

    def _walk(detail) -> list[str]:
        if detail is None:
            return []
        if isinstance(detail, str):
            return [detail.strip()] if detail.strip() else []
        if isinstance(detail, dict):
            if "message_fa" in detail and isinstance(detail["message_fa"], str):
                return [detail["message_fa"].strip()]
            out: list[str] = []
            for v in detail.values():
                out.extend(_walk(v))
            return out
        if isinstance(detail, (list, tuple)):
            out = []
            for item in detail:
                out.extend(_walk(item))
            return out
        txt = str(detail).strip()
        return [txt] if txt else []

    messages = _walk(getattr(exc, "detail", None))
    unique: list[str] = []
    for m in messages:
        if m not in unique:
            unique.append(m)
    return " — ".join(unique)[:300] or "درخواست قابل انجام نیست."


def _pair_buttons(buttons: list[dict]) -> list[list[dict]]:
    return [buttons[i : i + 2] for i in range(0, len(buttons), 2)]


def _custom_keyboard_rows(cfg: dict) -> list[list[dict]]:
    custom_btns: list[dict] = []
    for btn in cfg.get("custom_buttons") or []:
        if btn.get("type") == "url":
            custom_btns.append({"text": btn["label"], "url": btn["value"]})
        elif btn.get("type") == "text":
            custom_btns.append({"text": btn["label"], "callback_data": f"nx:custom:{btn['id']}"})
    rows = _pair_buttons(custom_btns)
    channel_url = str(cfg.get("channel_url") or "").strip()
    if channel_url:
        rows.append([{"text": "📢 کانال اطلاع‌رسانی", "url": channel_url}])
    return rows


def _reseller_main_keyboard(bot: TelegramBot | None = None) -> dict:
    from . import services

    cfg = services.normalize_bot_ui_config(bot.ui_config if bot is not None else None)
    std_btns = [
        {"text": item["label"], "callback_data": STANDARD_MENU_CALLBACKS[item["key"]]}
        for item in cfg["menu_buttons"]
        if item.get("enabled", True) and item.get("key") in STANDARD_MENU_CALLBACKS
    ]
    rows = _pair_buttons(std_btns)
    rows.extend(_custom_keyboard_rows(cfg))
    return {"inline_keyboard": rows}


def _cancel_keyboard() -> dict:
    return {"inline_keyboard": [[{"text": "❌ انصراف و بازگشت به منو", "callback_data": "nx:cancel"}]]}


def _find_custom_button_text(bot: TelegramBot, btn_id: str) -> str | None:
    from . import services

    cfg = services.normalize_bot_ui_config(bot.ui_config)
    for btn in cfg.get("custom_buttons") or []:
        if btn.get("id") == btn_id and btn.get("type") == "text":
            return str(btn.get("value") or "")
    return None


def _format_traffic(amount) -> str:
    if amount in (None, "Unlimited"):
        return "نامحدود"
    return f"{amount} گیگابایت"


def _format_customer_summary(cust: Customer, details: dict | None) -> tuple[str, dict]:
    lines = [f"👤 مشتری: {cust.name}"]
    if cust.connectix_username:
        lines.append(f"نام کاربری سرویس: {cust.connectix_username}")
    if cust.telegram_id:
        lines.append(f"شناسهٔ تلگرام: {cust.telegram_id}")

    buttons: list[list[dict]] = []
    if details:
        active = bool(details.get("is_active")) and not bool(details.get("is_expired"))
        status_txt = "فعال ✅" if active else ("منقضی ⛔" if details.get("is_expired") else "غیرفعال ⏸️")
        lines.append(f"وضعیت سرویس: {status_txt}")
        plan = details.get("active_plan")
        if plan:
            used = round(float(plan.get("used_traffic") or 0), 2)
            total = plan.get("traffic_amount")
            remaining = (
                "نامحدود"
                if total in (None, "Unlimited")
                else f"{max(0.0, round(float(total) - used, 2))} گیگابایت"
            )
            lines.append(f"طرح فعلی: {plan.get('title')}")
            lines.append(f"مصرف: {used} گیگابایت از {_format_traffic(total)}")
            lines.append(f"حجم باقیمانده: {remaining}")
        else:
            lines.append("طرح فعلی: بدون طرح فعال")
        if details.get("expire_date"):
            lines.append(f"انقضا: {str(details['expire_date'])[:10]}")
        lines.append("وضعیت اتصال لحظه‌ای: در سرویس مرکزی ارائه نشده")

        if details.get("subscription_link"):
            buttons.append(
                [
                    {"text": "🔗 دریافت لینک اشتراک", "callback_data": f"nx:link:{cust.id}"},
                    {"text": "📱 کد QR اتصال", "callback_data": f"nx:qr:{cust.id}"},
                ]
            )
        buttons.append(
            [
                {"text": "🔄 تمدید / افزودن طرح", "callback_data": f"nx:renew:{cust.id}"},
                {
                    "text": "⏸️ غیرفعال‌سازی" if details.get("is_active") else "▶️ فعال‌سازی",
                    "callback_data": f"nx:toggle:{cust.id}:{'0' if details.get('is_active') else '1'}",
                },
            ]
        )
    elif cust.connectix_client_id:
        lines.append("دریافت اطلاعات زندهٔ سرویس موقتاً ممکن نشد.")
        buttons.append([{"text": "🔄 تمدید / افزودن طرح", "callback_data": f"nx:renew:{cust.id}"}])
    else:
        lines.append("وضعیت سرویس: هنوز به اشتراک متصل نشده است.")
    buttons.append([{"text": "👥 بازگشت به مشتریان", "callback_data": "nx:customers:1"}])
    buttons.append([{"text": "🏠 منوی اصلی", "callback_data": "nx:menu"}])
    return "\n".join(lines), {"inline_keyboard": buttons}


def _send_qr_for_link(
    raw_token: str,
    bot: TelegramBot,
    chat_id: int,
    label: str,
    sub_link: str,
    markup: dict | None = None,
    *,
    include_link: bool = True,
):
    if not sub_link:
        _send_and_track(raw_token, bot, chat_id, "لینک اشتراک برای این مشتری یافت نشد.", markup=markup)
        return True, ""
    safe_label = str(label or "اشتراک")[:80]
    png_bytes = tg.build_qr_png(sub_link)
    full_caption = (
        f"کد QR اشتراک {safe_label}\n\nلینک اتصال:\n{sub_link}"
        if include_link
        else f"کد QR اشتراک {safe_label}"
    )
    # Telegram photo captions cap at 1024 chars: never chop sub_link mid-URL!
    split_link = include_link and len(full_caption) > 1000
    photo_caption = f"کد QR اشتراک {safe_label}" if split_link else full_caption
    photo_markup = None if split_link else markup

    ok, _, err = tg.send_photo(
        raw_token,
        chat_id,
        png_bytes,
        caption=photo_caption,
        reply_markup=photo_markup,
    )
    if ok:
        if bot.last_error:
            TelegramBot.objects.using("control").filter(pk=bot.id).update(last_error="")
            bot.last_error = ""
        if split_link:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                f"🔗 لینک اتصال «{safe_label}»:\n{sub_link}",
                markup=markup,
            )
        return True, ""
    # Fallback cleanly to text link if photo delivery fails/is mocked
    _send_and_track(raw_token, bot, chat_id, full_caption, markup=markup)
    return ok, err


def _set_state(bot: TelegramBot, chat_id: int, step: str, payload: dict | None = None):
    TelegramConversationState.objects.using("control").update_or_create(
        bot=bot,
        chat_id=chat_id,
        defaults={
            "reseller": bot.reseller,
            "step": step,
            "payload": payload or {},
        },
    )


def _clear_state(bot: TelegramBot, chat_id: int):
    TelegramConversationState.objects.using("control").filter(bot=bot, chat_id=chat_id).delete()


def _load_active_state(bot: TelegramBot, chat_id: int) -> TelegramConversationState | None:
    state = TelegramConversationState.objects.using("control").filter(bot=bot, chat_id=chat_id).first()
    if not state:
        return None
    if state.updated_at and (timezone.now() - state.updated_at) > _STATE_TTL:
        _clear_state(bot, chat_id)
        return None
    return state


def _claim_state_atomic(
    bot: TelegramBot, chat_id: int, expected_step: str, expected_nonce: str | None = None
) -> dict | None:
    """Atomically lock, validate TTL/step/nonce, and delete conversation state to prevent double-spend."""
    with transaction.atomic(using="control"):
        state = (
            TelegramConversationState.objects.using("control")
            .select_for_update()
            .filter(bot=bot, chat_id=chat_id)
            .first()
        )
        if not state or state.step != expected_step:
            return None
        if state.updated_at and (timezone.now() - state.updated_at) > _STATE_TTL:
            state.delete(using="control")
            return None
        payload = dict(state.payload or {})
        if expected_nonce is not None and str(payload.get("nonce") or "") != expected_nonce:
            return None
        state.delete(using="control")
        return payload


def _is_user_level_telegram_error(err: str) -> bool:
    low = str(err or "").lower()
    return any(
        needle in low
        for needle in (
            "bot was blocked by the user",
            "user is deactivated",
            "chat not found",
            "message is not modified",
            "query is too old",
        )
    )


def _send_and_track(raw_token: str, bot: TelegramBot, chat_id: int, text: str, markup: dict | None = None):
    try:
        if markup is not None:
            ok, _, err = tg.send_message(raw_token, chat_id, text, reply_markup=markup)
        else:
            ok, _, err = tg.send_message(raw_token, chat_id, text)
    except TypeError:
        # Backward compatibility with lightweight 3-arg test stubs
        ok, _, err = tg.send_message(raw_token, chat_id, text)
    if ok:
        if bot.last_error:
            TelegramBot.objects.using("control").filter(pk=bot.id).update(last_error="")
            bot.last_error = ""
    elif err and not _is_user_level_telegram_error(err):
        clean_err = err[:255]
        TelegramBot.objects.using("control").filter(pk=bot.id).update(last_error=clean_err)
        bot.last_error = clean_err


def _operator_plans_catalog(services, reseller: Reseller) -> list[dict]:
    """Return plan catalog tailored for regular resellers vs Direct Admin."""
    if not getattr(reseller, "is_direct_admin", False):
        return services.get_reseller_plans_catalog(reseller.id, using="control")

    raw_plans = cx.get_enabled_plans()
    if not raw_plans:
        return []
    rules = {str(r.plan_id): r for r in PlanRule.objects.using("control").all()}
    out: list[dict] = []
    for p in raw_plans:
        pid = str(p.get("id") or "")
        if not pid:
            continue
        rule = rules.get(pid)
        if rule and not rule.enabled:
            continue
        sell_price = cx._as_int(p.get("sell_price"))
        net_profit = cx._as_int(p.get("net_profit"))
        upstream_cost = max(0, sell_price - net_profit)
        wholesale = (
            int(rule.default_wholesale_price_toman)
            if (rule and rule.default_wholesale_price_toman is not None)
            else upstream_cost
        )
        out.append(
            {
                "id": pid,
                "title": (rule.custom_title if rule and rule.custom_title else None) or p.get("title") or pid,
                "traffic_amount": p.get("traffic_amount"),
                "full_period_text": p.get("full_period_text") or "",
                "reseller_price_toman": wholesale,
                "retail_price_toman": sell_price,
                "upstream_cost_toman": upstream_cost,
            }
        )
    return out


def _format_customer_status_reply(cust: Customer, details: dict) -> str:
    active = bool(details.get("is_active")) and not bool(details.get("is_expired"))
    status_fa = "فعال ✅" if active else ("منقضی ⛔" if details.get("is_expired") else "غیرفعال ⏸️")
    lines = [
        f"اشتراک شما: {details.get('username') or cust.connectix_username or cust.name}",
        f"وضعیت: {status_fa}",
    ]
    plan = details.get("active_plan")
    if plan:
        used = round(float(plan.get("used_traffic") or 0), 2)
        total = plan.get("traffic_amount")
        remaining = (
            "نامحدود"
            if total in (None, "Unlimited")
            else f"{max(0.0, round(float(total) - used, 2))} گیگابایت"
        )
        lines.append(f"طرح فعلی: {plan.get('title')} (مصرف: {used:.1f} گیگابایت)")
        lines.append(f"حجم کل: {_format_traffic(total)} | باقیمانده: {remaining}")
    else:
        lines.append("طرح فعالی ثبت نشده است.")
    if details.get("expire_date"):
        lines.append(f"تاریخ انقضا: {str(details['expire_date'])[:10]}")
    return "\n".join(lines)


def _persist_connectix_username(order: PurchaseOrder, details: dict | None) -> None:
    if not order.customer_id or not isinstance(details, dict):
        return
    uname = str(details.get("username") or "").strip()[:150]
    if uname:
        Customer.objects.using("control").filter(pk=order.customer_id).update(connectix_username=uname)


def _deliver_order_credentials(
    *,
    raw_token: str,
    bot: TelegramBot,
    chat_id: int,
    cfg: dict,
    order: PurchaseOrder,
    cust_name: str,
    upstream_data: dict | None,
    is_direct_admin: bool,
    is_renewal: bool,
) -> None:
    show_qr = bool(cfg.get("show_qr_on_delivery", True))
    show_link = bool(cfg.get("show_link_on_delivery", True))

    details = cx.show_client(str(order.connectix_client_id)) if order.connectix_client_id else None
    _persist_connectix_username(order, details)

    raw_sub_link = str((details or {}).get("subscription_link") or "").strip()
    sub_link = (
        sub_proxy.resolve_public_subscription_link(order.customer, raw_sub_link)
        if (raw_sub_link and order.customer)
        else raw_sub_link
    )

    if is_direct_admin or order.amount_toman == 0:
        cost_line = (
            f"هزینهٔ مستقیم سرور مرکزی: {order.wholesale_price_toman:,} تومان | "
            f"سود: {order.profit_toman:,} تومان"
        )
    else:
        cost_line = f"کسر از کیف پول: {order.amount_toman:,} تومان | سود: {order.profit_toman:,} تومان"

    if is_renewal:
        summary = f"✅ تمدید/افزودن طرح «{order.plan_title}» انجام شد.\n{cost_line}"
    else:
        summary = f"✅ اشتراک «{order.plan_title}» برای «{cust_name}» ساخته شد.\n{cost_line}"

    # Avoid leaking raw upstream text_to_copy when a white-label public link exists
    creds = (upstream_data or {}).get("text_to_copy") or ""
    if creds and show_link and not sub_link:
        summary += f"\n\n{creds}"

    nav_rows: list[list[dict]] = []
    if order.customer_id:
        nav_rows.append([{"text": "👤 نمایش مشتری", "callback_data": f"nx:cust:{order.customer_id}"}])
    nav_rows.append([{"text": "🏠 منوی اصلی", "callback_data": "nx:menu"}])
    nav_markup = {"inline_keyboard": nav_rows}

    if sub_link and (show_qr or show_link):
        _send_and_track(raw_token, bot, chat_id, summary)
        if show_qr:
            _send_qr_for_link(
                raw_token,
                bot,
                chat_id,
                cust_name,
                sub_link,
                markup=nav_markup,
                include_link=show_link,
            )
        elif show_link:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                f"🔗 لینک اشتراک «{cust_name}»:\n{sub_link}",
                markup=nav_markup,
            )
    else:
        _send_and_track(raw_token, bot, chat_id, summary, markup=nav_markup)


def handle_webhook_update(bot_id, secret_header, payload):
    from . import services

    bot = TelegramBot.objects.using("control").select_related("reseller").filter(pk=bot_id).first()
    # Authenticate secret BEFORE revealing whether bot exists or is active/disabled
    if not bot or not tg.verify_webhook_secret(secret_header, bot.webhook_secret_hash):
        return 403, {"ok": False}
    if (
        bot.status != TelegramBot.Status.ACTIVE
        or bot.reseller.status != Reseller.Status.ACTIVE
        or not bot.encrypted_token
    ):
        return 404, {"ok": False}

    if not isinstance(payload, dict):
        return 400, {"ok": False}

    update_id = payload.get("update_id")
    if not _is_int64(update_id):
        return 400, {"ok": False}

    callback_query = payload.get("callback_query")
    # Intentionally ignore edited_message so typo edits never trigger stateful/financial actions
    raw_message = payload.get("message")
    message = raw_message if isinstance(raw_message, dict) else {}
    cb_message_id: int | None = None

    if isinstance(callback_query, dict):
        cb_msg = callback_query.get("message")
        cb_msg = cb_msg if isinstance(cb_msg, dict) else {}
        cb_chat = cb_msg.get("chat")
        cb_chat = cb_chat if isinstance(cb_chat, dict) else {}
        cb_from = callback_query.get("from")
        cb_from = cb_from if isinstance(cb_from, dict) else {}
        chat_id = cb_chat.get("id")
        from_id = cb_from.get("id")
        raw_mid = cb_msg.get("message_id")
        cb_message_id = raw_mid if _is_int64(raw_mid) else None
        callback_data = str(callback_query.get("data") or "")[:128]
        callback_id = str(callback_query.get("id") or "")[:128]
        text = ""
        command = callback_data.split(":")[0] if callback_data else "callback"
    else:
        msg_chat = message.get("chat")
        msg_chat = msg_chat if isinstance(msg_chat, dict) else {}
        msg_from = message.get("from")
        msg_from = msg_from if isinstance(msg_from, dict) else {}
        chat_id = msg_chat.get("id")
        from_id = msg_from.get("id")
        callback_data = ""
        callback_id = ""
        text = str(message.get("text") or "").strip()
        command = text.split()[0].split("@")[0].lower() if text.startswith("/") else ""

    safe_chat_id = chat_id if _is_int64(chat_id) else None
    try:
        with transaction.atomic(using="control"):
            TelegramUpdateLog.objects.using("control").create(
                bot=bot,
                reseller=bot.reseller,
                update_id=update_id,
                chat_id=safe_chat_id,
                command=command[:64],
            )
    except IntegrityError:
        return 200, {"ok": True, "duplicate": True}

    if not _is_int64(chat_id):
        return 200, {"ok": True}

    # Subscription links, pairing codes and wholesale balances belong only in
    # the sender's private conversation, never a group or forwarded channel.
    if not _is_int64(from_id) or chat_id != from_id or chat_id <= 0:
        return 200, {"ok": True, "ignored": "private_chat_required"}

    raw_token = tg.decrypt_token(bot.encrypted_token)
    if not raw_token:
        TelegramBot.objects.using("control").filter(pk=bot.id).update(
            status=TelegramBot.Status.ERROR,
            last_error="رمزگشایی توکن ربات ناموفق بود؛ لطفاً توکن را مجدداً ثبت کنید.",
        )
        return 200, {"ok": False}

    try:
        if callback_id:
            tg.answer_callback_query(raw_token, callback_id)

        # One-time operator pairing (/link NX-...) with atomic lock + lockout + audit
        if command == "/link":
            parts = text.split(maxsplit=1)
            code = parts[1].strip() if len(parts) > 1 else ""
            paired = False
            locked_out = False
            missing_actor = False
            prev_owner = None
            with transaction.atomic(using="control"):
                locked_bot = TelegramBot.objects.using("control").select_for_update().get(pk=bot.id)
                has_active_code = bool(
                    locked_bot.pairing_code_hash
                    and locked_bot.pairing_code_expires_at
                    and locked_bot.pairing_code_expires_at > timezone.now()
                )
                if has_active_code and tg.verify_pairing_code(code, locked_bot.pairing_code_hash):
                    audit_actor = (
                        User.objects.using("control")
                        .filter(is_superuser=True, is_active=True)
                        .order_by("date_joined")
                        .first()
                        if getattr(locked_bot.reseller, "is_direct_admin", False)
                        else User.objects.using("control")
                        .filter(reseller=locked_bot.reseller, is_active=True)
                        .order_by("date_joined")
                        .first()
                    )
                    if audit_actor is None:
                        missing_actor = True
                    else:
                        prev_owner = locked_bot.owner_telegram_id
                        locked_bot.owner_telegram_id = from_id
                        locked_bot.pairing_code_hash = ""
                        locked_bot.pairing_code_expires_at = None
                        locked_bot.pairing_failed_attempts = 0
                        locked_bot.save(
                            using="control",
                            update_fields=[
                                "owner_telegram_id",
                                "pairing_code_hash",
                                "pairing_code_expires_at",
                                "pairing_failed_attempts",
                                "updated_at",
                            ],
                        )
                        TelegramConversationState.objects.using("control").filter(bot=locked_bot).delete()
                        bot.owner_telegram_id = from_id
                        paired = True
                        services.audit(
                            audit_actor,
                            locked_bot.reseller,
                            "bot.owner_paired",
                            fields=["owner_telegram_id"],
                            using="control",
                        )
                elif has_active_code:
                    attempts = int(locked_bot.pairing_failed_attempts or 0) + 1
                    locked_bot.pairing_failed_attempts = attempts
                    update_fields = ["pairing_failed_attempts", "updated_at"]
                    if attempts >= _MAX_PAIRING_ATTEMPTS:
                        locked_bot.pairing_code_hash = ""
                        locked_bot.pairing_code_expires_at = None
                        update_fields.extend(["pairing_code_hash", "pairing_code_expires_at"])
                        locked_out = True
                    locked_bot.save(using="control", update_fields=update_fields)

            if missing_actor:
                _send_and_track(
                    raw_token,
                    bot,
                    chat_id,
                    "حساب کاربری فعالی برای این نمایندگی وجود ندارد؛ اتصال ممکن نیست.",
                )
                return 200, {"ok": True}

            if paired:
                if prev_owner and prev_owner != from_id:
                    _send_and_track(
                        raw_token,
                        bot,
                        prev_owner,
                        "⚠️ هشدار امنیتی: حساب تلگرام مدیر این ربات با یک کد اتصال جدید تغییر کرد.",
                    )
                _send_and_track(
                    raw_token,
                    bot,
                    chat_id,
                    f"حساب تلگرام شما به‌عنوان مدیر نمایندگی «{bot.reseller.name}» تأیید و متصل شد.\n"
                    "از منوی زیر می‌توانید همهٔ عملیات نمایندگی را انجام دهید:",
                    markup=_reseller_main_keyboard(bot),
                )
                return 200, {"ok": True}

            err_msg = (
                "به‌دلیل تلاش‌های ناموفق متعدد، این کد اتصال باطل شد. لطفاً کد جدید از پنل دریافت کنید."
                if locked_out
                else "کد اتصال نامعتبر یا منقضی شده است. کد جدید را از پنل نکسورا دریافت کنید."
            )
            _send_and_track(raw_token, bot, chat_id, err_msg)
            return 200, {"ok": True}

        is_operator = bool(bot.owner_telegram_id and from_id == bot.owner_telegram_id)
        if is_operator:
            _handle_operator_interaction(
                services=services,
                bot=bot,
                raw_token=raw_token,
                chat_id=chat_id,
                update_id=update_id,
                text=text,
                command=command,
                callback_data=callback_data,
                cb_message_id=cb_message_id,
            )
            return 200, {"ok": True}

        _handle_customer_interaction(
            services=services,
            bot=bot,
            raw_token=raw_token,
            chat_id=chat_id,
            from_id=from_id,
            command=command,
            callback_data=callback_data,
        )
        return 200, {"ok": True}
    except Exception:
        logger.exception("Unhandled error in Telegram webhook for bot %s", bot.id)
        try:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "⚠️ خطای موقتی در پردازش درخواست رخ داد. لطفاً لحظاتی بعد دوباره تلاش کنید.",
            )
        except Exception:
            pass
        return 200, {"ok": True}


def _handle_customer_interaction(
    *,
    services,
    bot: TelegramBot,
    raw_token: str,
    chat_id: int,
    from_id: int,
    command: str,
    callback_data: str,
):
    cfg = services.normalize_bot_ui_config(bot.ui_config)
    cust_rows = [
        [{"text": "🏷️ مشاهدهٔ طرح‌ها", "callback_data": "pub:plans:1"}],
        [{"text": "📊 وضعیت اشتراک من", "callback_data": "pub:status"}],
        [{"text": "🆘 پشتیبانی", "callback_data": "pub:support"}],
    ]
    cust_rows.extend(_custom_keyboard_rows(cfg))
    markup = {"inline_keyboard": cust_rows}

    def _active_customer_subs(target_id: str | None = None) -> list[Customer]:
        with tenant_context(bot.reseller_id):
            qs = Customer.objects.filter(
                reseller_id=bot.reseller_id,
                telegram_id=str(from_id),
                connectix_client_id__isnull=False,
                status=Customer.Status.ACTIVE,
            ).order_by("-created_at")
            if target_id:
                qs = qs.filter(pk=target_id)
            return list(qs[:10])

    if callback_data == "nx:myqr" or callback_data.startswith("pub:myqr:"):
        target_cid = (
            _parse_uuid(callback_data.split(":", 2)[2]) if callback_data.startswith("pub:myqr:") else None
        )
        if callback_data.startswith("pub:myqr:") and not target_cid:
            _send_and_track(raw_token, bot, chat_id, "شناسهٔ اشتراک نامعتبر است.", markup=markup)
            return
        subs = _active_customer_subs(target_cid)
        cust = subs[0] if subs else None
        details = cx.show_client(str(cust.connectix_client_id)) if cust else None
        if cust and details and details.get("subscription_link"):
            public_link = sub_proxy.resolve_public_subscription_link(cust, details["subscription_link"])
            _send_qr_for_link(
                raw_token,
                bot,
                chat_id,
                details.get("username") or cust.name,
                public_link,
                markup=markup,
            )
        else:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "لینک اشتراک فعال برای حساب تلگرام شما یافت نشد.",
                markup=markup,
            )
        return

    if callback_data.startswith("pub:sub:"):
        target_cid = _parse_uuid(callback_data.split(":", 2)[2])
        if not target_cid:
            _send_and_track(raw_token, bot, chat_id, "شناسهٔ اشتراک نامعتبر است.", markup=markup)
            return
        subs = _active_customer_subs(target_cid)
        cust = subs[0] if subs else None
        if not cust:
            _send_and_track(raw_token, bot, chat_id, "اشتراک فعال یافت نشد.", markup=markup)
            return
        details = cx.show_client(str(cust.connectix_client_id))
        if not details:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "دریافت وضعیت اشتراک موقتاً با خطا روبه‌رو شد؛ لحظاتی بعد دوباره تلاش کنید.",
                markup=markup,
            )
            return
        reply = _format_customer_status_reply(cust, details)
        rows: list[list[dict]] = []
        if details.get("subscription_link"):
            rows.append([{"text": "📱 دریافت کد QR و لینک اتصال", "callback_data": f"pub:myqr:{cust.id}"}])
        rows.append([{"text": "📊 بازگشت به اشتراک‌ها", "callback_data": "pub:status"}])
        rows.extend(cust_rows)
        _send_and_track(raw_token, bot, chat_id, reply, markup={"inline_keyboard": rows})
        return

    if callback_data.startswith("nx:custom:"):
        btn_id = callback_data.split(":", 2)[2]
        custom_txt = _find_custom_button_text(bot, btn_id)
        _send_and_track(
            raw_token,
            bot,
            chat_id,
            custom_txt or "متن این دکمهٔ سفارشی در دسترس نیست.",
            markup=markup,
        )
        return

    plans_page = 1
    if callback_data == "pub:plans" or callback_data.startswith("pub:plans:"):
        command = "/plans"
        if callback_data.startswith("pub:plans:"):
            plans_page = _parse_page(callback_data.split(":", 2)[2])
    elif callback_data == "pub:status":
        command = "/status"
    elif callback_data == "pub:support":
        command = "/support"

    if command in {"/start", "/help"}:
        reply = bot.welcome_message or "به ربات فروش خوش آمدید!"
        reply += "\n\nدستورها:\n/plans — مشاهدهٔ طرح‌ها\n/status — وضعیت اشتراک\n/support — پشتیبانی"
        _send_and_track(raw_token, bot, chat_id, reply, markup=markup)
        return

    if command == "/plans":
        if bot.reseller.is_direct_admin:
            plans = _operator_plans_catalog(services, bot.reseller)
        else:
            plans = services.get_reseller_plans_catalog(bot.reseller_id, using="control")
        if not plans:
            reply = "در حال حاضر طرح فعالی برای فروش تعریف نشده است."
            _send_and_track(raw_token, bot, chat_id, reply, markup=markup)
            return
        per_page = 10
        total_pages = max(1, math.ceil(len(plans) / per_page))
        plans_page = min(plans_page, total_pages)
        page_items = plans[(plans_page - 1) * per_page : plans_page * per_page]
        lines = [f"طرح‌های فعال اشتراک (صفحهٔ {plans_page} از {total_pages}):"]
        for p in page_items:
            traffic = _format_traffic(p["traffic_amount"])
            lines.append(f"• {p['title']} — {p['retail_price_toman']:,} تومان ({traffic})")
        lines.append("\nبرای خرید، به پشتیبانی پیام دهید (/support).")
        rows = list(cust_rows)
        nav: list[dict] = []
        if plans_page > 1:
            nav.append({"text": "◀️ صفحه قبل", "callback_data": f"pub:plans:{plans_page - 1}"})
        if plans_page < total_pages:
            nav.append({"text": "صفحه بعد ▶️", "callback_data": f"pub:plans:{plans_page + 1}"})
        if nav:
            rows = [nav, *rows]
        _send_and_track(raw_token, bot, chat_id, "\n".join(lines), markup={"inline_keyboard": rows})
        return

    if command == "/status":
        subs = _active_customer_subs()
        if not subs:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "اشتراک فعالی متصل به شناسهٔ تلگرام شما یافت نشد. لطفاً با پشتیبانی تماس بگیرید (/support).",
                markup=markup,
            )
            return
        if len(subs) > 1:
            sub_rows = [
                [
                    {
                        "text": f"🔐 {c.connectix_username or c.name}",
                        "callback_data": f"pub:sub:{c.id}",
                    }
                ]
                for c in subs
            ]
            sub_rows.extend(cust_rows)
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                f"شما {len(subs)} اشتراک فعال دارید. برای مشاهدهٔ جزئیات و کد QR یکی را انتخاب کنید:",
                markup={"inline_keyboard": sub_rows},
            )
            return

        cust = subs[0]
        details = cx.show_client(str(cust.connectix_client_id))
        if not details:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "دریافت وضعیت اشتراک موقتاً با خطا روبه‌رو شد؛ لحظاتی بعد دوباره تلاش کنید.",
                markup=markup,
            )
            return
        reply = _format_customer_status_reply(cust, details)
        rows = []
        if details.get("subscription_link"):
            rows.append([{"text": "📱 دریافت کد QR اشتراک", "callback_data": f"pub:myqr:{cust.id}"}])
        rows.extend(cust_rows)
        _send_and_track(raw_token, bot, chat_id, reply, markup={"inline_keyboard": rows})
        return

    if command == "/support":
        custom_support = str(cfg.get("support_text") or "").strip()
        if custom_support:
            reply = custom_support
            if bot.support_username and bot.support_username not in reply:
                reply = f"{reply}\n@{bot.support_username}"
        else:
            reply = (
                f"پشتیبانی: @{bot.support_username}"
                if bot.support_username
                else "شناسهٔ پشتیبانی توسط نماینده ثبت نشده است."
            )
        _send_and_track(raw_token, bot, chat_id, reply, markup=markup)
        return

    _send_and_track(
        raw_token,
        bot,
        chat_id,
        "دستور نامعتبر است. برای مشاهدهٔ گزینه‌ها /start را ارسال کنید.",
        markup=markup,
    )


def _handle_operator_interaction(
    *,
    services,
    bot: TelegramBot,
    raw_token: str,
    chat_id: int,
    update_id: int,
    text: str,
    command: str,
    callback_data: str,
    cb_message_id: int | None = None,
):
    reseller = bot.reseller
    is_direct_admin = bool(getattr(reseller, "is_direct_admin", False))
    actor = (
        User.objects.using("control")
        .filter(is_superuser=True, is_active=True)
        .order_by("date_joined")
        .first()
        if is_direct_admin
        else User.objects.using("control")
        .filter(reseller=reseller, is_active=True)
        .order_by("date_joined")
        .first()
    )
    if not actor:
        _send_and_track(raw_token, bot, chat_id, "حساب کاربری فعال برای این ربات یافت نشد.")
        return

    cfg = services.normalize_bot_ui_config(bot.ui_config)
    action = callback_data.split(":")[1] if callback_data.startswith("nx:") else command.lstrip("/")
    required_perms: list[str] = []
    if action == "wallet":
        required_perms = ["wallet.read"]
    elif action == "plans":
        required_perms = ["plans.read"]
    elif action in {"orders", "order"} or command.startswith("/order"):
        required_perms = ["orders.read"]
    elif action in {"customers", "search"}:
        required_perms = ["customers.read"]
    elif action in {"cust", "link", "qr"}:
        required_perms = ["subscriptions.read"]
    elif action == "toggle":
        required_perms = ["subscriptions.manage"]
    elif action in {"renew", "rnp", "rp", "rc", "renew_plan"}:
        required_perms = ["subscriptions.renew"]
    elif action in {"buy", "buy_plan"}:
        required_perms = ["subscriptions.create", "customers.create"]

    if not is_direct_admin and required_perms:
        try:
            with tenant_context(reseller.id):
                for perm in required_perms:
                    services.require_permission(actor, perm)
        except APIException:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "مجوز انجام این عملیات برای نمایندگی فعال نیست.",
                markup=_reseller_main_keyboard(bot),
            )
            return

    if callback_data.startswith("nx:custom:"):
        _clear_state(bot, chat_id)
        btn_id = callback_data.split(":", 2)[2]
        custom_txt = _find_custom_button_text(bot, btn_id)
        _send_and_track(
            raw_token,
            bot,
            chat_id,
            custom_txt or "متن این دکمهٔ سفارشی در دسترس نیست.",
            markup=_reseller_main_keyboard(bot),
        )
        return

    if command in {"/cancel", "/start", "/help"} or callback_data in {"nx:menu", "nx:cancel"}:
        _clear_state(bot, chat_id)
        if command == "/help":
            help_text = (
                f"راهنمای دستورات «{reseller.name}»:\n"
                "/account — وضعیت حساب و مجوزها\n"
                "/wallet — وضعیت موجودی\n"
                "/plans — فهرست طرح‌ها با نرخ همکاری، قیمت فروش و سود\n"
                "/buy — ساخت مشتری و خرید اشتراک جدید\n"
                "/customers — فهرست مشتریان\n"
                "/search <نام> — جست‌وجوی مشتری\n"
                "/orders — تاریخچهٔ سفارش‌ها\n"
                "/support — اطلاعات پشتیبانی\n"
                "/cancel — لغو مرحلهٔ فعلی"
            )
            _send_and_track(raw_token, bot, chat_id, help_text, markup=_reseller_main_keyboard(bot))
            return
        title = (
            "پنل عملیاتی مدیر (فروش مستقیم)" if is_direct_admin else f"پنل عملیاتی نماینده «{reseller.name}»"
        )
        _send_and_track(
            raw_token,
            bot,
            chat_id,
            f"{title} در نکسورا\nیکی از بخش‌های زیر را انتخاب کنید:",
            markup=_reseller_main_keyboard(bot),
        )
        return

    if command == "/account" or callback_data == "nx:account":
        _clear_state(bot, chat_id)
        with tenant_context(reseller.id):
            active_custs = (
                Customer.objects.filter(reseller_id=reseller.id)
                .exclude(status=Customer.Status.ARCHIVED)
                .count()
            )
        if is_direct_admin:
            txt = (
                f"👤 وضعیت حساب «{reseller.name}»\n"
                f"نقش: مدیر کل سامانه (فروش مستقیم) ✅\n"
                f"تعداد مشتریان مستقیم فعال: {active_custs}"
            )
        else:
            perms = "، ".join(PERMISSION_FA.get(p, p) for p in (reseller.permissions or [])) or "بدون مجوز"
            txt = (
                f"👤 وضعیت حساب نمایندگی «{reseller.name}»\n"
                f"وضعیت: {'فعال ✅' if reseller.status == 'active' else reseller.status}\n"
                f"تعداد مشتریان: {active_custs} از سقف {reseller.max_customers}\n"
                f"مجوزهای فعال: {perms}"
            )
        _send_and_track(raw_token, bot, chat_id, txt, markup=_reseller_main_keyboard(bot))
        return

    if command == "/wallet" or callback_data == "nx:wallet":
        _clear_state(bot, chat_id)
        if is_direct_admin:
            bal = cx.get_balance() if cx.is_configured() else None
            if isinstance(bal, dict):
                raw_bal = bal.get("wallet_balance") if "wallet_balance" in bal else bal.get("balance")
                blocked = bool(bal.get("is_blocked_by_unpaid_invoice"))
                bal_txt = f"{int(raw_bal):,} تومان" if isinstance(raw_bal, (int, float)) else "نامشخص"
                txt = (
                    "💰 وضعیت موجودی سرور مرکزی (فروش مستقیم مدیر)\n"
                    f"موجودی پنل مرکزی: {bal_txt}\n"
                    f"وضعیت فاکتور: {'مسدود به‌دلیل فاکتور معوق ⚠️' if blocked else 'فعال ✅'}"
                )
            else:
                txt = "💰 دریافت موجودی سرور مرکزی در حال حاضر ممکن نشد."
            _send_and_track(raw_token, bot, chat_id, txt, markup=_reseller_main_keyboard(bot))
            return

        w = services.get_reseller_wallet_summary(reseller.id, using="control")
        txt = (
            f"💰 وضعیت کیف پول «{reseller.name}»\n"
            f"موجودی قابل استفاده: {w['available']:,} تومان\n"
            f"موجودی رزروشده: {w['held']:,} تومان"
        )
        if w["available"] < int(reseller.low_balance_threshold_toman or 0):
            txt += (
                f"\n\n⚠️ هشدار کمبود موجودی: موجودی کمتر از حد آستانه "
                f"({int(reseller.low_balance_threshold_toman):,} تومان) است."
            )
        _send_and_track(raw_token, bot, chat_id, txt, markup=_reseller_main_keyboard(bot))
        return

    if command == "/plans" or callback_data == "nx:plans" or callback_data.startswith("nx:plans:"):
        _clear_state(bot, chat_id)
        page = _parse_page(callback_data.split(":", 2)[2]) if callback_data.startswith("nx:plans:") else 1
        plans = _operator_plans_catalog(services, reseller)
        if not plans:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "هیچ طرح فعالی برای فروش مجاز نیست.",
                markup=_reseller_main_keyboard(bot),
            )
            return
        per_page = 8
        total_pages = max(1, math.ceil(len(plans) / per_page))
        page = min(page, total_pages)
        slice_plans = plans[(page - 1) * per_page : page * per_page]
        lines = [f"🏷️ طرح‌های مجاز ({len(plans)} طرح — صفحهٔ {page} از {total_pages}):"]
        rows = []
        for idx, p in enumerate(slice_plans, start=(page - 1) * per_page + 1):
            profit = int(p["retail_price_toman"]) - int(p["reseller_price_toman"])
            cost_lbl = "هزینه پایه" if is_direct_admin else "همکاری"
            lines.append(
                f"{idx}. {p['title']} ({_format_traffic(p['traffic_amount'])} · {p['full_period_text']})\n"
                f"   {cost_lbl}: {p['reseller_price_toman']:,} | فروش: {p['retail_price_toman']:,} | سود: {profit:,} تومان"
            )
            rows.append([{"text": f"🛒 خرید: {p['title'][:28]}", "callback_data": f"nx:buy_plan:{p['id']}"}])
        nav = []
        if page > 1:
            nav.append({"text": "◀️ قبلی", "callback_data": f"nx:plans:{page - 1}"})
        if page < total_pages:
            nav.append({"text": "بعدی ▶️", "callback_data": f"nx:plans:{page + 1}"})
        if nav:
            rows.append(nav)
        rows.append([{"text": "🏠 منوی اصلی", "callback_data": "nx:menu"}])
        _send_and_track(raw_token, bot, chat_id, "\n".join(lines), markup={"inline_keyboard": rows})
        return

    if command == "/support" or callback_data == "nx:support":
        _clear_state(bot, chat_id)
        custom_support = str(cfg.get("support_text") or "").strip()
        if custom_support:
            txt = custom_support
            if bot.support_username and bot.support_username not in txt:
                txt = f"{txt}\n@{bot.support_username}"
        else:
            txt = (
                f"پشتیبانی ثبت‌شده: @{bot.support_username}"
                if bot.support_username
                else "شناسهٔ پشتیبانی هنوز تنظیم نشده است."
            )
        _send_and_track(raw_token, bot, chat_id, txt, markup=_reseller_main_keyboard(bot))
        return

    if (
        command in {"/orders", "/order"}
        or callback_data == "nx:orders"
        or callback_data.startswith("nx:orders:")
    ):
        _clear_state(bot, chat_id)
        page = _parse_page(callback_data.split(":", 2)[2]) if callback_data.startswith("nx:orders:") else 1
        per_page = 8
        with tenant_context(reseller.id):
            qs = (
                PurchaseOrder.objects.filter(reseller_id=reseller.id)
                .select_related("customer")
                .order_by("-created_at")
            )
            total = qs.count()
            total_pages = max(1, math.ceil(total / per_page))
            page = min(page, total_pages)
            orders = list(qs[(page - 1) * per_page : page * per_page])
        if not orders:
            _send_and_track(
                raw_token, bot, chat_id, "هنوز سفارشی ثبت نشده است.", markup=_reseller_main_keyboard(bot)
            )
            return
        lines = [f"📦 سفارش‌های شما ({total} سفارش — صفحهٔ {page} از {total_pages}):"]
        for o in orders:
            cust_name = o.customer.name if o.customer else "—"
            status_fa = ORDER_STATUS_FA.get(o.status, o.status)
            if is_direct_admin or o.amount_toman == 0:
                cost_part = f"هزینه مستقیم: {o.wholesale_price_toman:,}"
            else:
                cost_part = f"کسر کیف پول: {o.amount_toman:,}"
            lines.append(
                f"• {o.plan_title} ({cust_name})\n"
                f"  وضعیت: {status_fa} | {cost_part} | سود: {o.profit_toman:,} تومان"
            )
        rows = []
        nav = []
        if page > 1:
            nav.append({"text": "◀️ قبلی", "callback_data": f"nx:orders:{page - 1}"})
        if page < total_pages:
            nav.append({"text": "بعدی ▶️", "callback_data": f"nx:orders:{page + 1}"})
        if nav:
            rows.append(nav)
        rows.append([{"text": "🏠 منوی اصلی", "callback_data": "nx:menu"}])
        _send_and_track(raw_token, bot, chat_id, "\n".join(lines), markup={"inline_keyboard": rows})
        return

    if command == "/customers" or callback_data.startswith("nx:customers:"):
        _clear_state(bot, chat_id)
        page = _parse_page(callback_data.split(":")[-1]) if callback_data.startswith("nx:customers:") else 1
        per_page = 6
        with tenant_context(reseller.id):
            qs = (
                Customer.objects.filter(reseller_id=reseller.id)
                .exclude(status=Customer.Status.ARCHIVED)
                .order_by("-created_at")
            )
            total = qs.count()
            total_pages = max(1, math.ceil(total / per_page))
            page = min(page, total_pages)
            items = list(qs[(page - 1) * per_page : page * per_page])
        if not items:
            _send_and_track(
                raw_token, bot, chat_id, "هنوز مشتری فعالی ثبت نشده است.", markup=_reseller_main_keyboard(bot)
            )
            return
        rows = [
            [{"text": f"{c.name}{' ✓' if c.connectix_client_id else ''}", "callback_data": f"nx:cust:{c.id}"}]
            for c in items
        ]
        nav = []
        if page > 1:
            nav.append({"text": "◀️ قبلی", "callback_data": f"nx:customers:{page - 1}"})
        if page < total_pages:
            nav.append({"text": "بعدی ▶️", "callback_data": f"nx:customers:{page + 1}"})
        if nav:
            rows.append(nav)
        rows.append(
            [
                {"text": "🔍 جست‌وجو", "callback_data": "nx:search"},
                {"text": "🏠 منو", "callback_data": "nx:menu"},
            ]
        )
        _send_and_track(
            raw_token,
            bot,
            chat_id,
            f"👥 مشتریان فعال ({total} نفر — صفحهٔ {page} از {total_pages}):\n"
            "برای مشاهدهٔ وضعیت، لینک و کد QR روی نام مشتری بزنید:",
            markup={"inline_keyboard": rows},
        )
        return

    if command == "/search":
        parts = text.split(maxsplit=1)
        q = parts[1].strip() if len(parts) > 1 else ""
        if not q:
            _set_state(bot, chat_id, "search_query")
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "نام مشتری، شماره تلفن یا نام کاربری سرویس را ارسال کنید:",
                markup=_cancel_keyboard(),
            )
            return
        _clear_state(bot, chat_id)
        _send_search_results(bot, raw_token, chat_id, reseller, q)
        return

    if callback_data == "nx:search":
        _set_state(bot, chat_id, "search_query")
        _send_and_track(
            raw_token,
            bot,
            chat_id,
            "نام مشتری، تلفن یا نام کاربری سرویس را ارسال کنید:",
            markup=_cancel_keyboard(),
        )
        return

    if callback_data.startswith("nx:cust:"):
        _clear_state(bot, chat_id)
        cid = _parse_uuid(callback_data.split(":", 2)[2])
        if not cid:
            _send_and_track(
                raw_token, bot, chat_id, "شناسهٔ مشتری نامعتبر است.", markup=_reseller_main_keyboard(bot)
            )
            return
        with tenant_context(reseller.id):
            cust = (
                Customer.objects.filter(pk=cid, reseller_id=reseller.id)
                .exclude(status=Customer.Status.ARCHIVED)
                .first()
            )
        if not cust:
            _send_and_track(raw_token, bot, chat_id, "مشتری یافت نشد.", markup=_reseller_main_keyboard(bot))
            return
        details = cx.show_client(str(cust.connectix_client_id)) if cust.connectix_client_id else None
        msg, markup = _format_customer_summary(cust, details)
        _send_and_track(raw_token, bot, chat_id, msg, markup=markup)
        return

    if callback_data.startswith("nx:link:") or callback_data.startswith("nx:qr:"):
        _clear_state(bot, chat_id)
        parts = callback_data.split(":", 2)
        act = parts[1] if len(parts) > 1 else ""
        cid = _parse_uuid(parts[2] if len(parts) > 2 else "")
        if not cid:
            _send_and_track(
                raw_token, bot, chat_id, "شناسهٔ مشتری نامعتبر است.", markup=_reseller_main_keyboard(bot)
            )
            return
        with tenant_context(reseller.id):
            cust = (
                Customer.objects.filter(pk=cid, reseller_id=reseller.id)
                .exclude(status=Customer.Status.ARCHIVED)
                .first()
            )
        if not cust or not cust.connectix_client_id:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "اشتراک متصل برای این مشتری یافت نشد.",
                markup=_reseller_main_keyboard(bot),
            )
            return
        details = cx.show_client(str(cust.connectix_client_id))
        if not details or not details.get("subscription_link"):
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "لینک اشتراک در حال حاضر از سرور مرکزی دریافت نشد.",
                markup={
                    "inline_keyboard": [[{"text": "بازگشت به مشتری", "callback_data": f"nx:cust:{cust.id}"}]]
                },
            )
            return
        public_link = sub_proxy.resolve_public_subscription_link(cust, details["subscription_link"])
        back_markup = {
            "inline_keyboard": [[{"text": "بازگشت به مشتری", "callback_data": f"nx:cust:{cust.id}"}]]
        }
        if act == "link":
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                f"🔗 لینک اشتراک «{cust.name}»:\n{public_link}",
                markup=back_markup,
            )
        else:
            _send_qr_for_link(raw_token, bot, chat_id, cust.name, public_link, markup=back_markup)
        return

    if callback_data.startswith("nx:toggle:"):
        _clear_state(bot, chat_id)
        parts = callback_data.split(":")
        cid = _parse_uuid(parts[2] if len(parts) > 2 else "")
        target_flag = parts[3] if len(parts) > 3 else ""
        if not cid or target_flag not in {"0", "1"}:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "درخواست تغییر وضعیت نامعتبر است.",
                markup=_reseller_main_keyboard(bot),
            )
            return
        target_state = target_flag == "1"
        with tenant_context(reseller.id):
            cust = (
                Customer.objects.filter(pk=cid, reseller_id=reseller.id)
                .exclude(status=Customer.Status.ARCHIVED)
                .first()
            )
        if not cust or not cust.connectix_client_id:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "مشتری دارای اشتراک متصل یافت نشد.",
                markup=_reseller_main_keyboard(bot),
            )
            return
        res = cx.set_client_active(client_id=str(cust.connectix_client_id), is_active=target_state)
        if res["outcome"] != "succeeded":
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                res.get("message") or "تغییر وضعیت اشتراک انجام نشد.",
                markup={
                    "inline_keyboard": [[{"text": "بازگشت به مشتری", "callback_data": f"nx:cust:{cust.id}"}]]
                },
            )
            return
        services.audit(
            actor,
            reseller,
            "customer.connectix_toggled",
            customer=cust,
            fields=["is_active"],
            using="control",
        )
        details = cx.show_client(str(cust.connectix_client_id))
        msg, markup = _format_customer_summary(cust, details)
        _send_and_track(raw_token, bot, chat_id, f"✅ وضعیت سرویس به‌روزرسانی شد.\n\n{msg}", markup=markup)
        return

    # Renewal step 1: Pick a plan using compact callback_data `nx:rp:<plan_id>` (42 bytes <= 64B Telegram cap!)
    if callback_data.startswith("nx:renew:"):
        cid = _parse_uuid(callback_data.split(":", 2)[2])
        if not cid:
            _send_and_track(
                raw_token, bot, chat_id, "شناسهٔ مشتری نامعتبر است.", markup=_reseller_main_keyboard(bot)
            )
            return
        with tenant_context(reseller.id):
            cust = (
                Customer.objects.filter(pk=cid, reseller_id=reseller.id)
                .exclude(status=Customer.Status.ARCHIVED)
                .first()
            )
        if not cust or not cust.connectix_client_id:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "مشتری فعال با اشتراک متصل یافت نشد.",
                markup=_reseller_main_keyboard(bot),
            )
            return
        plans = _operator_plans_catalog(services, reseller)
        if not plans:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "طرح فعالی برای تمدید مجاز نیست.",
                markup=_reseller_main_keyboard(bot),
            )
            return
        _set_state(bot, chat_id, "renew_pick", {"customer_id": str(cust.id), "customer_name": cust.name})
        per_page = 10
        total_pages = max(1, math.ceil(len(plans) / per_page))
        rows = [
            [
                {
                    "text": f"{p['title'][:26]} ({p['reseller_price_toman']:,} ت)",
                    "callback_data": f"nx:rp:{p['id']}",
                }
            ]
            for p in plans[:per_page]
        ]
        if total_pages > 1:
            rows.append([{"text": "صفحه بعد ▶️", "callback_data": "nx:rnp:2"}])
        rows.append([{"text": "❌ انصراف", "callback_data": f"nx:cust:{cust.id}"}])
        _send_and_track(
            raw_token,
            bot,
            chat_id,
            f"🔄 طرح تمدید / افزودن برای «{cust.name}» را انتخاب کنید (صفحهٔ 1 از {total_pages}):",
            markup={"inline_keyboard": rows},
        )
        return

    if callback_data.startswith("nx:rnp:"):
        state = _load_active_state(bot, chat_id)
        if not state or state.step != "renew_pick":
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "جلسهٔ انتخاب تمدید منقضی شده است؛ لطفاً دوباره از کارت مشتری اقدام کنید.",
                markup=_reseller_main_keyboard(bot),
            )
            return
        try:
            page = max(1, int(callback_data.split(":", 2)[2]))
        except ValueError:
            page = 1
        plans = _operator_plans_catalog(services, reseller)
        per_page = 10
        total_pages = max(1, math.ceil(len(plans) / per_page))
        page = min(page, total_pages)
        page_items = plans[(page - 1) * per_page : page * per_page]
        rows = [
            [
                {
                    "text": f"{p['title'][:26]} ({p['reseller_price_toman']:,} ت)",
                    "callback_data": f"nx:rp:{p['id']}",
                }
            ]
            for p in page_items
        ]
        nav: list[dict] = []
        if page > 1:
            nav.append({"text": "◀️ صفحه قبل", "callback_data": f"nx:rnp:{page - 1}"})
        if page < total_pages:
            nav.append({"text": "صفحه بعد ▶️", "callback_data": f"nx:rnp:{page + 1}"})
        if nav:
            rows.append(nav)
        cid_str = str(state.payload.get("customer_id") or "")
        rows.append([{"text": "❌ انصراف", "callback_data": f"nx:cust:{cid_str}" if cid_str else "nx:menu"}])
        _send_and_track(
            raw_token,
            bot,
            chat_id,
            f"🔄 طرح تمدید / افزودن برای «{state.payload.get('customer_name') or 'مشتری'}» (صفحهٔ {page} از {total_pages}):",
            markup={"inline_keyboard": rows},
        )
        return

    # Renewal step 2: Confirm with short single-use nonce `nx:rc:<16hex>` (22 bytes)
    if callback_data.startswith("nx:rp:"):
        plan_id = _parse_uuid(callback_data.split(":", 2)[2])
        state = _load_active_state(bot, chat_id)
        if not plan_id or not state or state.step != "renew_pick":
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "جلسهٔ انتخاب تمدید منقضی شده است؛ لطفاً دوباره از کارت مشتری اقدام کنید.",
                markup=_reseller_main_keyboard(bot),
            )
            return
        cid = _parse_uuid(state.payload.get("customer_id"))
        cust_name = str(state.payload.get("customer_name") or "مشتری")
        plans = _operator_plans_catalog(services, reseller)
        plan = next((p for p in plans if p["id"] == plan_id), None)
        if not cid or not plan:
            _clear_state(bot, chat_id)
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "طرح انتخاب‌شده مجاز یا فعال نیست.",
                markup=_reseller_main_keyboard(bot),
            )
            return
        nonce = secrets.token_hex(8)
        wholesale = int(plan["reseller_price_toman"])
        retail = int(plan["retail_price_toman"])
        profit = retail - wholesale
        _set_state(
            bot,
            chat_id,
            "renew_confirm",
            {
                "customer_id": cid,
                "customer_name": cust_name,
                "plan_id": plan_id,
                "quoted_wholesale": wholesale,
                "nonce": nonce,
            },
        )
        cost_lbl = "هزینهٔ مستقیم سرور مرکزی" if is_direct_admin else "کسر از کیف پول (همکاری)"
        _send_and_track(
            raw_token,
            bot,
            chat_id,
            f"تأیید تمدید اشتراک «{cust_name}»:\n"
            f"طرح: {plan['title']}\n"
            f"{cost_lbl}: {wholesale:,} تومان\n"
            f"قیمت فروش: {retail:,} تومان | سود: {profit:,} تومان\n\n"
            "آیا تمدید انجام شود؟",
            markup={
                "inline_keyboard": [
                    [
                        {"text": "✅ تأیید و تمدید", "callback_data": f"nx:rc:{nonce}"},
                        {"text": "❌ انصراف", "callback_data": "nx:cancel"},
                    ]
                ]
            },
        )
        return

    # Renewal step 3: Atomically consume nonce & provision once (zero double-tap double-spend)
    if callback_data.startswith("nx:rc:"):
        nonce = callback_data.split(":", 2)[2].strip()
        claimed = _claim_state_atomic(bot, chat_id, "renew_confirm", expected_nonce=nonce)
        if not claimed:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "این درخواست تمدید قبلاً پردازش شده یا منقضی شده است.",
                markup=_reseller_main_keyboard(bot),
            )
            return
        if cb_message_id:
            tg.edit_message_reply_markup(
                raw_token, chat_id, cb_message_id, reply_markup={"inline_keyboard": []}
            )
        cid = _parse_uuid(claimed.get("customer_id"))
        plan_id = _parse_uuid(claimed.get("plan_id"))
        cust_name = str(claimed.get("customer_name") or "مشتری")
        if not cid or not plan_id:
            _send_and_track(
                raw_token, bot, chat_id, "اطلاعات تمدید نامعتبر است.", markup=_reseller_main_keyboard(bot)
            )
            return
        with tenant_context(reseller.id):
            cust = (
                Customer.objects.filter(pk=cid, reseller_id=reseller.id)
                .exclude(status=Customer.Status.ARCHIVED)
                .first()
            )
        if not cust or not cust.connectix_client_id:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "مشتری فعال برای تمدید یافت نشد.",
                markup=_reseller_main_keyboard(bot),
            )
            return
        plans = _operator_plans_catalog(services, reseller)
        plan = next((p for p in plans if p["id"] == plan_id), None)
        quoted = claimed.get("quoted_wholesale")
        if plan and quoted is not None and int(plan["reseller_price_toman"]) > int(quoted):
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "⚠️ نرخ همکاری این طرح تغییر کرده است. لطفاً قیمت جدید را بررسی و مجدداً تمدید کنید.",
                markup={
                    "inline_keyboard": [[{"text": "بازگشت به مشتری", "callback_data": f"nx:cust:{cid}"}]]
                },
            )
            return
        provision_fn = (
            services.provision_admin_direct_subscription
            if is_direct_admin
            else services.provision_connectix_subscription
        )
        try:
            order, upstream_data, _ = provision_fn(
                actor,
                operation=PurchaseOrder.Operation.ADD_PLAN,
                plan_id=plan_id,
                customer_id=cid,
                idempotency_key=f"tg-renew:{bot.id}:{nonce}",
            )
        except APIException as exc:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                f"❌ خطا: {_format_api_error(exc)}",
                markup=_reseller_main_keyboard(bot),
            )
            return
        if order.status == PurchaseOrder.Status.SUCCEEDED:
            _deliver_order_credentials(
                raw_token=raw_token,
                bot=bot,
                chat_id=chat_id,
                cfg=cfg,
                order=order,
                cust_name=cust_name,
                upstream_data=upstream_data,
                is_direct_admin=is_direct_admin,
                is_renewal=True,
            )
        elif order.status == PurchaseOrder.Status.UNKNOWN:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "⚠️ پاسخ قطعی از سرور دریافت نشد؛ سفارش در حالت «نیازمند بررسی دستی» ثبت و مبلغ رزرو ماند.",
                markup=_reseller_main_keyboard(bot),
            )
        else:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                f"❌ سفارش ناموفق بود و مبلغ آزاد شد: {order.error_message}",
                markup=_reseller_main_keyboard(bot),
            )
        return

    # Legacy cached renewal callback safeguard (never 500 or bypass tenant isolation)
    if callback_data.startswith("nx:renew_plan:"):
        _send_and_track(
            raw_token,
            bot,
            chat_id,
            "این دکمهٔ قدیمی دیگر معتبر نیست. لطفاً از بخش مشتریان، دکمهٔ «🔄 تمدید / افزودن طرح» را بزنید.",
            markup=_reseller_main_keyboard(bot),
        )
        return

    if command == "/buy" or callback_data == "nx:buy" or callback_data.startswith("nx:buy:"):
        _clear_state(bot, chat_id)
        page = _parse_page(callback_data.split(":", 2)[2]) if callback_data.startswith("nx:buy:") else 1
        plans = _operator_plans_catalog(services, reseller)
        if not plans:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "هیچ طرح فعالی برای خرید مجاز نیست.",
                markup=_reseller_main_keyboard(bot),
            )
            return
        per_page = 8
        total_pages = max(1, math.ceil(len(plans) / per_page))
        page = min(page, total_pages)
        slice_plans = plans[(page - 1) * per_page : page * per_page]
        rows = [
            [
                {
                    "text": f"{p['title'][:28]} · {p['reseller_price_toman']:,} ت",
                    "callback_data": f"nx:buy_plan:{p['id']}",
                }
            ]
            for p in slice_plans
        ]
        nav = []
        if page > 1:
            nav.append({"text": "◀️ قبلی", "callback_data": f"nx:buy:{page - 1}"})
        if page < total_pages:
            nav.append({"text": "بعدی ▶️", "callback_data": f"nx:buy:{page + 1}"})
        if nav:
            rows.append(nav)
        rows.append([{"text": "❌ انصراف", "callback_data": "nx:cancel"}])
        _send_and_track(
            raw_token,
            bot,
            chat_id,
            f"طرح موردنظر برای ساخت مشتری جدید را انتخاب کنید (صفحهٔ {page} از {total_pages}):",
            markup={"inline_keyboard": rows},
        )
        return

    if callback_data.startswith("nx:buy_plan:"):
        plan_id = _parse_uuid(callback_data.split(":", 2)[2])
        plans = _operator_plans_catalog(services, reseller)
        plan = next((p for p in plans if p["id"] == plan_id), None) if plan_id else None
        if not plan:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "طرح انتخاب‌شده مجاز یا فعال نیست.",
                markup=_reseller_main_keyboard(bot),
            )
            return
        wholesale = int(plan["reseller_price_toman"])
        retail = int(plan["retail_price_toman"])
        profit = retail - wholesale
        order_nonce = secrets.token_hex(8)
        _set_state(
            bot,
            chat_id,
            "buy_name",
            {"plan_id": plan_id, "order_nonce": order_nonce, "quoted_wholesale": wholesale},
        )
        cost_lbl = "هزینهٔ مستقیم سرور مرکزی" if is_direct_admin else "کسر از کیف پول (همکاری)"
        _send_and_track(
            raw_token,
            bot,
            chat_id,
            f"طرح انتخاب‌شده: {plan['title']}\n"
            f"{cost_lbl}: {wholesale:,} تومان\n"
            f"قیمت فروش شما: {retail:,} تومان\n"
            f"سود پیش‌بینی‌شده: {profit:,} تومان\n\n"
            "نام مشتری را ارسال کنید (یا /cancel):",
            markup=_cancel_keyboard(),
        )
        return

    # Handle multi-step conversation state (with TTL, command guard, atomic claim & Persian digit support)
    state = _load_active_state(bot, chat_id)
    if state:
        if not text:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "لطفاً پاسخ مرحلهٔ فعلی را به‌صورت متن ارسال کنید یا روی «انصراف» بزنید.",
                markup=_cancel_keyboard(),
            )
            return
        if text.startswith("/"):
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "در حال انجام یک مرحله هستید؛ لطفاً متن معتبر ارسال کنید یا /cancel را بزنید.",
                markup=_cancel_keyboard(),
            )
            return
        if state.step == "search_query":
            _clear_state(bot, chat_id)
            if not is_direct_admin:
                try:
                    with tenant_context(reseller.id):
                        services.require_permission(actor, "customers.read")
                except APIException:
                    _send_and_track(
                        raw_token,
                        bot,
                        chat_id,
                        "مجوز مشاهدهٔ مشتریان برای نمایندگی فعال نیست.",
                        markup=_reseller_main_keyboard(bot),
                    )
                    return
            _send_search_results(bot, raw_token, chat_id, reseller, text)
            return
        if state.step == "buy_name":
            clean_name = text.strip()[:120]
            if not clean_name:
                _send_and_track(
                    raw_token,
                    bot,
                    chat_id,
                    "نام مشتری نمی‌تواند خالی باشد؛ دوباره ارسال کنید:",
                    markup=_cancel_keyboard(),
                )
                return
            _set_state(bot, chat_id, "buy_pwd", {**state.payload, "customer_name": clean_name})
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "گذرواژهٔ سرویس (۵ تا ۸ نویسه انگلیسی یا عددی) را ارسال کنید:",
                markup=_cancel_keyboard(),
            )
            return
        if state.step == "buy_pwd":
            pwd = _normalize_digits(text.strip())
            if not _VPN_PASSWORD_RE.match(pwd):
                _send_and_track(
                    raw_token,
                    bot,
                    chat_id,
                    "گذرواژه باید ۵ تا ۸ نویسهٔ انگلیسی یا عدد باشد (بدون فاصله یا حروف فارسی)؛ دوباره ارسال کنید:",
                    markup=_cancel_keyboard(),
                )
                return
            # Atomically claim & remove state before calling upstream -> prevents concurrent double-buy!
            claimed = _claim_state_atomic(bot, chat_id, "buy_pwd")
            if not claimed:
                _send_and_track(
                    raw_token,
                    bot,
                    chat_id,
                    "این سفارش قبلاً ثبت شده یا منقضی شده است.",
                    markup=_reseller_main_keyboard(bot),
                )
                return
            plan_id = _parse_uuid(claimed.get("plan_id"))
            cust_name = str(claimed.get("customer_name") or "").strip()
            order_nonce = str(claimed.get("order_nonce") or f"u{update_id}")
            if not plan_id or not cust_name:
                _send_and_track(
                    raw_token, bot, chat_id, "اطلاعات خرید ناقص است.", markup=_reseller_main_keyboard(bot)
                )
                return

            # Price change guard before provisioning
            plans = _operator_plans_catalog(services, reseller)
            plan = next((p for p in plans if p["id"] == plan_id), None)
            quoted = claimed.get("quoted_wholesale")
            if plan and quoted is not None and int(plan["reseller_price_toman"]) > int(quoted):
                _send_and_track(
                    raw_token,
                    bot,
                    chat_id,
                    "⚠️ نرخ همکاری این طرح افزایش یافته است. لطفاً قیمت جدید را در /plans بررسی و مجدداً خرید کنید.",
                    markup=_reseller_main_keyboard(bot),
                )
                return

            provision_fn = (
                services.provision_admin_direct_subscription
                if is_direct_admin
                else services.provision_connectix_subscription
            )
            try:
                order, upstream_data, _ = provision_fn(
                    actor,
                    operation=PurchaseOrder.Operation.CREATE_CLIENT,
                    plan_id=plan_id,
                    idempotency_key=f"tg-buy:{bot.id}:{order_nonce}",
                    customer_name=cust_name,
                    vpn_password=pwd,
                )
            except APIException as exc:
                _send_and_track(
                    raw_token,
                    bot,
                    chat_id,
                    f"❌ خرید انجام نشد: {_format_api_error(exc)}",
                    markup=_reseller_main_keyboard(bot),
                )
                return

            if order.status == PurchaseOrder.Status.SUCCEEDED:
                _deliver_order_credentials(
                    raw_token=raw_token,
                    bot=bot,
                    chat_id=chat_id,
                    cfg=cfg,
                    order=order,
                    cust_name=cust_name,
                    upstream_data=upstream_data,
                    is_direct_admin=is_direct_admin,
                    is_renewal=False,
                )
                return
            if order.status == PurchaseOrder.Status.UNKNOWN:
                _send_and_track(
                    raw_token,
                    bot,
                    chat_id,
                    "⚠️ پاسخ قطعی از سرور مرکزی دریافت نشد؛ سفارش نیازمند بررسی دستی است و مبلغ رزرو باقی ماند.",
                    markup=_reseller_main_keyboard(bot),
                )
                return
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                f"❌ سفارش رد شد و مبلغ آزاد گردید: {order.error_message}",
                markup=_reseller_main_keyboard(bot),
            )
            return

    _send_and_track(
        raw_token,
        bot,
        chat_id,
        "دستور نامعتبر است. از منوی زیر یا /help استفاده کنید.",
        markup=_reseller_main_keyboard(bot),
    )


def _send_search_results(bot: TelegramBot, raw_token: str, chat_id: int, reseller: Reseller, q: str):
    clean = q.strip()[:80]
    with tenant_context(reseller.id):
        qs = (
            Customer.objects.filter(reseller_id=reseller.id)
            .exclude(status=Customer.Status.ARCHIVED)
            .filter(
                Q(name__icontains=clean) | Q(connectix_username__icontains=clean) | Q(phone__icontains=clean)
            )
            .order_by("-created_at")
        )
        total = qs.count()
        matches = list(qs[:10])
    if not matches:
        _send_and_track(
            raw_token,
            bot,
            chat_id,
            f"مشتری‌ای با عبارت «{clean}» یافت نشد.",
            markup=_reseller_main_keyboard(bot),
        )
        return
    rows = [
        [
            {
                "text": f"{c.name}{' (' + c.connectix_username + ')' if c.connectix_username else ''}",
                "callback_data": f"nx:cust:{c.id}",
            }
        ]
        for c in matches
    ]
    rows.append([{"text": "🔍 جست‌وجوی جدید", "callback_data": "nx:search"}])
    rows.append([{"text": "🏠 منوی اصلی", "callback_data": "nx:menu"}])
    note = f" (نمایش ۱۰ مورد اول از {total})" if total > 10 else ""
    _send_and_track(
        raw_token,
        bot,
        chat_id,
        f"نتایج جست‌وجو برای «{clean}»{note}:",
        markup={"inline_keyboard": rows},
    )
