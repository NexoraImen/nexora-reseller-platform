# Nexora | پنل مدیریت نمایندگی و مشتریان

![نکسورا](https://raw.githubusercontent.com/NexoraImen/nexora-reseller-platform/main/frontend/public/favicon.svg)

**مدیریت مشتریان، نمایندگان، اشتراک‌ها و گردش مالی در یک پنل فارسی و راست‌چین.** نکسورا با Django REST Framework، PostgreSQL، React و TypeScript ساخته شده و برای VPS از Docker Compose و Caddy استفاده می‌کند.

[دریافت آخرین نسخه](https://github.com/NexoraImen/nexora-reseller-platform/releases/latest) · [راهنمای نصب](docs/INSTALLATION.md) · [پشتیبانی مشتریان](https://t.me/crm_nexoravpn) · [کانال نکسورا](https://t.me/yanexoravpn)

## امکانات

- پنل‌های مدیر و نماینده با مجوزهای قابل تنظیم و جداسازی دادهٔ هر نماینده
- مدیریت مشتری و اشتراک با مسیر سفارش، رزرو اعتبار و ثبت گردش کیف پول
- طرح‌ها، قیمت‌گذاری، گزارش‌ها، ربات تلگرام و درخواست شارژ دستی
- رابط فارسی RTL با پوستهٔ روشن و تیره و سازگار با موبایل
- PostgreSQL با نقش‌های محدود، سیاست‌های جداسازی ردیف و ثبت رویدادهای حساس
- نصب روی سرور با ساخت خودکار رازها و گواهی HTTPS توسط Caddy

## تصاویر پنل

تصاویر واقعی نمونه از محیط پروژه‌اند؛ داده‌های متغیر و خصوصی از آن‌ها حذف شده است.

| مجوزهای نماینده | کیف پول |
|:--:|:--:|
| ![مجوزهای نماینده](docs/screenshots/reseller-permissions.png) | ![خلاصه کیف پول](docs/screenshots/wallet-summary.png) |

| مشخصات سرویس | درخواست شارژ |
|:--:|:--:|
| ![فیلدهای سرویس مشتری](docs/screenshots/service-fields.png) | ![فرم درخواست شارژ](docs/screenshots/recharge-request.png) |

## نصب سریع

نصب‌کنندهٔ نسخهٔ فعلی را از شاخهٔ اصلی می‌گیرد و آخرین Release رسمی را دریافت می‌کند. فرمان روی VPS تازهٔ Ubuntu یا Debian اجرا می‌شود:

```bash
curl --proto '=https' --tlsv1.2 -fsSL https://raw.githubusercontent.com/NexoraImen/nexora-reseller-platform/main/install.sh | sudo bash
```

یا دامنه را از قبل تعیین کنید:

```bash
curl --proto '=https' --tlsv1.2 -fsSL https://raw.githubusercontent.com/NexoraImen/nexora-reseller-platform/main/install.sh | sudo bash -s -- --domain panel.example.org
```

آماده داشته باشید: دامنهٔ عمومی، دسترسی `root`/`sudo`، حداقل ۲ گیگابایت RAM، ۵ گیگابایت فضای آزاد، ورودی TCP پورت‌های `80` و `443` و توکن API مجاز. تنظیم DNS و فایروال پنل ارائه‌دهندهٔ VPS باید از قبل انجام شوند. راهنمای کامل، مراحل، ورودی امن، پیش‌نیازهای TLS و بازیابی در [راهنمای نصب](docs/INSTALLATION.md) آمده است.

نصب‌کننده Docker و Compose را در صورت نیاز نصب می‌کند، رازهای تازه می‌سازد، پایگاه‌داده و مهاجرت‌ها را آماده می‌کند، مدیر اولیه را می‌سازد و سلامت سرویس، پاسخ HTTPS و گواهی TLS را بررسی می‌کند. توکن API و رمز مدیر با ورودی مخفی گرفته می‌شوند. اتصال API با درخواست فقط‌خواندنی سنجیده می‌شود. نصب واقعی به آماده‌بودن DNS، دسترسی پورت‌ها و معتبر بودن توکن وابسته است.

## عملیات و نگهداری

پس از نصب، پروژه در `/opt/nexora-panel` قرار می‌گیرد:

```bash
cd /opt/nexora-panel
sudo docker compose ps
sudo docker compose logs --tail=100 app web db
```

راهنمای [مدیریت سرویس، پشتیبان‌گیری، بازیابی و ادامهٔ نصب ناقص](docs/OPERATIONS.md) را پیش از نگهداری بخوانید. قبل از ارتقا پشتیبان پایگاه‌داده تهیه کنید؛ یک نسخهٔ پشتیبان روی همان VPS جایگزین نسخهٔ خارج از سرور نیست.

## معماری

```text
مرورگر ── HTTPS ── Caddy ── React / Django REST Framework
                                 │
                          PostgreSQL خصوصی
```

دادهٔ پایگاه‌داده به شبکهٔ عمومی منتشر نمی‌شود. توکن سرویس فقط در بک‌اند قرار می‌گیرد و برای کد مرورگر ارسال نمی‌شود.

## امنیت و محدودیت‌ها

درخواست شارژ به‌معنای تأیید پرداخت نیست. فروش واقعی، پذیرش پرداخت، ربات عمومی و عملیات تولید باید بر اساس قرارداد تجاری، آزمون بازیابی، پایش و پیکربندی امن سرویس‌های بیرونی جداگانه ارزیابی شوند. قطع ارتباط هنگام عملیات صدور می‌تواند نتیجهٔ نامشخص بسازد و سفارش برای بررسی مدیر در انتظار می‌ماند. جزئیات در [گزارش بررسی](docs/COMPLETION_REVIEW.md) و [ریسک‌های فنی](docs/TECHNICAL_RISKS.md) است.

هرگز `.env`، رمز، توکن، کلید خصوصی یا فایل پشتیبان خام را در مخزن یا گفتگو منتشر نکنید. پیش از انتشار عمومی کد یا استفادهٔ تجاری، شرایط توزیع و مجوز پروژه را با مالک مشخص کنید؛ در حال حاضر فایل مجوزی در مخزن تعریف نشده است.

## توسعه و آزمون

برای اجرای آزمون‌ها، محیط PostgreSQL لازم است:

```bash
python -m pip install -r backend/requirements-dev.lock
python backend/manage.py check
python -m pytest -q
cd frontend && npm ci && npm run build
```

## پشتیبانی

- [پشتیبانی مشتریان](https://t.me/crm_nexoravpn)
- [کانال تلگرام نکسورا](https://t.me/yanexoravpn)

هنگام درخواست کمک فقط متن خطا و اطلاعات وضعیت پاک‌سازی‌شده را بفرستید. فایل `.env`، رمزها، توکن API و کلیدها را ارسال نکنید.
