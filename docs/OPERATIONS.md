<div dir="rtl">

# مدیریت، پشتیبان‌گیری، بازیابی و نگهداری پنل نمایندگی

> این راهنما فرمان مستقل `nexora-reseller` و مسیر `/opt/nexora-reseller-platform` را توضیح می‌دهد. برای نصب‌های قدیمی‌تر (`v0.1.2` در `/opt/nexora-panel`) ابتدا [راهنمای نصب‌های قبلی](LEGACY_INSTALLATIONS.md) را بررسی کنید.

## فهرست فرمان‌های CLI

</div>

```bash
nexora-reseller help
sudo nexora-reseller status
sudo nexora-reseller url
sudo nexora-reseller version
sudo nexora-reseller logs [app|web|db]
sudo nexora-reseller restart
sudo nexora-reseller backup
sudo nexora-reseller restore /var/backups/nexora-reseller-platform/nexora-....dump
sudo nexora-reseller doctor
sudo nexora-reseller check
```

<div dir="rtl">

| فرمان | عملکرد |
|---|---|
| `help` | نمایش فهرست فرمان‌های پشتیبانی‌شده |
| `status` | نمایش وضعیت کانتینرها و بررسی واقعی آمادگی روی HTTPS |
| `url` | نمایش نشانی HTTPS دامنهٔ تنظیم‌شده |
| `version` | نمایش نسخهٔ ثبت‌شده در فایل `VERSION` |
| `logs [app\|web\|db]` | نمایش ۱۰۰ خط آخر لاگ سرویس انتخابی یا هر سه سرویس |
| `restart` | راه‌اندازی مجدد کانتینرهای `app` و `web` |
| `backup` | تهیهٔ dump با قالب custom از PostgreSQL و اعتبارسنجی ساختار آن با `pg_restore --list` |
| `restore <file> [--confirm-restore]` | اعتبارسنجی فایل پشتیبان، تهیهٔ پشتیبان ایمنی خودکار از وضعیت فعلی، بازیابی با تأیید صریح، اجرای migration و بررسی HTTPS |
| `doctor` و `check` | گزارش تشخیصی خواندنی و پاک‌سازی‌شده (بدون چاپ `.env`، رمز یا توکن) |

برای انتخاب نصب دیگری (یا در محیط‌های چندنصب) گزینهٔ `--project-dir` یا متغیر `NEXORA_RESELLER_HOME` را پیش از نام فرمان قرار دهید:

</div>

```bash
sudo nexora-reseller --project-dir /opt/my-second-reseller status
```

<div dir="rtl">

## پشتیبان‌گیری (`backup`)

</div>

```bash
sudo nexora-reseller backup
```

<div dir="rtl">

- فایل پشتیبان با الگوی `nexora-UTCSTAMP.XXXXXX.dump` و دسترسی `0600` در پوشهٔ `/var/backups/nexora-reseller-platform` (دسترسی `0700`) ساخته می‌شود و هیچ پشتیبان قبلی را بازنویسی نمی‌کند.
- در صورت شکست `pg_dump` یا نامعتبر بودن `pg_restore --list`، فایل موقت حذف می‌شود و فرمان با کد خطا پایان می‌یابد.
- **نکتهٔ حیاتی:** این فایل فقط داده‌های PostgreSQL را شامل می‌شود. فایل `.env` (به‌ویژه `DJANGO_SECRET_KEY` که برای رمزگشایی توکن ربات‌های تلگرام نیز به کار می‌رود) باید به‌صورت جداگانه، رمزگذاری‌شده و خارج از VPS نگهداری شود.

## بازیابی (`restore`)

</div>

```bash
sudo nexora-reseller restore /var/backups/nexora-reseller-platform/nexora-20261210T120000Z.abc123.dump
```

<div dir="rtl">

مراحل ایمنی فرمان `restore`:
1. ابتدا وجود و سلامت ساختار فایل پشتیبان با `pg_restore --list` بررسی می‌شود.
2. از شما تأیید صریح (تایپ عبارت `RESTORE` در ترمینال تعاملی یا ارسال صریح گزینهٔ `--confirm-restore`) درخواست می‌شود.
3. پیش از هرگونه تغییر، یک **پشتیبان ایمنی خودکار** (`nexora-pre-restore-...dump`) از پایگاه‌دادهٔ فعلی ذخیره می‌شود.
4. کانتینر `app` متوقف، پایگاه‌داده با `--clean --if-exists --no-owner --role=nexora_owner` بازیابی، `migrate` اجرا، `app` دوباره روشن و آمادگی HTTPS تأیید می‌شود.

## تعویض امن توکن یا نشانی API بالادستی

</div>

```bash
cd /opt/nexora-reseller-platform
sudo bash scripts/configure-api-token.sh
```

<div dir="rtl">

این اسکریپت `.env` را به‌صورت اتمی و بدون دست‌زدن به `DJANGO_SECRET_KEY` یا رمزهای پایگاه‌داده به‌روزرسانی می‌کند، کانتینر `app` را بازسازی و اتصال فقط‌خواندنی API را بررسی می‌نماید.

## رویهٔ ایمن به‌روزرسانی (Update)

فرمان خودکار `update` در CLI ارائه نمی‌شود تا اپراتور کنترل کامل روی نسخه، پشتیبان و سازگاری migrationها داشته باشد:

1. ابتدا پشتیبان معتبر بگیرید و از فایل `.env` نیز کپی امن داشته باشید:
   `sudo nexora-reseller backup`
2. Release جدید و فایل `.sha256` آن را از صفحهٔ انتشارهای گیت‌هاب بررسی و اعتبارسنجی کنید.
3. فایل‌های کد نسخهٔ جدید را جایگزین کنید **بدون اینکه `.env` یا volumeهای Docker را حذف یا بازنویسی کنید** (`COMPOSE_PROJECT_NAME` و `NEXORA_POSTGRES_VOLUME_TARGET` را تغییر ندهید).
4. imageها را دوباره بسازید، migrationها را اجرا و سرویس‌ها را راه‌اندازی کنید:

</div>

```bash
cd /opt/nexora-reseller-platform
sudo docker compose build app web
sudo docker compose run --rm migrate
sudo docker compose up -d app web
sudo nexora-reseller status
```

<div dir="rtl">

> **هشدار:** هرگز برای رفع خطا دستور `docker compose down -v` اجرا نکنید؛ این کار volumeهای پایگاه‌داده و گواهی‌های Caddy را پاک می‌کند.

## عیب‌یابی مشکلات رایج

| نشانه | علت احتمالی و اقدام |
|---|---|
| `status` یا `doctor` کد خطا می‌دهد | کانتینرها (`docker compose ps`) و پاسخ `https://<domain>/health/ready` را بررسی کنید |
| گواهی HTTPS صادر نمی‌شود | رکوردهای `A`/`AAAA`، بازبودن پورت‌های TCP `80` و `443` در فایروال سرور و پنل ابری، و `sudo nexora-reseller logs web` را ببینید |
| خطای اتصال API بالادستی | اعتبار توکن، نشانی پایه (`CONNECTIX_API_BASE_URL`) و اینترنت خروجی سرور را بررسی و `configure-api-token.sh` را اجرا کنید |
| تعارض پورت هنگام نصب | با `ss -ltnp 'sport = :80 or sport = :443'` سرویس اشغال‌کننده را شناسایی کنید؛ نصب‌کننده آن را متوقف نمی‌کند |

[بازگشت به README](../README.md) · [راهنمای نصب](INSTALLATION.md) · [راهنمای اپراتور](OPERATOR_GUIDE.md)

</div>
