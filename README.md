<div align="center">

<img src="docs/assets/hero-banner.png" width="100%" alt="پنل هوشمند نمایندگی نکسورا — Nexora Reseller Platform" />

<br /><br />

<a href="https://github.com/NexoraImen/nexora-reseller-platform/releases/latest"><img src="https://img.shields.io/github/v/release/NexoraImen/nexora-reseller-platform?style=for-the-badge&amp;label=Release&amp;color=0088FF&amp;labelColor=050914" alt="آخرین انتشار رسمی" /></a>
<a href="https://github.com/NexoraImen/nexora-reseller-platform/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/NexoraImen/nexora-reseller-platform/ci.yml?branch=main&amp;style=for-the-badge&amp;label=CI&amp;labelColor=050914" alt="وضعیت CI" /></a>
<img src="https://img.shields.io/badge/Stack-Django%20%2B%20React%20%2B%20PG18-38BDF8?style=for-the-badge&amp;labelColor=050914" alt="تکنولوژی‌ها" />
<a href="https://t.me/yanexoravpn"><img src="https://img.shields.io/badge/Channel-yanexoravpn-00A8FF?style=for-the-badge&amp;logo=telegram&amp;logoColor=white&amp;labelColor=050914" alt="کانال نکسورا" /></a>
<a href="https://t.me/crm_nexoravpn"><img src="https://img.shields.io/badge/Support-crm__nexoravpn-0EA5E9?style=for-the-badge&amp;logo=telegram&amp;logoColor=white&amp;labelColor=050914" alt="پشتیبانی مشتریان" /></a>

<br /><br />

**[🚀 نصب سریع](#نصب-سریع)** &nbsp;·&nbsp;
**[🛠 نصب دستی](#نصب-دستی-گامبهگام)** &nbsp;·&nbsp;
**[✨ امکانات](#امکانات-پلتفرم)** &nbsp;·&nbsp;
**[⚙️ مدیریت سرور](#مدیریت-روزانه-با-منوی-تعاملی)** &nbsp;·&nbsp;
**[🚑 رفع خطاهای نصب](#رفع-سریع-مشکلات-رایج-نصب)** &nbsp;·&nbsp;
**[🇬🇧 English](README_EN.md)**

<br /><br />

<img src="docs/assets/dashboard-showcase.png" width="100%" alt="نمای داشبورد فارسی، کیف پول دوطرفه، ۱۵ مجوز مستقل و پایش سرویس در پنل نمایندگی نکسورا" />

</div>

<br />

<div dir="rtl">

## نکسورا ریسلر چیست؟

**پنل نمایندگی نکسورا** یک پلتفرم کاملاً **خودمیزبان (Self-Hosted)**، فارسی و راست‌چین برای مدیریت نمایندگان، مشتریان، اشتراک‌ها و گردش مالی است که روی سرور، دامنه و حساب API اختصاصی خودتان نصب می‌شود.

با این سامانه به هر نماینده یک پنل مستقل با **۱۵ مجوز قابل کنترل**، کیف پول دوطرفه بدون امکان برداشت منفی، قیمت‌گذاری اختصاصی و ربات تلگرام مجزا می‌دهید؛ در حالی که توکن اصلی سرویس هرگز در مرورگر یا در اختیار نمایندگان قرار نمی‌گیرد و داده‌های هر نماینده در سطح پایگاه‌داده (`PostgreSQL 18 RLS`) کاملاً از یکدیگر جداست.

<br />

---

<br />

## پیش‌نیازهای سرور

| مورد | حداقل نیاز |
|---|---|
| **سیستم‌عامل** | Ubuntu 22.04 / 24.04 یا Debian 11 / 12 (معماری `amd64` یا `arm64`) |
| **منابع سخت‌افزاری** | دست‌کم **۲ گیگابایت RAM** و **۵ گیگابایت** فضای آزاد دیسک |
| **دامنه و DNS** | یک دامنهٔ عمومی که رکورد `A` آن به IP همین سرور متصل باشد |
| **پورت‌های ورودی** | پورت‌های TCP `80` و `443` آزاد و در فایروال باز باشند (`443/udp` اختیاری) |
| **دسترسی API** | توکن مجاز حساب فروشندهٔ بالادستی متعلق به خودتان |

<br />

---

<br />

## نصب سریع

دو روش استاندارد برای نصب خودکار وجود دارد؛ هر دو روش **ویزارد تعاملی ۸ مرحله‌ای** را اجرا می‌کنند، فقط **۳ ورودی ساده** (دامنه، نام کاربری مدیر و توکن مخفی API) می‌گیرند و Docker، رازهای امن `.env`، پایگاه‌داده، گواهی **HTTPS رایگان** و ابزار `nexora-reseller` را خودکار آماده می‌کنند.

### روش ۱ — نصب با یک دستور

</div>

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/NexoraImen/nexora-reseller-platform/main/install.sh)
```

<div dir="rtl">

### روش ۲ — نصب با `git clone`

</div>

```bash
git clone https://github.com/NexoraImen/nexora-reseller-platform.git /opt/nexora-reseller-platform
cd /opt/nexora-reseller-platform
sudo bash install.sh
```

<div dir="rtl">

> **همه‌چیز بعد از نصب در یک دستور:** هر زمان خواستید وضعیت، نشانی پنل، لاگ‌ها، بکاپ یا تعویض توکن را مدیریت کنید، کافی است در SSH بزنید:
> ```bash
> sudo nexora-reseller
> ```

<br />

---

<br />

## نصب دستی (گام‌به‌گام)

اگر ترجیح می‌دهید هر مرحله را خودتان بدون ویزارد اجرا کنید یا روی سرور پیکربندی خاصی دارید، این مراحل دقیقاً همان معماری امن را می‌سازند:

</div>

```bash
# ۱. دریافت کد در مسیر اختصاصی
sudo git clone https://github.com/NexoraImen/nexora-reseller-platform.git /opt/nexora-reseller-platform
cd /opt/nexora-reseller-platform

# ۲. ساخت فایل .env با رازهای تصادفی و دسترسی محدود 0600 (توکن را در آرگومان ننویسید)
read -r -s -p "توکن API بالادستی: " API_TOKEN && echo
sudo NEXORA_INSTALLER_API_TOKEN="$API_TOKEN" \
  python3 scripts/write-installer-env.py --initialize panel.yourdomain.tld
unset API_TOKEN

# ۳. ساخت imageها، راه‌اندازی پایگاه‌داده و اعمال migrationها
sudo chmod +x deploy/postgres/01-create-roles.sh
sudo docker compose build app web
sudo docker compose up -d db
sudo docker compose run --rm migrate

# ۴. اجرای برنامه و وب‌سرور Caddy (صدور خودکار گواهی HTTPS)
sudo docker compose up -d app web

# ۵. ساخت حساب مدیر اولیه (رمز عبور حداقل ۱۲ نویسه)
sudo docker compose exec -it app python manage.py bootstrap_admin admin

# ۶. ثبت مسیر نصب و نصب دستور جهانی nexora-reseller
sudo install -d -m 0755 /etc/nexora-reseller
printf '/opt/nexora-reseller-platform\n' | sudo tee /etc/nexora-reseller/project-dir >/dev/null
sudo install -m 0755 scripts/nexora /usr/local/bin/nexora-reseller

# ۷. تأیید سلامت سرویس‌ها و گواهی HTTPS
sudo nexora-reseller status
```

<div dir="rtl">

<br />

---

<br />

## امکانات پلتفرم

| ماژول | توضیح قابلیت‌ها |
|---|---|
| **👑 کنترل کامل مدیر** | تعریف نمایندگان، کنترل **۱۵ مجوز مستقل**، سقف تعداد مشتری (`Quota`)، قیمت‌گذاری عمده، بررسی حساب‌های مرکزی و گزارش ممیزی (`Audit Log`) |
| **🤝 پنل اختصاصی نماینده** | رابط فارسی RTL با پوستهٔ روشن و تیره، سازگار با موبایل، قیمت‌گذاری خرده (Retail)، مشاهدهٔ حاشیه سود و ایزوله‌سازی کامل داده (`RLS`) |
| **💳 دفترکل مالی دوطرفه** | ثبت تغییرناپذیر تمام تراکنش‌ها (`Double-Entry`) بدون امکان برداشت منفی، رزرو اعتبار پیش از صدور و آزادسازی خودکار در خطا |
| **🧾 شارژ دستی ایمن** | ثبت درخواست شارژ توسط نماینده بدون افزایش خودکار موجودی؛ واریز به کیف پول تنها پس از بررسی و تأیید اتمی مدیر |
| **⚡ صدور و پایش اشتراک** | صدور و تمدید از مسیر سفارش امن، نمایش حجم مصرفی، اعتبار باقی‌مانده و وضعیت سرویس بدون افشای توکن در مرورگر |
| **🤖 ربات تلگرام اختصاصی** | قابلیت اختیاری اتصال ربات هر نماینده با رمزگذاری **Fernet** سمت سرور، تولید QR و وب‌هوک تأییدشدهٔ HTTPS |

<br />

---

<br />

## معماری امن و ایزوله

<br />

<p align="center">
  <img src="docs/assets/architecture-diagram.png" width="100%" alt="معماری امن Docker Compose، Caddy Auto-HTTPS، Django DRF، React و PostgreSQL 18 RLS" />
</p>

<br />

---

<br />

## مدیریت روزانه با منوی تعاملی

اجرای `sudo nexora-reseller` در ترمینال **منوی تعاملی فارسی** را باز می‌کند؛ همچنین همهٔ دستورها مستقیم در دسترس‌اند:

| دستور | عملکرد |
|---|---|
| `sudo nexora-reseller` | بازکردن منوی تعاملی فارسی با دسترسی سریع به تمام عملیات |
| `sudo nexora-reseller status` | وضعیت کانتینرها و بررسی واقعی آمادگی و گواهی HTTPS |
| `sudo nexora-reseller url` | نمایش نشانی HTTPS پنل |
| `sudo nexora-reseller logs [app\|web\|db]` | مشاهدهٔ ۱۰۰ خط آخر لاگ سرویس‌ها |
| `sudo nexora-reseller restart` | راه‌اندازی مجدد برنامه و وب‌سرور |
| `sudo nexora-reseller backup` | تهیهٔ dump پایگاه‌داده (`0600`) و بررسی سلامت ساختار آن |
| `sudo nexora-reseller restore <file>` | بازیابی امن با تأیید صریح و تهیهٔ بکاپ ایمنی خودکار قبل از بازگردانی |
| `sudo nexora-reseller doctor` | گزارش تشخیصی پاک‌سازی‌شده (بدون چاپ `.env`، رمز یا توکن) |
| `sudo bash scripts/configure-api-token.sh` | تعویض امن توکن یا نشانی API بالادستی بدون دست‌زدن به سایر رازها |

<br />

---

<br />

## رفع سریع مشکلات رایج نصب

| خطا یا نشانه | علت دقیق و راه‌حل فوری |
|---|---|
| `An installation directory already exists at /opt/nexora-panel` | روی سرور از قبل پوشهٔ `/opt/nexora-panel` وجود دارد. نسخهٔ جدید به‌جای تداخل، در `/opt/nexora-reseller-platform` نصب می‌شود؛ از **روش ۲ (`git clone`)** استفاده کنید یا گزینهٔ `--allow-coexist` بدهید و پورت‌های `80/443` را بررسی نمایید. |
| `sudo: nexora-reseller: command not found` | نصب قبلی کامل نشده یا از نسخهٔ قدیمی بوده است. اگر پوشهٔ پروژه آماده است بزنید:<br />`sudo install -m 0755 /opt/nexora-reseller-platform/scripts/nexora /usr/local/bin/nexora-reseller` |
| خطای اشغال‌بودن پورت `80` یا `443` | سرویس دیگری (مثل Nginx یا Apache) روی این پورت‌ها فعال است. با `sudo ss -ltnp 'sport = :80 or sport = :443'` آن را بررسی کنید؛ نصب‌کننده هیچ سرویس دیگری را متوقف نمی‌کند. |
| گواهی HTTPS صادر نمی‌شود | رکورد `A` دامنه را با IP سرور تطبیق دهید، در فایروال ابری و UFW پورت‌های TCP `80` و `443` را باز کنید و `sudo nexora-reseller logs web` را ببینید. |
| خطای تأیید اتصال API | توکن یا دسترسی شبکهٔ خروجی سرور مشکل دارد؛ بدون حذف فایل‌ها بزنید:<br />`cd /opt/nexora-reseller-platform && sudo bash scripts/configure-api-token.sh` |

<br />

---

<br />

## مستندات کامل

| راهنما | محتوا |
|---|---|
| **[📘 راهنمای نصب و TLS](docs/INSTALLATION.md)** | جزئیات DNS، فایروال، گواهی HTTPS، پراکسی Cloudflare و گزینه‌های پیشرفته |
| **[🧭 راهنمای اپراتور](docs/OPERATOR_GUIDE.md)** | ساخت نماینده، ۱۵ مجوز، قیمت‌گذاری عمده/خرده، کیف پول، شارژ دستی و ربات تلگرام |
| **[🛠️ مدیریت، بکاپ و بازیابی](docs/OPERATIONS.md)** | دستورهای CLI، بکاپ‌گیری، بازیابی ایمن، رویهٔ ارتقا و نگهداری سرور |
| **[🔀 نصب‌های قدیمی](docs/LEGACY_INSTALLATIONS.md)** | تشخیص و مدیریت ایمن سرورهایی که از قبل `/opt/nexora-panel` دارند |

<br />

---

<br />

## امنیت، پشتیبانی و مجوز

- **پشتیبان‌گیری امن:** فایل `/opt/nexora-reseller-platform/.env` حاوی `DJANGO_SECRET_KEY` است و برای بازیابی کامل (به‌ویژه توکن‌های رمزگذاری‌شدهٔ ربات) ضروری است؛ آن را جداگانه و رمزگذاری‌شده خارج از VPS نگه دارید.
- **ارتباط و پشتیبانی:** [پشتیبانی تلگرام](https://t.me/crm_nexoravpn) · [کانال رسمی نکسورا](https://t.me/yanexoravpn) · [گزارش مشکل در گیت‌هاب](https://github.com/NexoraImen/nexora-reseller-platform/issues)
- **مجوز:** شرایط توزیع و استفادهٔ تجاری تابع تصمیم مالک مخزن است (در حال حاضر فایل `LICENSE` تعریف نشده است).

</div>

<br />

<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&amp;color=0:040710,50:0088FF,100:38BDF8&amp;height=72&amp;section=footer" width="100%" alt="" />

</div>
