<div align="center">

<img src="docs/assets/reseller-banner.svg" width="100%" alt="Nexora Reseller Platform — پنل هوشمند مدیریت نمایندگی نکسورا" />

<br />

<a href="https://github.com/NexoraImen/nexora-reseller-platform/releases/latest"><img src="https://img.shields.io/github/v/release/NexoraImen/nexora-reseller-platform?style=for-the-badge&amp;label=Release&amp;color=7C6CF0&amp;labelColor=0B1020" alt="آخرین انتشار رسمی" /></a>
<a href="https://github.com/NexoraImen/nexora-reseller-platform/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/NexoraImen/nexora-reseller-platform/ci.yml?branch=main&amp;style=for-the-badge&amp;label=CI&amp;labelColor=0B1020" alt="وضعیت CI" /></a>
<img src="https://img.shields.io/badge/Stack-Django%20%2B%20React%20%2B%20PG18-38BDF8?style=for-the-badge&amp;labelColor=0B1020" alt="تکنولوژی‌ها" />
<a href="https://t.me/yanexoravpn"><img src="https://img.shields.io/badge/Channel-yanexoravpn-229ED9?style=for-the-badge&amp;logo=telegram&amp;logoColor=white&amp;labelColor=0B1020" alt="کانال تلگرام نکسورا" /></a>
<a href="https://t.me/crm_nexoravpn"><img src="https://img.shields.io/badge/Support-crm__nexoravpn-E879A9?style=for-the-badge&amp;logo=telegram&amp;logoColor=white&amp;labelColor=0B1020" alt="پشتیبانی مشتریان" /></a>

<br /><br />

**[🚀 نصب سریع](#نصب-سریع-با-یک-دستور)** ·
**[✨ امکانات](#امکانات-کلیدی)** ·
**[🖼 محیط پنل](#تصاویر-محیط-واقعی-پنل)** ·
**[⚙️ مدیریت و CLI](#مدیریت-ساده-با-منوی-تعاملی-و-cli)** ·
**[📚 مستندات](#فهرست-مستندات)** ·
**[🇬🇧 English](README_EN.md)**

<br />

<img src="docs/assets/reseller-showcase.svg" width="100%" alt="نمای کلی داشبورد، کیف پول دوطرفه، ۱۵ مجوز نماینده و ربات تلگرام در پنل نمایندگی نکسورا" />

</div>

<div dir="rtl">

---

## نکسورا ریسلر چیست؟

اگر فروشندهٔ اشتراک هستید و می‌خواهید به چند نماینده پنل مجزا بدهید — بدون اینکه مجبور شوید توکن اصلی سرویس را پخش کنید، حساب‌وکتاب دستی نگه دارید یا نگران دیده‌شدن مشتریان نماینده‌ها توسط یکدیگر باشید — **پنل نمایندگی نکسورا** دقیقاً برای همین ساخته شده است.

این پلتفرم کاملاً **مستقل و خودمیزبان (Self-Hosted)** روی VPS، دامنه و حساب API خودتان نصب می‌شود: هر نماینده پنل فارسی و راست‌چین، کیف پول با دفترکل دوطرفه، قیمت‌گذاری اختصاصی، ۱۵ مجوز قابل کنترل و ربات تلگرام مجزا دارد؛ در حالی که کل داده‌های هر نماینده در سطح پایگاه‌داده (`PostgreSQL 18 RLS`) ایزوله است.

---

## نصب سریع با یک دستور

روی یک VPS تازهٔ **Ubuntu (22.04 / 24.04)** یا **Debian (11 / 12)** با حداقل **۲ گیگابایت RAM**، **۵ گیگابایت دیسک آزاد** و دامنه‌ای که رکورد `A` آن به سرور شما اشاره می‌کند:

</div>

```bash
curl --proto '=https' --tlsv1.2 -fsSL https://raw.githubusercontent.com/NexoraImen/nexora-reseller-platform/main/install.sh | sudo bash
```

<div dir="rtl">

### نصب فقط ۳ ورودی ساده می‌خواهد:

| گام | چه می‌پرسد؟ | چه کاری خودکار انجام می‌شود؟ |
|---|---|---|
| **۱** | دامنهٔ عمومی پنل (مثلاً `panel.yourdomain.tld`) | تطبیق DNS با سرور، بررسی RAM، دیسک و آزادبودن پورت‌های `80` و `443` |
| **۲** | نام کاربری مدیر (با Enter پیش‌فرض `admin`) و رمز مخفی | نصب Docker/Compose، تولید رازهای تصادفی `.env` با دسترسی `0600` و ساخت پایگاه‌داده |
| **۳** | توکن API مجاز شما (ورودی مخفی) | بررسی فقط‌خواندنی اتصال، صدور گواهی رایگان **HTTPS** با Caddy و نصب ابزار `nexora-reseller` |

بعد از اتمام نصب، هر وقت روی سرور خواستید به همه‌چیز دسترسی سریع داشته باشید کافی است بزنید:

</div>

```bash
sudo nexora-reseller
```

<div dir="rtl">

> منوی تعاملی فارسی باز می‌شود تا با یک کلید وضعیت پنل، نشانی، لاگ‌ها، ریستارت، بکاپ، تعویض توکن API یا گزارش تشخیصی را اجرا کنید.

<details>
<summary><b>📌 نکتهٔ مهم دربارهٔ نسخهٔ فعلی و نصب‌های قدیمی (برای مطالعه کلیک کنید)</b></summary>

<br />

- آخرین Release عمومی (`v0.1.2`) از مسیر قدیمی `/opt/nexora-panel` و فرمان `nexora` استفاده می‌کند. مسیر مستقل `/opt/nexora-reseller-platform` و فرمان `nexora-reseller` با منوی تعاملی در نسخهٔ جدید آماده شده‌اند و پس از انتشار Release بعدی از طریق فرمان `main` در دسترس خواهند بود.
- اگر روی سرور شما از قبل نصبی در `/opt/nexora-panel` وجود دارد، نصب‌کنندهٔ جدید آن را دست‌نخورده نگه می‌دارد؛ پیش از نصب [راهنمای نصب‌های قبلی](docs/LEGACY_INSTALLATIONS.md) را بخوانید.
- برای تنظیم نشانی سفارشی API یا نام پروژهٔ مجزای Compose (نصب‌های چندگانه): `sudo bash install.sh --domain panel.yourdomain.tld --project-name my-stack --api-base-url https://...`

</details>

---

## امکانات کلیدی

| بخش | قابلیت‌های پیاده‌سازی‌شده در پلتفرم |
|---|---|
| **👑 پنل مدیر سیستم** | ایجاد و مدیریت نمایندگان، کنترل **۱۵ مجوز مستقل** برای هر نماینده، تعیین سقف تعداد مشتری (`Quota`)، قیمت‌گذاری عمده (Wholesale)، بررسی حساب‌های مرکزی و گزارش ممیزی (`Audit Log`) |
| **🤝 پنل اختصاصی نماینده** | رابط فارسی RTL با پوستهٔ روشن و تیره و چیدمان موبایل، جداسازی کامل داده در سطح PostgreSQL RLS، تعریف قیمت خرده (Retail) و مشاهدهٔ حاشیه سود |
| **💳 کیف پول و دفترکل دوطرفه** | ثبت تغییرناپذیر تمام تراکنش‌ها (`Double-Entry`) بدون امکان برداشت منفی، رزرو خودکار اعتبار پیش از صدور اشتراک، آزادسازی خودکار در خطا و صف بررسی سفارش‌های مبهم |
| **🧾 شارژ دستی کنترل‌شده** | ثبت درخواست شارژ توسط نماینده بدون افزایش خودکار موجودی؛ شارژ کیف پول فقط پس از بررسی و تأیید اتمی مدیر با ثبت سند متوازن |
| **⚡ مدیریت مشتری و اشتراک** | صدور و تمدید اشتراک از مسیر سفارش امن، مشاهدهٔ حجم مصرفی، تاریخ انقضا و وضعیت سرویس بدون افشای توکن بالادستی در مرورگر |
| **🤖 ربات تلگرام اختیاری** | ثبت توکن ربات اختصاصی هر نماینده با رمزگذاری **Fernet** سمت سرور، تولید QR و وب‌هوک HTTPS با هدر امنیتی تأییدشده |

---

## تصاویر محیط واقعی پنل

چهار تصویر زیر مستقیماً از محیط واقعی پروژه گرفته شده‌اند (مقادیر خصوصی پیش از انتشار پاک‌سازی شده‌اند):

<table>
  <tr>
    <td align="center" valign="top" width="50%">
      <img src="docs/screenshots/reseller-permissions.png" width="380" alt="انتخاب ۱۵ مجوز مستقل نماینده در پنل نکسورا" />
      <br /><sub><b>کنترل ۱۵ مجوز مستقل نماینده</b></sub>
    </td>
    <td align="center" valign="top" width="50%">
      <img src="docs/screenshots/wallet-summary.png" width="520" alt="خلاصهٔ کیف پول و گردش مالی در پنل نکسورا" />
      <br /><sub><b>خلاصهٔ کیف پول و گردش مالی</b></sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%">
      <img src="docs/screenshots/service-fields.png" width="520" alt="مشخصات سرویس و اشتراک مشتری" />
      <br /><sub><b>مشخصات سرویس و اشتراک مشتری</b></sub>
    </td>
    <td align="center" valign="top" width="50%">
      <img src="docs/screenshots/recharge-request.png" width="520" alt="فرم ثبت و بررسی درخواست شارژ کیف پول" />
      <br /><sub><b>فرم درخواست شارژ دستی کیف پول</b></sub>
    </td>
  </tr>
</table>

---

## معماری امن و ایزوله

<p align="center">
  <img src="docs/assets/architecture-flow.svg" width="100%" alt="معماری استقرار Docker Compose، Caddy HTTPS، Django DRF، React و PostgreSQL 18 RLS" />
</p>

- **پایگاه‌دادهٔ خصوصی (`internal: true`):** PostgreSQL 18 روی اینترنت باز نمی‌شود و با ۴ نقش تفکیک‌شده (`bootstrap`، `owner`، `runtime`، `control`) کار می‌کند.
- **رازهای سمت سرور:** توکن API بالادستی، کلید Django و توکن ربات‌ها هرگز به کد مرورگر یا خروجی عیب‌یابی ارسال نمی‌شوند.
- **نصب ایمن بدون دست‌کاری سیستم:** نصب‌کننده قوانین UFW یا SSH را خودکار تغییر نمی‌دهد و سرویس‌های دیگر سرور را متوقف نمی‌کند.

---

## مدیریت ساده با منوی تعاملی و CLI

برای بازکردن **منوی تعاملی فارسی** در SSH کافی است بنویسید: `sudo nexora-reseller` — یا هر دستور را مستقیم اجرا کنید:

| دستور | عملکرد |
|---|---|
| `sudo nexora-reseller` | بازکردن منوی تعاملی فارسی با دسترسی سریع به تمام عملیات روزانه |
| `sudo nexora-reseller status` | وضعیت کانتینرها و بررسی واقعی آمادگی و گواهی HTTPS |
| `sudo nexora-reseller url` | چاپ نشانی HTTPS پنل |
| `sudo nexora-reseller logs [app\|web\|db]` | مشاهدهٔ ۱۰۰ خط آخر لاگ سرویس‌ها |
| `sudo nexora-reseller restart` | راه‌اندازی مجدد برنامه و وب‌سرور |
| `sudo nexora-reseller backup` | تهیهٔ dump پایگاه‌داده (دسترسی `0600`) و اعتبارسنجی ساختار آن |
| `sudo nexora-reseller restore <file>` | بازیابی امن پایگاه‌داده با تأیید صریح و پشتیبان ایمنی خودکار پیش از بازیابی |
| `sudo nexora-reseller doctor` | گزارش تشخیصی پاک‌سازی‌شده (بدون افشای `.env`، رمز یا توکن) |
| `sudo bash scripts/configure-api-token.sh` | تعویض امن توکن یا نشانی API بالادستی بدون تغییر رازهای دیگر |

---

## فهرست مستندات

| راهنما | مناسب برای |
|---|---|
| **[📘 راهنمای نصب مرحله‌به‌مرحله](docs/INSTALLATION.md)** | پیش‌نیازهای VPS، تنظیم DNS، فایروال، ویزارد نصب و صدور گواهی HTTPS |
| **[🧭 راهنمای اپراتور پس از نصب](docs/OPERATOR_GUIDE.md)** | ساخت نماینده، ۱۵ مجوز، قیمت‌گذاری عمده/خرده، کیف پول، شارژ دستی و ربات تلگرام |
| **[🛠️ مدیریت، بکاپ، بازیابی و ارتقا](docs/OPERATIONS.md)** | کار با `nexora-reseller`، بکاپ و ریستور، رویهٔ امن به‌روزرسانی و عیب‌یابی |
| **[🔀 راهنمای نصب‌های قبلی](docs/LEGACY_INSTALLATIONS.md)** | تشخیص نصب `/opt/nexora-panel` و جلوگیری از تداخل با سایر محصولات نکسورا |
| **[🇬🇧 English Documentation](README_EN.md)** | معرفی کامل انگلیسی، پیش‌نیازها و دستورهای نصب و مدیریت |

---

## امنیت، پشتیبانی و مجوز

- **بکاپ کامل = پایگاه‌داده + `.env`:** فایل `/opt/nexora-reseller-platform/.env` حاوی `DJANGO_SECRET_KEY` (لازم برای رمزگشایی توکن ربات‌ها) است؛ آن را جداگانه و رمزگذاری‌شده خارج از VPS نگه دارید.
- **پشتیبانی:** [پشتیبانی تلگرام](https://t.me/crm_nexoravpn) · [کانال رسمی نکسورا](https://t.me/yanexoravpn) · [گزارش مشکل در گیت‌هاب](https://github.com/NexoraImen/nexora-reseller-platform/issues)
  *(پیش از ارسال گزارش، فقط خروجی پاک‌سازی‌شدهٔ `sudo nexora-reseller check` را بررسی و ارسال کنید؛ هرگز `.env`، توکن یا dump خام نفرستید.)*
- **مجوز:** شرایط توزیع و استفادهٔ تجاری تابع تصمیم مالک مخزن است (در حال حاضر فایل `LICENSE` تعریف نشده است).

</div>

<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&amp;color=0:38BDF8,50:7C6CF0,100:070A14&amp;height=72&amp;section=footer" width="100%" alt="" />

</div>
