<div align="center">

<img src="docs/assets/reseller-banner.svg" width="100%" alt="Nexora Reseller Platform — پنل مدیریت نمایندگی نکسورا" />

<a href="https://github.com/NexoraImen/nexora-reseller-platform/releases/latest"><img src="https://img.shields.io/github/v/release/NexoraImen/nexora-reseller-platform?style=flat-square&amp;label=release&amp;color=655FA6" alt="آخرین انتشار رسمی" /></a>
<a href="https://github.com/NexoraImen/nexora-reseller-platform/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/NexoraImen/nexora-reseller-platform/ci.yml?branch=main&amp;style=flat-square&amp;label=CI" alt="وضعیت گردش‌کار Validate در main" /></a>
<a href="https://t.me/crm_nexoravpn"><img src="https://img.shields.io/badge/Telegram-Support-655FA6?style=flat-square&amp;logo=telegram&amp;logoColor=white" alt="پشتیبانی نکسورا" /></a>
<a href="https://t.me/yanexoravpn"><img src="https://img.shields.io/badge/Telegram-Channel-A3768B?style=flat-square&amp;logo=telegram&amp;logoColor=white" alt="کانال نکسورا" /></a>

**پلتفرم مستقل و خودمیزبان مدیریت نمایندگان، مشتریان، اشتراک‌ها و گردش مالی — فارسی و راست‌چین**

[نصب روی سرور](docs/INSTALLATION.md) · [راهنمای اپراتور](docs/OPERATOR_GUIDE.md) · [مدیریت و بازیابی](docs/OPERATIONS.md) · [نصب‌های قبلی](docs/LEGACY_INSTALLATIONS.md) · [انتشارها](https://github.com/NexoraImen/nexora-reseller-platform/releases)

</div>

<div dir="rtl">

## معرفی محصول

**Nexora Reseller Platform (پنل نمایندگی نکسورا)** یک سامانهٔ خودمیزبان (Self-Hosted) و چندنماینده‌ای برای مدیریت فروش، نمایندگان، مشتریان، اشتراک‌ها و حسابداری داخلی روی سرویس بالادستی Connectix است. هر اپراتور می‌تواند این پلتفرم را روی VPS، دامنه، پایگاه‌داده و اعتبارنامهٔ API اختصاصی خود نصب کند؛ هیچ وابستگی پنهانی به سرور یا اطلاعات توسعه‌دهندهٔ اصلی وجود ندارد.

## این پلتفرم چه کاری انجام می‌دهد و برای چه کسانی مناسب است؟

- **اپراتورهای مستقل و مدیران فروش:** که یک حساب فروشندهٔ بالادستی دارند و می‌خواهند به ده‌ها نماینده پنل مجزا با سقف اعتبار، قیمت‌گذاری اختصاصی و گزارش دقیق بدهند.
- **تیم‌های فروش و نمایندگان:** که نیاز به پنل فارسی و راست‌چین برای ثبت مشتری، صدور یا تمدید اشتراک، بررسی مصرف و مدیریت کیف پول خود دارند.

## قابلیت‌های اصلی

### امکانات مدیر سیستم (Administrator)
- ایجاد و مدیریت حساب نمایندگان با **۱۵ مجوز مستقل** (دسترسی به مشتری، اشتراک، پلن، قیمت‌گذاری، کیف پول، سفارش‌ها، ربات و گزارش مالی)
- تعیین سقف تعداد مشتری و سهمیهٔ فعال برای هر نماینده
- تعریف قیمت عمده (Wholesale) و مدیریت دسترسی نمایندگان به پلن‌های بالادستی
- بررسی و تأیید یا رد درخواست‌های شارژ دستی کیف پول همراه با ثبت سند دوطرفه و گزارش ممیزی (Audit Log)
- مشاهدهٔ حساب‌های سرویس بالادستی و انتساب کنترل‌شدهٔ حساب‌های نگاشت‌نشده به نماینده/مشتری

### امکانات نماینده (Reseller)
- داشبورد فارسی RTL با پوستهٔ روشن و تیره، سازگار با موبایل و دسکتاپ، با جداسازی کامل داده در سطح پایگاه‌داده (PostgreSQL RLS)
- مدیریت مشتریان و صدور/تمدید اشتراک از مسیر سفارش امن همراه با رزرو خودکار اعتبار پیش از ارسال به سرویس بالادستی
- تعیین قیمت فروش خرده (Retail) در چارچوب مجوزهای تعریف‌شده و مشاهدهٔ حاشیه سود
- مشاهدهٔ موجودی کیف پول، ریز گردش مالی، ثبت درخواست شارژ و مدیریت ربات تلگرام اختصاصی (در صورت فعال‌بودن مجوز)

### مدیریت مشتری، اشتراک و کیف پول
- **گردش مالی دوطرفه (Double-Entry Ledger):** تمام برداشت‌ها، رزروها، آزادسازی‌ها و شارژهای تأییدشده به‌صورت ثبت تغییرناپذیر ذخیره می‌شوند؛ ثبت درخواست شارژ به‌تنهایی موجودی را افزایش نمی‌دهد.
- **محافظت در برابر سفارش‌های مبهم:** در صورت قطع ارتباط هنگام صدور، رزرو اعتبار حفظ و سفارش برای بررسی و تعیین تکلیف مدیر علامت‌گذاری می‌شود.
- **اطلاعات سرویس و اشتراک:** نمایش وضعیت اشتراک، حجم مصرفی و تاریخ انقضا بدون افشای توکن بالادستی در مرورگر.

## تصاویر محیط پنل

چهار تصویر زیر از محیط واقعی پروژه گرفته شده‌اند (داده‌های خصوصی پیش از انتشار حذف شده‌اند). تصویر بالای صفحه نشان گرافیکی محصول است.

<table>
  <tr>
    <td align="center" valign="top"><img src="docs/screenshots/reseller-permissions.png" width="340" alt="انتخاب مجوزهای نماینده در پنل نکسورا" /><br />مجوزهای نماینده</td>
    <td align="center" valign="top"><img src="docs/screenshots/wallet-summary.png" width="540" alt="خلاصهٔ کیف پول در پنل نکسورا" /><br />خلاصهٔ کیف پول</td>
  </tr>
  <tr>
    <td align="center" valign="top"><img src="docs/screenshots/service-fields.png" width="540" alt="فیلدهای سرویس مشتری در پنل نکسورا" /><br />مشخصات سرویس مشتری</td>
    <td align="center" valign="top"><img src="docs/screenshots/recharge-request.png" width="540" alt="فرم درخواست شارژ کیف پول" /><br />درخواست شارژ</td>
  </tr>
</table>

## معماری

</div>

```text
Browser → HTTPS (TLS 1.2/1.3) → Caddy → React / TypeScript (SPA)
                                   │
                           Django REST Framework (Gunicorn)
                                   │
                        Private PostgreSQL 18 (RLS, internal network)
```

<div dir="rtl">

- پایگاه‌داده فقط روی شبکهٔ داخلی Docker (`internal: true`) در دسترس است و روی اینترنت باز نمی‌شود.
- توکن سرویس بالادستی و توکن ربات‌های تلگرام (رمزگذاری‌شده با Fernet) فقط در سمت سرور نگهداری می‌شوند و هرگز به فرانت‌اند ارسال نمی‌شوند.

## پیش‌نیازهای نصب روی VPS

| پیش‌نیاز | حداقل مقدار |
|---|---|
| سیستم‌عامل | Ubuntu 22.04/24.04 یا Debian 11/12 (معماری `amd64` یا `arm64`) |
| منابع سرور | حداقل ۲ گیگابایت RAM و ۵ گیگابایت فضای آزاد دیسک |
| دامنه و DNS | دامنهٔ عمومی با رکورد `A` (و در صورت نیاز `AAAA`) متصل به همین VPS |
| شبکه و پورت | اینترنت خروجی و پورت‌های ورودی آزاد TCP `80` و `443` (UDP `443` اختیاری برای HTTP/3) |
| دسترسی و اعتبارنامه | دسترسی `root` یا `sudo` و توکن مجاز سرویس API بالادستی شما |

> **وضعیت انتشار — ۱۰ دسامبر ۲۰۲۶:** آخرین Release عمومی `v0.1.2` است که از مسیر قدیمی `/opt/nexora-panel` و فرمان `nexora` استفاده می‌کند. نصب‌کنندهٔ مستقل `/opt/nexora-reseller-platform` و فرمان `nexora-reseller` در این شاخه آماده شده‌اند و پس از تأیید و انتشار نسخهٔ بعدی از طریق فرمان `main` در دسترس خواهند بود. اگر از قبل نصبی در `/opt/nexora-panel` دارید، ابتدا [راهنمای نصب‌های قبلی](docs/LEGACY_INSTALLATIONS.md) را بخوانید.

## نصب سریع

روی یک VPS تازهٔ Ubuntu یا Debian:

</div>

```bash
curl --proto '=https' --tlsv1.2 -fsSL https://raw.githubusercontent.com/NexoraImen/nexora-reseller-platform/main/install.sh | sudo bash
```

<div dir="rtl">

نصب‌کنندهٔ ۸ مرحله‌ای موارد زیر را به‌صورت تعاملی و امن انجام می‌دهد:
1. بررسی سیستم‌عامل و معماری و دریافت دامنه، نام کاربری مدیر اولیه، نشانی پایهٔ API بالادستی و توکن API (ورودی مخفی)
2. بررسی DNS دامنه و تطبیق با IP عمومی سرور
3. بررسی RAM، فضای دیسک و تداخل پورت‌های `80` و `443` (بدون توقف سرویس‌های دیگر یا تغییر بی‌اجازهٔ فایروال)
4. نصب Docker و افزونهٔ Compose در صورت نیاز
5. تولید خودکار رازهای تصادفی در `.env` با دسترسی `0600` و شناسهٔ ایزولهٔ `COMPOSE_PROJECT_NAME=nexora-reseller`
6. ساخت imageها، راه‌اندازی PostgreSQL و اجرای migrationها
7. ساخت حساب مدیر اولیه (رمز مخفی حداقل ۱۲ نویسه) و بررسی فقط‌خواندنی اتصال API
8. نصب فرمان `nexora-reseller` و انتظار برای صدور واقعی گواهی HTTPS و پاسخ `/health/ready`

راهنمای گام‌به‌گام نصب، تنظیمات اولیه و اتصال API در [docs/INSTALLATION.md](docs/INSTALLATION.md) و [docs/OPERATOR_GUIDE.md](docs/OPERATOR_GUIDE.md) قرار دارد.

## مدیریت روزانه، پشتیبان‌گیری و بازیابی

</div>

```bash
sudo nexora-reseller status                          # وضعیت کانتینرها و آمادگی واقعی HTTPS
sudo nexora-reseller url                             # نشانی پنل
sudo nexora-reseller logs [app|web|db]               # مشاهدهٔ لاگ سرویس‌ها
sudo nexora-reseller restart                         # راه‌اندازی مجدد برنامه و وب‌سرور
sudo nexora-reseller backup                          # تهیه و اعتبارسنجی پشتیبان پایگاه‌داده
sudo nexora-reseller restore <file> --confirm-restore # بازیابی امن همراه با پشتیبان ایمنی خودکار
sudo nexora-reseller doctor                          # گزارش تشخیصی پاک‌سازی‌شده (بدون رازها)
```

<div dir="rtl">

برای تعویض امن توکن یا نشانی API بالادستی بدون دست‌زدن به رازهای دیگر:

</div>

```bash
cd /opt/nexora-reseller-platform
sudo bash scripts/configure-api-token.sh
```

<div dir="rtl">

## به‌روزرسانی و عیب‌یابی

فرمان خودکار `update` در CLI پیاده‌سازی نشده است تا کنترل کامل نسخهٔ کد، migrationها و پشتیبان قبل از ارتقا در اختیار اپراتور بماند. رویهٔ ایمن به‌روزرسانی، بازیابی، عیب‌یابی نصب ناقص و کار با چند نصب مستقل در [docs/OPERATIONS.md](docs/OPERATIONS.md) شرح داده شده است.

## امنیت

- فایل `.env` با دسترسی `0600` ذخیره می‌شود و در بازنصب بازنویسی نمی‌شود؛ حتماً یک نسخهٔ رمزگذاری‌شده از آن را خارج از VPS نگه دارید.
- رمزهای عبور با Argon2 هش می‌شوند و حداقل ۱۲ نویسه دارند؛ کوکی‌های نشست `HttpOnly` و `Secure` هستند و HSTS فعال است.
- دانلود انتشار در `install.sh` پیش از اجرا با `sha256sum --check` و نشانگر `installer-identity` اعتبارسنجی می‌شود.
- هرگز `.env`، توکن API، کلید خصوصی، رمز عبور یا فایل خام پشتیبان را در گیت‌هاب یا پیام پشتیبانی ارسال نکنید.

## توسعه و آزمون

آزمون‌های بک‌اند به PostgreSQL و متغیرهای محیط آزمون نیاز دارند؛ گردش‌کار کامل در [ci.yml](.github/workflows/ci.yml) قرار دارد. ساخت فرانت‌اند:

</div>

```bash
cd frontend
npm ci
npm run build
```

<div dir="rtl">

## پشتیبانی و مجوز

- [پشتیبانی مشتریان در تلگرام](https://t.me/crm_nexoravpn)
- [کانال رسمی نکسورا](https://t.me/yanexoravpn)
- [ثبت گزارش مشکل در گیت‌هاب](https://github.com/NexoraImen/nexora-reseller-platform/issues)

پیش از تماس با پشتیبانی، خروجی `sudo nexora-reseller check` را بررسی و اطلاعات خصوصی را حذف کنید. شرایط توزیع و استفادهٔ تجاری تابع تصمیم مالک مخزن است (در حال حاضر فایل `LICENSE` تعریف نشده است).

</div>
