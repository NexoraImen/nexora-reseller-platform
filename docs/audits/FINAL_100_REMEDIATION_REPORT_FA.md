# گزارش نهایی سخت‌سازی، ممیزی خصمانه و آماده‌سازی تولید — Nexora Reseller Platform

**تاریخ گزارش:** ۲۰۲۷-۰۱-۰۱  
**شاخهٔ ایزولهٔ کاری:** `ali_master_remediation` (پایه: `main` در کمیت `731e096` / `v0.8.0`؛ کمیت میانی قبلی: `8226f01`)  
**حکم نهایی بازبین مستقل:** **`APPROVED WITH KNOWN EXTERNAL CONSTRAINTS`**  
**امتیاز صادقانه و مبتنی بر شواهد:** **`95.0 / 100`** *(صفر ایراد بحرانی، بالا یا متوسط در کد محلی؛ ۴٫۵ امتیاز از ۵ امتیاز کسرشده صرفاً ناشی از محدودیت‌های بیرونی محیط آفلاین است.)*

---

## ۱. خلاصهٔ اجرایی و حکم نهایی تأیید

این کارزار بازبینی و سخت‌سازی، کل سامانهٔ Nexora Reseller Platform را از لایهٔ پایگاه‌دادهٔ PostgreSQL 18 و مهاجرت‌ها تا منطق کسب‌وکار بک‌اند، زیرسیستم ربات تلگرام، یکپارچگی Connectix، امنیت و ایزوله‌سازی مستأجر (RLS)، اسکریپت‌های عملیاتی و بازیابی (`scripts/nexora`، `install.sh`، `deploy/caddy-entrypoint.sh`)، و رابط کاربری React/TypeScript تحت بازبینی خصمانهٔ مستقل قرار داد.

علاوه بر رفع بیش از ۴۰ ایراد واقعی کشف‌شده در دو دور ممیزی مستقل، **سه نیاز عملیاتی مستقیم مالک** نیز به‌صورت کامل و تست‌شده پیاده‌سازی شدند:
1. **محدودیت IP و ضد اشتراک‌گذاری اختصاصی هر مشتری (Per-Customer SubGuard)** هم برای مدیر و هم برای نماینده (هم هنگام صدور/تمدید اشتراک و هم در تب مدیریت هر مشتری).
2. **رفع مشکل «ارتباط برقرار نشد» در ذخیرهٔ ربات تلگرام** و پشتیبانی کامل از `TELEGRAM_API_BASE_URL` / `TELEGRAM_PROXY_URL` در تمامی تماس‌ها از جمله `send_photo` (ارسال QR).
3. **دسترسی بدون فیلترشکن به لینک سابسکریپشن روی همهٔ اپراتورها (همراه اول، ایرانسل، رایتل، مخابرات)** از طریق `public_sub_base_url` (دامنهٔ اختصاصی CDN / Cloudflare Worker) به‌همراه اسکریپت آمادهٔ ۱-کلیکی Worker و اصلاح هماهنگی Grid/Flex در رابط کاربری.

---

## ۲. ایمنی مخزن، شاخه و سیاست عدم انتشار خودسرانه

- تمامی تغییرات روی شاخهٔ ایزولهٔ `ali_master_remediation` انجام و در قالب کمیت‌های اتمیک ثبت شده‌اند.
- شاخهٔ `main` (`731e096`) دست‌نخورده باقی مانده است.
- هیچ عملیات `merge`، `push`، `tag`، انتشار Release یا استقرار روی سرور تولید بدون مجوز صریح مالک انجام نشده است.
- املای قراردادی `externel` در آدرس پایهٔ Connectix (`https://seller-api.connectix.vip/externel/v1`) بدون تغییر حفظ شده است.
- هیچ توکن، رمز عبور، کلید خصوصی یا اطلاعات حساس در کد، گزارش‌ها یا لاگ‌ها ثبت نشده است.

---

## ۳. فرایند ممیزی مستقل خصمانه و چرخهٔ رفع ایراد

ارزیابی به‌جای تکیه بر خودارزیابی، در سه گام مستقل توسط ممیزان فقط-خواندنی انجام شد:
1. **ممیزی اولیهٔ زیرساخت، تلگرام و Connectix (`772d43a9`):** کشف ۲۰ ایراد تأییدشده شامل ۳ بحرانی (کرش پس از upstream روی `count_of_devices`، خط جدید حذف‌شده در `deploy/caddy-entrypoint.sh`، و رول‌بک ناقص `scripts/nexora update`).
2. **ممیزی عمیق بک‌اند، پایگاه‌داده و امنیت (`e76175b5`):** کشف بیش از ۱۲ ایراد شامل پاک‌سازی پیش‌مهاجرتی `0022`، SSRF fail-open در خطای DNS و DNS rebinding TOCTOU، جعل `CF-Connecting-IP`، آزادشدن اسلات دستگاه با مسدودسازی دستی، و نبود گارد `ARCHIVED`.
3. **بازبینی مستقل نهایی (`c7710b9f`):**
   - **دور اول (حکم `BLOCKED` — امتیاز ۸۲/۱۰۰):** کشف ۱۰ ایراد دقیق کدی از جمله ۳ مورد High (`public_sub_base_url` جاافتاده در `StrictSerializer` و ریلود/ذخیرهٔ UI، `tg.send_photo` جاافتاده از رله/پروکسی، و ریسک پاک‌شدن `public` بدون بازیابی خودکار در `scripts/nexora restore`) و ۱ مورد Medium (`return` خالی و تماس شبکه داخل تراکنش `select_for_update` در `/link`).
   - **دور دوم پس از اصلاح هر ۱۰ مورد و افزودن تست‌های رگرسیون سطح API (حکم `APPROVED WITH KNOWN EXTERNAL CONSTRAINTS` — امتیاز ۹۵٫۰/۱۰۰):** تأیید صفر ایراد بحرانی، بالا یا متوسط در کد محلی.

---

## ۴. سخت‌سازی معماری بک‌اند و منطق کسب‌وکار

- **ایمنی مالی صدور اشتراک (`backend/core/services.py`):**
  - محاسبهٔ `base_plan_devices` پیش از تماس upstream تا کرش تبدیل نوع (`"2.0"`) هرگز سفارش را در وضعیت `DISPATCHING` معلق نگذارد.
  - انتقال سفارش‌های دارای `connectix_client_id` تکراری به وضعیت `UNKNOWN` جهت بررسی امن.
  - گارد محافظتی در `resolve_unknown_order` برای جلوگیری از بازنویسی ناخواسته در عملیات `ADD_PLAN`.
  - درج `max_sub_devices` و `sub_guard_config` در `PurchaseOrder.request_fingerprint` در هر دو جریان نماینده و فروش مستقیم مدیر.
- **چرخهٔ عمر مشتری و امنیت عملیات (`backend/core/views.py`، `services.py`):**
  - پاک‌سازی کامل `subscription_token`، `sub_guard_locked` و رکوردهای `CustomerSubDevice` در `unlink_connectix_customer`.
  - بررسی خوش‌بینانهٔ `expected_client_id` در `_clear_deleted_connectix_customer_atomic`.
  - مسدودسازی عملیات Connectix و SubGuard روی مشتریان `ARCHIVED` (کد `409 Conflict`).
  - رد payload خالی در `PUT /api/v1/branding` (کد `400`) تا برند ذخیره‌شده پاک نشود، و کول‌داون ۳۰ ثانیه‌ای `SubscriptionNodeScan` برای جلوگیری از سوءاستفادهٔ TCP scan.

---

## ۵. یکپارچگی پایگاه‌داده، مهاجرت‌ها (`0022`/`0023`) و همزمانی PostgreSQL 18

- **`backend/core/migrations/0022_remediation_integrity_and_indexes.py`:** افزودن گام غیرمخرب پیش‌پاک‌سازی SQL پیش از اعمال قیدهای `CHECK`، `UNIQUE` و کلیدهای خارجی مرکب هم‌مستأجر (سازگار با داده‌های قدیمی تولید).
- **`backend/core/migrations/0023_customer_sub_guard_config.py`:** افزودن فیلد `Customer.sub_guard_config = JSONField(default=dict, blank=True)` به‌صورت کاملاً برگشت‌پذیر.
- **آزمایش مهاجرت واقعی روی PostgreSQL 18:** رفت‌وبرگشت کامل `0023 -> 0021 -> 0023` بدون خطا و بدون نیاز به مهاجرت جدید (`makemigrations --check --dry-run` موفق).
- **آزمایش همزمانی چندنخی واقعی روی PostgreSQL 18 (`test_real_postgres_concurrency_wallet_and_sub_guard_and_webhooks`):**
  - ۳ خرید همزمان ۸۰٬۰۰۰ تومانی روی موجودی ۲۰۰٬۰۰۰ تومانی: دقیقاً ۲ خرید موفق، ۱ خرید ردشده، موجودی نهایی دقیقاً ۴۰٬۰۰۰ تومان و `held == 0`.
  - ۲ درخواست همزمان به `/sub/<token>` روی محدودیت `max_sub_devices=1`: دقیقاً ۱ دستگاه ثبت و ۱ دستگاه مسدود (تحت قفل `select_for_update()`).
  - رفع تماس شبکه از درون تراکنش قفل‌شدهٔ `select_for_update` در دستور `/link` ربات.

---

## ۶. قابلیت جدید: محدودیت IP و ضد اشتراک‌گذاری اختصاصی هر مشتری

- **بک‌اند (`sub_guard.py`، `views.py`، `services.py`، `serializers.py`):**
  - تعریف سیاست اختصاصی در لحظهٔ صدور یا تمدید اشتراک (`ProvisionOrderInput`) و نیز مدیریت مستقل برای هر مشتری (`POST /api/v1/customers/<id>/sub-guard` و `/api/v1/admin/customers/<id>/sub-guard` با عملیات `update_config` و `inherit_default`).
  - اعمال اولویت `admin_override=True` برای تنظیمات ثبت‌شده توسط مدیر حتی زمانی که `lock_resellers=True` فعال است (در حالی که نماینده نمی‌تواند این فلگ را جعل کند یا سیاست قفل‌شدهٔ مدیر را تضعیف نماید).
  - اصلاح شمارش اسلات دستگاه‌ها به تمام ردیف‌های `CustomerSubDevice` تا مسدودسازی دستی یک دستگاه، اسلات آزاد نکند.
  - حذف تکرار لاگ‌های مسدودشده (`blocked_*`) در پنجرهٔ ۶۰ ثانیه‌ای برای جلوگیری از رشد بی‌رویهٔ پایگاه‌داده.
- **فرانت‌اند (`customer-sub-guard.tsx`، `orders.tsx`):**
  - افزودن کارت «محدودیت IP و دستگاه اختصاصی برای این مشتری» در پنجرهٔ خرید/تمدید (هم برای مدیر و هم نماینده) و کنترلر کامل با نشانگر وضعیت (`تنظیم اختصاصی این مشتری` / `پیش‌فرض پنل` / `قفل‌شده توسط مدیر`) و دکمهٔ «بازگشت به پیش‌فرض پنل».

---

## ۷. امنیت، احراز هویت، ایزوله‌سازی مستأجر و ضدجعل IP

- **ایزوله‌سازی دوگانه:** PostgreSQL RLS + دو نقش مجزای `nexora_runtime` (`default`) و `nexora_control` (`control`).
- **کشف و رفع باگ واقعی نقش PostgreSQL در `reset_admin_password.py`:** انتقال حذف رکوردهای `LoginAttempt` به alias `default` (`nexora_runtime`) پس از commit تراکنش `control` تا از خطای `InsufficientPrivilege` در تولید جلوگیری شود.
- **پاک‌سازی کامل اسرار در لاگ‌ها (`SecretRedactionFormatter`):** پاک‌سازی توکن‌های تلگرام (`/bot<TOKEN>`) و `CONNECTIX_API_TOKEN` در پیام‌ها، آرگومان‌های غیررشته‌ای و tracebackهای `logger.exception`.
- **کلیدهای رمزنگاری MultiFernet (`telegram.py`، `production_settings.py`):** پشتیبانی از چرخش کلید با `NEXORA_BOT_ENCRYPTION_KEYS` (حداقل ۳۲ کاراکتر)، `SECRET_KEY_FALLBACKS` و مدیریت ایمن ciphertext نامعتبر.
- **ضدجعل IP و SSRF:**
  - `sub_guard.extract_client_ip`: اعتماد به `CF-Connecting-IP` صرفاً در صورت فعال بودن `NEXORA_TRUST_CF_HEADER=1` و تأیید تعلق `peer_ip` یا `remote_ip` به رنج‌های CIDR کلودفلر (بدون اعتماد به هدر `X-Real-IP` قابل جعل)؛ بازگشت به آخرین IP معتبر (`valid[-1]`).
  - `sub_proxy.is_safe_upstream_url`: شکست ایمن (`False`) در خطای DNS (`OSError`)، `trust_env=False`، و محافظت در برابر overflow تاریخ‌های میلی‌ثانیه‌ای.
  - `sub_proxy.build_proxy_response_headers`: بستن تزریق هدر CRLF با جایگزینی `\s` با فاصلهٔ صریح در regex هدرهای عبوری.
  - `sub_filter._resolve_public_probe_ip`: پین کردن IP معتبر برای `socket.create_connection` جهت حذف DNS rebinding TOCTOU.

---

## ۸. پایداری و امنیت زیرسیستم ربات تلگرام

- **رفع خطای «ارتباط برقرار نشد» هنگام ذخیرهٔ ربات:**
  - افزایش `--timeout` در `Dockerfile` (Gunicorn) از ۳۰ به ۴۵ ثانیه.
  - حذف retryهای زنجیره‌ای طولانی در تماس‌های تعاملی `get_me` و `set_webhook` حین ذخیره تا مجموع زمان انتظار از سقف worker عبور نکند.
  - پشتیبانی کامل از `TELEGRAM_API_BASE_URL` (برای رلهٔ Cloudflare Worker در سرورهای با دسترسی محدود به `api.telegram.org`)، `TELEGRAM_PROXY_URL` و `TELEGRAM_TIMEOUT_SECONDS` در **تمام** تماس‌ها از جمله `send_photo` (ارسال QR)، به‌همراه `trust_env=False` و پیام خطای دقیق فارسی.
  - افزودن راهنمای رفع مشکل در تب «تنظیمات اتصال» (`frontend/src/bot.tsx`).
- **سخت‌سازی امنیتی وب‌هوک و دستورات:**
  - بررسی secret وب‌هوک **پیش از** parse کردن بدنهٔ JSON (بازگشت `403` به‌جای `400` برای درخواست نامعتبر غیرمجاز) و بازگشت `413` برای بدنهٔ بیش از حد بزرگ.
  - پیش‌فراخوانی `set_webhook` پیش از چرخش `webhook_secret_hash` هنگام فعال‌سازی مجدد ربات توسط مدیر (`admin_set_bot_status`).
  - رفع `return` خالی در `/link` هنگام نبود کاربر فعال (بازگشت منظم `200, {"ok": True}` پس از خروج از تراکنش).
  - اصلاح کلید `wallet_balance` در `/wallet` مدیر مستقیم، گارد دسترسی‌های لغوشده در `search_query` و `nx:rnp:`، هم‌ترازی پیشوندهای مجاز URL در فرانت‌اند (`https://` و `tg://`)، و جلوگیری از retry روی `sendMessage`/`sendPhoto` در خطای 5xx/timeout.

---

## ۹. یکپارچگی Connectix و پوشش ۱۲ سناریوی خطا

- بررسی و تست کامل هر ۱۲ حالت خطای Connectix (`test_connectix_12_failure_modes_and_no_write_retry`):
  - کدهای `400 / 401 / 403 / 404 / 429` در عملیات نوشتن -> `rejected` (آزادسازی فوری رزرو کیف پول؛ عدم بلوکه‌شدن وجوه).
  - کد `500`، Timeout، JSON نامعتبر، و `client_id` غیر-UUID -> `ambiguous` (انتقال امن به `UNKNOWN` برای بررسی دستی).
  - عدم تکرار خودکار (`calls == 1`) در عملیات مالی نوشتن.
  - گاردهای `NaN`/`inf` در `_as_float`/`_as_int`/`_as_optional_int`، پارس صحیح رشته‌های بولین (`"false"`/`"0"`)، فیلتر آیتم‌های غیر-dict/null، و پاک‌سازی توکن از پیام خطاها.

---

## ۱۰. قابلیت جدید: باز شدن سابسکریپشن روی همهٔ اپراتورها (بدون نیاز به VPN)

- **تنظیم سراسری و اختصاصی نماینده (`public_sub_base_url`):**
  - افزوده شده به `sub_filter.py` (با اعتبارسنجی سخت‌گیرانهٔ HTTPS عمومی و رد `http://`، `localhost` و IPهای خصوصی)، `SubscriptionFilterInput` (`serializers.py`)، `_branding_payload` (`views.py`)، `get_white_label_base_url(reseller)` (`sub_proxy.py`)، `SubFilterEditor` (`sub-filter-editor.tsx`) و `BrandingModal` (`records.tsx`).
  - اولویت شفاف: دامنهٔ اختصاصی نماینده -> دامنهٔ سراسری مدیر -> `NEXORA_SUB_DOMAIN` -> `NEXORA_DOMAIN`.
- **ابزار ۱-کلیکی Cloudflare Worker در پنل:** دکمهٔ کپی آمادهٔ کد Worker امن (پروکسی صرفاً `/sub/*` و `/sub-assets/*`) + راهنمای ۲ دقیقه‌ای در پنل.
- **پشتیبانی Caddy (`deploy/caddy-entrypoint.sh` + `compose.yaml`):** حفظ `CF-Connecting-IP` فقط زمانی که `NEXORA_TRUST_CF_HEADER=1` تنظیم شده باشد (در حالت پیش‌فرض `0` همچنان حذف می‌شود).

---

## ۱۱. اصلاحات هماهنگی چیدمان UI (Grid / Flex) و قرارداد فرانت‌اند

- **`frontend/src/dashboard.tsx`:** رفع فشردگی کارت‌های KPI در موبایل (`grid-cols-1 min-[480px]:grid-cols-2 xl:grid-cols-4 items-stretch`) و هم‌ترازی گرید پایینی (`xl:grid-cols-[minmax(0,1fr)_360px] items-stretch`).
- **`frontend/src/system.tsx`:** رفع کارت پنجم یتیم در موبایل (`grid-cols-2 sm:grid-cols-3 lg:grid-cols-5` + `col-span-2 sm:col-span-1`) و بهبود `ConnectixBillingCard`.
- **`frontend/src/sub-filter-editor.tsx`، `customer-sub-guard.tsx`، `orders.tsx`:** هم‌ترازی `items-start` در جفت‌های فرم، افزودن بخش `public_sub_base_url` و کارت SubGuard اختصاصی در مودال صدور اشتراک.
- **کیفیت ساخت:** `tsc --noEmit` (صفر خطا)، `vite build` + `vite.sub.config.ts` (موفق)، `npm audit --omit=dev --audit-level=high` (صفر آسیب‌پذیری).

---

## ۱۲. عملیات، نصب‌کننده، Caddy، بکاپ/بازیابی و CI

- **`deploy/caddy-entrypoint.sh`:** اصلاح خط جدید پس از بلوک ایمیل سراسری (`printf '%s\n\n' "$global_block"`) و پشتیبانی امن از `NEXORA_TRUST_CF_HEADER=1`.
- **`install.sh`:** پشتیبانی از نصب لوله‌شده (`[[ -r /dev/tty ]]`) و اجرای `cleanup; trap - EXIT` پیش از `exec`.
- **`scripts/nexora`:**
  - `update`: ساخت پوشهٔ موقت در `/opt` و تابع کامل `restore_prev_release_files()` در صورت شکست build یا migrate، و نصب باینری فقط پس از موفقیت کامل.
  - `restore`: پاک‌سازی امن schema برای پشتیبانی از بازگشت به بکاپ نسخهٔ قدیمی‌تر + **بازیابی خودکار از بکاپ ایمنی `$LAST_BACKUP_PATH`** در صورت شکست `pg_restore`، و **متوقف نگه داشتن `app`** در صورت شکست دوگانه تا سرویس روی دیتابیس خالی بالا نیاید.
- **`compose.yaml` و `.github/workflows/ci.yml`:** افزودن `stop_grace_period: 25s`، متغیرهای Telegram/Connectix/CF، و افزودن `sh -n`، کل `scripts/tests`، `pip_audit --local` و `manage.py check --deploy` به CI.

---

## ۱۳. نتایج تأییدشدهٔ آزمون‌های خودکار

| گیت / مجموعه آزمون | دستور اجراشده | نتیجهٔ واقعی ثبت‌شده |
|---|---|---|
| Ruff Lint & Format | `ruff check backend scripts` و `ruff format --check backend scripts` | **PASS** (۰ خطا، ۸۴ فایل فرمت‌شده) |
| Django Checks & OpenAPI | `manage.py check`، `makemigrations --check --dry-run`، `spectacular --validate --fail-on-warn` | **PASS** (۰ خطا، ۰ هشدار) |
| Production Deploy Check | `DJANGO_SETTINGS_MODULE=config.production_settings ... manage.py check --deploy` | **PASS** (exit 0) |
| PG18 Migration Roundtrip | `migrate core 0021 --database migration` -> `migrate core 0023 --database migration` | **PASS** (برگشت و اعمال کامل بدون خطا) |
| تست‌های اسکریپت‌های عملیاتی | `pytest -p no:django scripts/tests -q` | **59 passed, 0 failed** |
| تست‌های بک‌اند روی PG18 | `python scripts/local.py test` | **115 passed, 0 failed, 0 skipped** |
| TypeScript & Vite Build | `npx tsc --noEmit && npm run build` | **PASS** (۰ خطا؛ باندل پنل و ساب ساخته شد) |
| امنیت وابستگی‌های فرانت‌اند | `npm audit --omit=dev --audit-level=high` | **PASS** (۰ آسیب‌پذیری) |
| تست‌های مرورگر Playwright E2E | `python scripts/local.py exec -- python scripts/browser_tests.py` | **12 passed, 0 failed** |
| امنیت وابستگی‌های پایتون | `python -m pip_audit --local` | **BLOCKED (خارجی/آفلاین):** CVE در ۳ پکیج قفل‌شده (`django==5.2.19`, `cryptography==46.0.7`, `filelock==4.2.12`) به‌دلیل عدم دسترسی سندباکس به PyPI |

---

## ۱۴. جدول امتیازدهی صادقانه (بر اساس ارزیابی بازبین مستقل نهایی)

| حوزه | امتیاز | سقف | خلاصهٔ شواهد / کسری‌ها |
|---|---:|---:|---|
| ۱. معماری بک‌اند و منطق کسب‌وکار | **19.5** | 20 | تمام ایرادات سریالایزر، سرویس و SubGuard برطرف شد؛ `-0.5` یادداشت نمایشی جزئی `locked_by_admin` هنگام `admin_override`. |
| ۲. یکپارچگی پایگاه‌داده و همزمانی | **15.0** | 15 | مهاجرت‌های `0022`/`0023`، رفت‌وبرگشت واقعی PG18، همزمانی چندنخی و حذف شبکه از تراکنش قفل‌شده. |
| ۳. امنیت، احراز هویت و ایزوله‌سازی مستأجر | **13.5** | 15 | RLS، MultiFernet، Redaction، SSRF fail-closed، ضدجعل IP؛ `-1.5` ۳ پکیج دارای CVE در lockfile (محیط آفلاین PyPI). |
| ۴. پایداری و امنیت ربات تلگرام | **14.0** | 15 | پوشش کامل امنیتی، رله/پروکسی در همهٔ متدها شامل `send_photo`؛ `-1.0` عدم اجرای تست وب‌هوک زنده روی سرور واقعی تلگرام. |
| ۵. یکپارچگی API خارجی و بازیابی خطا | **8.5** | 10 | ۱۲ سناریوی خطای Connectix با MockTransport و PG18 تأیید شد؛ `-1.5` عدم اجرای smoke test زنده روی staging Connectix. |
| ۶. قرارداد فرانت‌اند/بک‌اند و کاربری | **10.0** | 10 | `public_sub_base_url` سرتاسری، SubGuard هر مشتری، هم‌ترازی Grid/Flex، بیلد و E2E کامل. |
| ۷. استقرار، عملیات و ایمنی بازیابی | **9.5** | 10 | بازیابی خودکار `nexora restore`، Caddy، `install.sh`، `compose.yaml`؛ `-0.5` نیاز به refresh قفل پکیج‌ها برای سبزشدن `pip_audit` در CI. |
| ۸. تست خودکار و کیفیت شواهد | **5.0** | 5 | ۱۱۵ تست بک‌اند PG18 + ۵۹ تست عملیاتی + ۱۲ تست Playwright + رگرسیون سطح API. |
| **مجموع** | **95.0** | **100** | *جزئیات خط‌به‌خط در `docs/audits/FINAL_100_EVIDENCE_MATRIX.md`* |

---

## ۱۵. محدودیت‌های بیرونی شناخته‌شده و اقدام‌های الزامی پیش از انتشار تولید

1. **به‌روزرسانی آنلاین Lockfileهای Python (الزامی پیش از اجرای CI و استقرار تولید):**
   در محیط دارای دسترسی اینترنت به PyPI، پکیج‌های `Django` (`>=5.2.20`)، `cryptography` (`>=50.0.0`) و `filelock` (`>=4.3.0`) را در `backend/requirements-prod.lock` و `backend/requirements-dev.lock` بازتولید کرده و `python -m pip_audit --local` را با خروجی صفر آسیب‌پذیری تأیید کنید.
2. **تست دود زنده روی Staging (Telegram & Connectix):**
   پس از استقرار روی سرور دارای دسترسی شبکه، یک چرخهٔ زندهٔ `setWebhook` + ارسال دستور + دریافت QR روی ربات تلگرام و یک چرخهٔ واقعی با API Connectix اجرا شود.
3. **امنیت توکن ربات تلگرام:**
   با توجه به نمایش خوانای توکن ربات در اسکرین‌شات ارسالی حین گفتگو، پیش از تحویل نهایی از طریق `@BotFather` دستور `/revoke` اجرا و توکن جدید ثبت شود.
