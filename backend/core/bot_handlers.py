"""Interactive Telegram bot operational handlers for Nexora resellers and customers.

All financial, customer, plan, and provisioning logic delegates strictly to
core.services and core.connectix using the reseller's tenant boundary.
No secrets are stored in state or returned to chat messages.
"""

import inspect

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
    PurchaseOrder,
    Reseller,
    TelegramBot,
    TelegramConversationState,
    TelegramUpdateLog,
    User,
)
from .policy import PERMISSIONS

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
    "plans": "nx:plans",
    "buy": "nx:buy",
    "customers": "nx:customers:1",
    "search": "nx:search",
    "orders": "nx:orders",
    "support": "nx:support",
}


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
    chat_id: int,
    label: str,
    sub_link: str,
    markup: dict | None = None,
    *,
    include_link: bool = True,
):
    if not sub_link:
        tg.send_message(raw_token, chat_id, "لینک اشتراک برای این مشتری یافت نشد.", reply_markup=markup)
        return True, ""
    png_bytes = tg.build_qr_png(sub_link)
    caption = f"کد QR اشتراک {label}\n\nلینک اتصال:\n{sub_link}" if include_link else f"کد QR اشتراک {label}"
    ok, _, err = tg.send_photo(raw_token, chat_id, png_bytes, caption=caption, reply_markup=markup)
    if not ok:
        # Fallback cleanly to text link if photo delivery is mocked/disabled
        tg.send_message(raw_token, chat_id, caption, reply_markup=markup)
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


def _send_and_track(raw_token: str, bot: TelegramBot, chat_id: int, text: str, markup: dict | None = None):
    params = inspect.signature(tg.send_message).parameters
    if markup is not None and "reply_markup" in params:
        ok, _, err = tg.send_message(raw_token, chat_id, text, reply_markup=markup)
    else:
        ok, _, err = tg.send_message(raw_token, chat_id, text)
    if not ok and err:
        TelegramBot.objects.using("control").filter(pk=bot.id).update(last_error=err[:255])


def handle_webhook_update(bot_id, secret_header, payload):
    from . import services

    bot = TelegramBot.objects.using("control").select_related("reseller").filter(pk=bot_id).first()
    if (
        not bot
        or bot.status != TelegramBot.Status.ACTIVE
        or bot.reseller.status != Reseller.Status.ACTIVE
        or not bot.encrypted_token
    ):
        return 404, {"ok": False}
    if not tg.verify_webhook_secret(secret_header, bot.webhook_secret_hash):
        return 403, {"ok": False}

    update_id = payload.get("update_id")
    if not isinstance(update_id, int):
        return 400, {"ok": False}

    callback_query = payload.get("callback_query")
    message = payload.get("message") or payload.get("edited_message") or {}
    if isinstance(callback_query, dict):
        cb_msg = callback_query.get("message") or {}
        chat_id = (cb_msg.get("chat") or {}).get("id")
        from_id = (callback_query.get("from") or {}).get("id")
        callback_data = str(callback_query.get("data") or "")
        callback_id = str(callback_query.get("id") or "")
        text = ""
        command = callback_data.split(":")[0] if callback_data else "callback"
    else:
        if not isinstance(message, dict):
            message = {}
        chat_id = (message.get("chat") or {}).get("id")
        from_id = (message.get("from") or {}).get("id")
        callback_data = ""
        callback_id = ""
        text = str(message.get("text") or "").strip()
        command = text.split()[0].split("@")[0].lower() if text.startswith("/") else ""

    try:
        with transaction.atomic(using="control"):
            TelegramUpdateLog.objects.using("control").create(
                bot=bot,
                reseller=bot.reseller,
                update_id=update_id,
                chat_id=chat_id if isinstance(chat_id, int) else None,
                command=command[:64],
            )
    except IntegrityError:
        return 200, {"ok": True, "duplicate": True}

    if not isinstance(chat_id, int):
        return 200, {"ok": True}

    # Subscription links, pairing codes and wholesale balances belong only in
    # the sender's private conversation, never a group or forwarded channel.
    if not isinstance(from_id, int) or chat_id != from_id or chat_id <= 0:
        return 200, {"ok": True, "ignored": "private_chat_required"}

    raw_token = tg.decrypt_token(bot.encrypted_token)
    if not raw_token:
        return 200, {"ok": False}

    if callback_id:
        tg.answer_callback_query(raw_token, callback_id)

    # Check one-time operator pairing (/link NX-XXXXXXXX)
    if command == "/link":
        parts = text.split(maxsplit=1)
        code = parts[1].strip() if len(parts) > 1 else ""
        if (
            bot.pairing_code_hash
            and bot.pairing_code_expires_at
            and bot.pairing_code_expires_at > timezone.now()
            and tg.verify_pairing_code(code, bot.pairing_code_hash)
            and isinstance(from_id, int)
        ):
            bot.owner_telegram_id = from_id
            bot.pairing_code_hash = ""
            bot.pairing_code_expires_at = None
            bot.save(
                using="control",
                update_fields=["owner_telegram_id", "pairing_code_hash", "pairing_code_expires_at"],
            )
            _clear_state(bot, chat_id)
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                f"حساب تلگرام شما به‌عنوان مدیر نمایندگی «{bot.reseller.name}» تأیید و متصل شد.\n"
                "از منوی زیر می‌توانید همهٔ عملیات نمایندگی را انجام دهید:",
                markup=_reseller_main_keyboard(bot),
            )
            return 200, {"ok": True}
        _send_and_track(
            raw_token,
            bot,
            chat_id,
            "کد اتصال نامعتبر یا منقضی شده است. کد جدید را از پنل نکسورا دریافت کنید.",
        )
        return 200, {"ok": True}

    is_operator = bool(
        bot.owner_telegram_id and isinstance(from_id, int) and from_id == bot.owner_telegram_id
    )
    if is_operator:
        with tenant_context(bot.reseller_id):
            _handle_operator_interaction(
                services=services,
                bot=bot,
                raw_token=raw_token,
                chat_id=chat_id,
                update_id=update_id,
                text=text,
                command=command,
                callback_data=callback_data,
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


def _handle_customer_interaction(
    *, services, bot: TelegramBot, raw_token: str, chat_id: int, from_id, command: str, callback_data: str
):
    if callback_data == "nx:myqr":
        cust = (
            Customer.objects.using("control")
            .filter(reseller=bot.reseller, telegram_id=str(from_id or ""), connectix_client_id__isnull=False)
            .exclude(status=Customer.Status.ARCHIVED)
            .first()
        )
        details = cx.show_client(str(cust.connectix_client_id)) if cust else None
        if cust and details and details.get("subscription_link"):
            public_link = sub_proxy.resolve_public_subscription_link(cust, details["subscription_link"])
            _send_qr_for_link(raw_token, chat_id, details.get("username") or cust.name, public_link)
        else:
            _send_and_track(raw_token, bot, chat_id, "لینک اشتراک فعال برای حساب تلگرام شما یافت نشد.")
        return

    cfg = services.normalize_bot_ui_config(bot.ui_config)
    cust_rows = [
        [{"text": "🏷️ مشاهدهٔ طرح‌ها", "callback_data": "pub:plans"}],
        [{"text": "📊 وضعیت اشتراک من", "callback_data": "pub:status"}],
        [{"text": "🆘 پشتیبانی", "callback_data": "pub:support"}],
    ]
    cust_rows.extend(_custom_keyboard_rows(cfg))
    markup = {"inline_keyboard": cust_rows}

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

    if callback_data == "pub:plans":
        command = "/plans"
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
        plans = services.get_reseller_plans_catalog(bot.reseller_id, using="control")
        if not plans:
            reply = "در حال حاضر طرح فعالی برای فروش تعریف نشده است."
        else:
            lines = ["طرح‌های فعال اشتراک:"]
            for p in plans[:15]:
                traffic = _format_traffic(p["traffic_amount"])
                lines.append(f"• {p['title']} — {p['retail_price_toman']:,} تومان ({traffic})")
            lines.append("\nبرای خرید، به پشتیبانی پیام دهید (/support).")
            reply = "\n".join(lines)
        _send_and_track(raw_token, bot, chat_id, reply, markup=markup)
        return
    if command == "/status":
        cust = (
            Customer.objects.using("control")
            .filter(
                reseller=bot.reseller,
                telegram_id=str(from_id or ""),
                connectix_client_id__isnull=False,
            )
            .exclude(status=Customer.Status.ARCHIVED)
            .first()
        )
        if not cust:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "اشتراک فعالی متصل به شناسهٔ تلگرام شما یافت نشد. لطفاً با پشتیبانی تماس بگیرید (/support).",
                markup=markup,
            )
            return
        details = cx.show_client(str(cust.connectix_client_id))
        if not details:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "دریافت وضعیت اشتراک موقتاً با خطا روبه‌رو شد؛ لحظاتی بعد دوباره تلاش کنید.",
            )
            return
        plan = details.get("active_plan")
        reply = (
            f"اشتراک شما: {details.get('username')}\n"
            f"وضعیت: {'فعال' if details.get('is_active') and not details.get('is_expired') else 'غیرفعال/منقضی'}\n"
            + (
                f"طرح فعلی: {plan['title']} (مصرف: {plan['used_traffic']:.1f} گیگابایت)"
                if plan
                else "طرح فعالی ثبت نشده است."
            )
        )
        cust_markup = (
            {"inline_keyboard": [[{"text": "📱 دریافت کد QR اشتراک", "callback_data": "nx:myqr"}]]}
            if details.get("subscription_link")
            else markup
        )
        _send_and_track(raw_token, bot, chat_id, reply, markup=cust_markup)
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
        raw_token, bot, chat_id, "دستور نامعتبر است. برای مشاهدهٔ گزینه‌ها /start را ارسال کنید.", markup=markup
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
):
    reseller = bot.reseller
    is_direct_admin = bool(getattr(reseller, "is_direct_admin", False))
    actor = (
        User.objects.using("control")
        .filter(is_superuser=True, is_active=True)
        .order_by("date_joined")
        .first()
        if is_direct_admin
        else User.objects.using("control").filter(reseller=reseller).first()
    )
    if not actor:
        _send_and_track(raw_token, bot, chat_id, "حساب کاربری نماینده برای این ربات یافت نشد.")
        return

    cfg = services.normalize_bot_ui_config(bot.ui_config)
    action = callback_data.split(":")[1] if callback_data.startswith("nx:") else command.lstrip("/")
    permission = {
        "wallet": "wallet.read",
        "plans": "plans.read",
        "orders": "orders.read",
        "customers": "customers.read",
        "search": "customers.read",
        "cust": "subscriptions.read",
        "link": "subscriptions.read",
        "qr": "subscriptions.read",
        "toggle": "subscriptions.manage",
        "renew": "subscriptions.renew",
        "renew_plan": "subscriptions.renew",
        "buy": "subscriptions.create",
        "buy_plan": "subscriptions.create",
    }.get(action)
    if command.startswith("/order"):
        permission = "orders.read"
    if not is_direct_admin:
        try:
            services.require_permission(actor, "customers.read")
            if permission:
                services.require_permission(actor, permission)
        except APIException:
            _send_and_track(raw_token, bot, chat_id, "مجوز انجام این عملیات برای نمایندگی فعال نیست.")
            return

    if callback_data.startswith("nx:custom:"):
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
                f"راهنمای دستورات نمایندگی «{reseller.name}»:\n"
                "/account — وضعیت حساب و مجوزها\n"
                "/wallet — موجودی کیف پول\n"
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
        _send_and_track(
            raw_token,
            bot,
            chat_id,
            f"پنل عملیاتی نماینده «{reseller.name}» در نکسورا\nیکی از بخش‌های زیر را انتخاب کنید:",
            markup=_reseller_main_keyboard(bot),
        )
        return

    if command == "/account" or callback_data == "nx:account":
        active_custs = (
            Customer.objects.using("control").filter(reseller=reseller).exclude(status="archived").count()
        )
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
        w = services.get_reseller_wallet_summary(reseller.id, using="control")
        txt = (
            f"💰 وضعیت کیف پول «{reseller.name}»\n"
            f"موجودی قابل استفاده: {w['available']:,} تومان\n"
            f"موجودی رزروشده: {w['held']:,} تومان"
        )
        if w["available"] < int(reseller.low_balance_threshold_toman or 0):
            txt += f"\n\n⚠️ هشدار کمبود موجودی: موجودی کمتر از حد آستانه ({int(reseller.low_balance_threshold_toman):,} تومان) است."
        _send_and_track(raw_token, bot, chat_id, txt, markup=_reseller_main_keyboard(bot))
        return

    if command == "/plans" or callback_data == "nx:plans":
        plans = services.get_reseller_plans_catalog(reseller.id, using="control")
        if not plans:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "هیچ طرح فعالی برای نمایندگی شما مجاز نیست.",
                markup=_reseller_main_keyboard(bot),
            )
            return
        lines = [f"🏷️ طرح‌های مجاز ({len(plans)} طرح):"]
        rows = []
        for idx, p in enumerate(plans[:12]):
            profit = int(p["retail_price_toman"]) - int(p["reseller_price_toman"])
            lines.append(
                f"{idx + 1}. {p['title']} ({_format_traffic(p['traffic_amount'])} · {p['full_period_text']})\n"
                f"   همکاری: {p['reseller_price_toman']:,} | فروش: {p['retail_price_toman']:,} | سود: {profit:,} تومان"
            )
            rows.append([{"text": f"🛒 خرید: {p['title'][:28]}", "callback_data": f"nx:buy_plan:{p['id']}"}])
        rows.append([{"text": "🏠 منوی اصلی", "callback_data": "nx:menu"}])
        _send_and_track(raw_token, bot, chat_id, "\n".join(lines), markup={"inline_keyboard": rows})
        return

    if command == "/support" or callback_data == "nx:support":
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

    if command == "/orders" or command.startswith("/order") or callback_data == "nx:orders":
        orders = list(
            PurchaseOrder.objects.using("control")
            .filter(reseller=reseller)
            .select_related("customer")
            .order_by("-created_at")[:10]
        )
        if not orders:
            _send_and_track(
                raw_token, bot, chat_id, "هنوز سفارشی ثبت نشده است.", markup=_reseller_main_keyboard(bot)
            )
            return
        lines = ["📦 آخرین سفارش‌های شما:"]
        for o in orders:
            cust_name = o.customer.name if o.customer else "—"
            status_fa = ORDER_STATUS_FA.get(o.status, o.status)
            lines.append(
                f"• {o.plan_title} ({cust_name})\n"
                f"  وضعیت: {status_fa} | کسر کیف پول: {o.wholesale_price_toman:,} | سود: {o.profit_toman:,} تومان"
            )
        _send_and_track(raw_token, bot, chat_id, "\n".join(lines), markup=_reseller_main_keyboard(bot))
        return

    if command == "/customers" or callback_data.startswith("nx:customers:"):
        page = 1
        if callback_data.startswith("nx:customers:"):
            try:
                page = max(1, int(callback_data.split(":")[-1]))
            except ValueError:
                page = 1
        per_page = 6
        qs = (
            Customer.objects.using("control")
            .filter(reseller=reseller)
            .exclude(status="archived")
            .order_by("-created_at")
        )
        total = qs.count()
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
        if page * per_page < total:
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
            f"👥 مشتریان فعال ({total} نفر — صفحهٔ {page}):\nبرای مشاهدهٔ وضعیت، لینک و کد QR روی نام مشتری بزنید:",
            markup={"inline_keyboard": rows},
        )
        return

    if command.startswith("/search"):
        q = text[len("/search") :].strip()
        if not q:
            _set_state(bot, chat_id, "search_query")
            _send_and_track(
                raw_token, bot, chat_id, "نام مشتری یا نام کاربری سرویس را ارسال کنید (یا /cancel):"
            )
            return
        _send_search_results(bot, raw_token, chat_id, reseller, q)
        return

    if callback_data == "nx:search":
        _set_state(bot, chat_id, "search_query")
        _send_and_track(
            raw_token, bot, chat_id, "نام مشتری، تلفن یا نام کاربری سرویس را ارسال کنید (یا /cancel):"
        )
        return

    if callback_data.startswith("nx:cust:"):
        cid = callback_data.split(":", 2)[2]
        cust = Customer.objects.using("control").filter(pk=cid, reseller=reseller).first()
        if not cust:
            _send_and_track(raw_token, bot, chat_id, "مشتری یافت نشد.", markup=_reseller_main_keyboard(bot))
            return
        details = cx.show_client(str(cust.connectix_client_id)) if cust.connectix_client_id else None
        msg, markup = _format_customer_summary(cust, details)
        _send_and_track(raw_token, bot, chat_id, msg, markup=markup)
        return

    if callback_data.startswith("nx:link:") or callback_data.startswith("nx:qr:"):
        action, cid = callback_data.split(":", 2)[1], callback_data.split(":", 2)[2]
        cust = Customer.objects.using("control").filter(pk=cid, reseller=reseller).first()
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
            _send_and_track(raw_token, bot, chat_id, "لینک اشتراک در حال حاضر از سرور مرکزی دریافت نشد.")
            return
        public_link = sub_proxy.resolve_public_subscription_link(cust, details["subscription_link"])
        if action == "link":
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                f"🔗 لینک اشتراک «{cust.name}»:\n{public_link}",
                markup={
                    "inline_keyboard": [[{"text": "بازگشت به مشتری", "callback_data": f"nx:cust:{cust.id}"}]]
                },
            )
        else:
            _send_qr_for_link(
                raw_token,
                chat_id,
                cust.name,
                public_link,
                markup={
                    "inline_keyboard": [[{"text": "بازگشت به مشتری", "callback_data": f"nx:cust:{cust.id}"}]]
                },
            )
        return

    if callback_data.startswith("nx:toggle:"):
        parts = callback_data.split(":")
        cid, target_state = parts[2], parts[3] == "1"
        if not is_direct_admin and "customers.update" not in (reseller.permissions or []):
            _send_and_track(raw_token, bot, chat_id, "شما مجوز «ویرایش مشتری» ندارید.")
            return
        cust = Customer.objects.using("control").filter(pk=cid, reseller=reseller).first()
        if not cust or not cust.connectix_client_id:
            _send_and_track(raw_token, bot, chat_id, "مشتری دارای اشتراک متصل یافت نشد.")
            return
        res = cx.set_client_active(client_id=str(cust.connectix_client_id), is_active=target_state)
        if res["outcome"] != "succeeded":
            _send_and_track(raw_token, bot, chat_id, res.get("message") or "تغییر وضعیت اشتراک انجام نشد.")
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

    if callback_data.startswith("nx:renew:") or callback_data.startswith("nx:renew_plan:"):
        if callback_data.startswith("nx:renew:"):
            cid = callback_data.split(":", 2)[2]
            plans = services.get_reseller_plans_catalog(reseller.id, using="control")
            if not plans:
                _send_and_track(raw_token, bot, chat_id, "طرح فعالی برای تمدید مجاز نیست.")
                return
            rows = [
                [
                    {
                        "text": f"{p['title'][:26]} ({p['reseller_price_toman']:,} ت)",
                        "callback_data": f"nx:renew_plan:{cid}:{p['id']}",
                    }
                ]
                for p in plans[:10]
            ]
            rows.append([{"text": "انصراف", "callback_data": f"nx:cust:{cid}"}])
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "طرح تمدید / افزودن را انتخاب کنید:",
                markup={"inline_keyboard": rows},
            )
            return
        _, _, cid, plan_id = callback_data.split(":", 3)
        provision_fn = (
            services.provision_admin_direct_subscription
            if is_direct_admin
            else services.provision_connectix_subscription
        )
        try:
            order, _, _ = provision_fn(
                actor,
                operation=PurchaseOrder.Operation.ADD_PLAN,
                plan_id=plan_id,
                customer_id=cid,
                idempotency_key=f"tg:{bot.id}:{update_id}",
            )
        except APIException as exc:
            _send_and_track(raw_token, bot, chat_id, f"❌ خطا: {exc.detail}")
            return
        if order.status == PurchaseOrder.Status.SUCCEEDED:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                f"✅ تمدید/افزودن طرح «{order.plan_title}» انجام شد.\n"
                f"کسر از کیف پول: {order.wholesale_price_toman:,} تومان | سود: {order.profit_toman:,} تومان",
                markup={"inline_keyboard": [[{"text": "نمایش مشتری", "callback_data": f"nx:cust:{cid}"}]]},
            )
        elif order.status == PurchaseOrder.Status.UNKNOWN:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "⚠️ پاسخ قطعی از سرور دریافت نشد؛ سفارش در حالت «نیازمند بررسی دستی» ثبت و مبلغ رزرو ماند.",
            )
        else:
            _send_and_track(
                raw_token, bot, chat_id, f"❌ سفارش ناموفق بود و مبلغ آزاد شد: {order.error_message}"
            )
        return

    if command == "/buy" or callback_data == "nx:buy":
        plans = services.get_reseller_plans_catalog(reseller.id, using="control")
        if not plans:
            _send_and_track(
                raw_token,
                bot,
                chat_id,
                "هیچ طرح فعالی برای خرید مجاز نیست.",
                markup=_reseller_main_keyboard(bot),
            )
            return
        rows = [
            [
                {
                    "text": f"{p['title'][:28]} · {p['reseller_price_toman']:,} ت",
                    "callback_data": f"nx:buy_plan:{p['id']}",
                }
            ]
            for p in plans[:10]
        ]
        rows.append([{"text": "انصراف", "callback_data": "nx:cancel"}])
        _send_and_track(
            raw_token,
            bot,
            chat_id,
            "طرح موردنظر برای ساخت مشتری جدید را انتخاب کنید:",
            markup={"inline_keyboard": rows},
        )
        return

    if callback_data.startswith("nx:buy_plan:"):
        plan_id = callback_data.split(":", 2)[2]
        plans = services.get_reseller_plans_catalog(reseller.id, using="control")
        plan = next((p for p in plans if p["id"] == plan_id), None)
        if not plan:
            _send_and_track(raw_token, bot, chat_id, "طرح انتخاب‌شده مجاز یا فعال نیست.")
            return
        profit = int(plan["retail_price_toman"]) - int(plan["reseller_price_toman"])
        _set_state(bot, chat_id, "buy_name", {"plan_id": plan_id})
        _send_and_track(
            raw_token,
            bot,
            chat_id,
            f"طرح انتخاب‌شده: {plan['title']}\n"
            f"کسر از کیف پول (همکاری): {plan['reseller_price_toman']:,} تومان\n"
            f"قیمت فروش شما: {plan['retail_price_toman']:,} تومان\n"
            f"سود پیش‌بینی‌شده: {profit:,} تومان\n\n"
            "نام مشتری را ارسال کنید (یا /cancel):",
        )
        return

    # Handle multi-step conversation state
    state = TelegramConversationState.objects.using("control").filter(bot=bot, chat_id=chat_id).first()
    if state and text:
        if state.step == "search_query":
            _clear_state(bot, chat_id)
            _send_search_results(bot, raw_token, chat_id, reseller, text)
            return
        if state.step == "buy_name":
            _set_state(bot, chat_id, "buy_pwd", {**state.payload, "customer_name": text.strip()[:120]})
            _send_and_track(
                raw_token, bot, chat_id, "گذرواژهٔ سرویس (۵ تا ۸ نویسه انگلیسی/عددی) را ارسال کنید:"
            )
            return
        if state.step == "buy_pwd":
            pwd = text.strip()
            if len(pwd) < 5 or len(pwd) > 8:
                _send_and_track(
                    raw_token, bot, chat_id, "گذرواژه باید بین ۵ تا ۸ نویسه باشد؛ دوباره ارسال کنید:"
                )
                return
            plan_id = state.payload.get("plan_id")
            cust_name = state.payload.get("customer_name", "")
            _clear_state(bot, chat_id)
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
                    idempotency_key=f"tg:{bot.id}:{update_id}",
                    customer_name=cust_name,
                    vpn_password=pwd,
                )
            except APIException as exc:
                _send_and_track(
                    raw_token,
                    bot,
                    chat_id,
                    f"❌ خرید انجام نشد: {exc.detail}",
                    markup=_reseller_main_keyboard(bot),
                )
                return
            if order.status == PurchaseOrder.Status.SUCCEEDED:
                show_qr = bool(cfg.get("show_qr_on_delivery", True))
                show_link = bool(cfg.get("show_link_on_delivery", True))
                creds = (upstream_data or {}).get("text_to_copy") or ""
                summary = (
                    f"✅ اشتراک «{order.plan_title}» برای «{cust_name}» ساخته شد.\n"
                    f"کسر از کیف پول: {order.wholesale_price_toman:,} تومان | سود: {order.profit_toman:,} تومان"
                )
                if creds and show_link:
                    summary += f"\n\n{creds}"
                _send_and_track(raw_token, bot, chat_id, summary)
                if order.connectix_client_id and (show_qr or show_link):
                    details = cx.show_client(str(order.connectix_client_id))
                    raw_sub_link = str((details or {}).get("subscription_link") or "").strip()
                    sub_link = (
                        sub_proxy.resolve_public_subscription_link(order.customer, raw_sub_link)
                        if (raw_sub_link and order.customer)
                        else raw_sub_link
                    )
                    if sub_link:
                        if show_qr:
                            _send_qr_for_link(raw_token, chat_id, cust_name, sub_link, include_link=show_link)
                        elif show_link:
                            _send_and_track(
                                raw_token,
                                bot,
                                chat_id,
                                f"🔗 لینک اشتراک «{cust_name}»:\n{sub_link}",
                            )
                return
            if order.status == PurchaseOrder.Status.UNKNOWN:
                _send_and_track(
                    raw_token,
                    bot,
                    chat_id,
                    "⚠️ پاسخ قطعی از سرور مرکزی دریافت نشد؛ سفارش نیازمند بررسی دستی است و مبلغ رزرو باقی ماند.",
                )
                return
            _send_and_track(
                raw_token, bot, chat_id, f"❌ سفارش رد شد و مبلغ آزاد گردید: {order.error_message}"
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
    matches = list(
        Customer.objects.using("control")
        .filter(reseller=reseller)
        .exclude(status="archived")
        .filter(Q(name__icontains=clean) | Q(connectix_username__icontains=clean) | Q(phone__icontains=clean))
        .order_by("-created_at")[:10]
    )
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
    rows.append([{"text": "🏠 منوی اصلی", "callback_data": "nx:menu"}])
    _send_and_track(
        raw_token, bot, chat_id, f"نتایج جست‌وجو برای «{clean}»:", markup={"inline_keyboard": rows}
    )
