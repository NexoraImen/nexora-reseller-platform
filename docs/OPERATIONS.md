# راهنمای مدیریت و نگهداری

این راهنما برای نصب موجود در `/opt/nexora-panel` است. فرمان‌های `nexora` پس از نصب نسخهٔ جدید در دسترس‌اند؛ در نصب‌های قدیمی‌تر، فرمان‌های Docker Compose زیر را به‌کار ببرید.

## وضعیت و گزارش‌ها

```bash
sudo nexora status
sudo nexora url
sudo nexora version
sudo nexora logs
sudo nexora logs app
sudo nexora restart
```

`status` وضعیت کانتینرها و درخواست HTTPS واقعی به `/health/ready` را بررسی می‌کند. لاگ‌ها را قبل از ارسال به پشتیبانی بازبینی کنید.

## عیب‌یابی پاک‌سازی‌شده

```bash
sudo nexora doctor
sudo nexora check
```

این فرمان‌ها نسخه، دامنه، سیستم، فضای دیسک، حافظه، وضعیت کانتینرها و پاسخ HTTPS را نشان می‌دهند و `.env`، توکن و رمزها را چاپ نمی‌کنند.

## پشتیبان پایگاه‌داده

```bash
sudo nexora backup
```

پشتیبان PostgreSQL در `/var/backups/nexora` ساخته و با `pg_restore --list` اعتبارسنجی می‌شود. دسترسی پوشه `0700` و فایل `0600` است. این فقط پشتیبان پایگاه‌داده است؛ `.env` و رازهای برنامه را جداگانه، رمزگذاری‌شده و خارج از VPS نگه دارید. نسخهٔ پشتیبان روی همان سرور، راهکار کامل بازیابی فاجعه نیست.

فرمان خودکار `restore`، زمان‌بندی پشتیبان خارج از سرور و آزمون بازیابی تضمین‌شده فعلاً ارائه نمی‌شوند. فایل پشتیبان را روی پایگاه‌دادهٔ تولیدی بدون بررسی مقصد و تأیید صریح بازیابی نکنید.

## ارتقا و نصب ناقص

فرمان خودکار `nexora update` فعلاً پیاده‌سازی نشده است. پیش از ارتقا از پایگاه‌داده و `.env` نسخهٔ رمزگذاری‌شده تهیه کنید و Release را از [GitHub Releases](https://github.com/NexoraImen/nexora-reseller-platform/releases) بررسی کنید. نصب‌کننده مسیر موجود را عمداً بازنویسی نمی‌کند.

برای بررسی نصب ناقص:

```bash
cd /opt/nexora-panel
sudo docker compose ps
sudo docker compose logs --tail=100 app web db
```

`.env` و volumeها را حذف نکنید. برای تغییر توکن:

```bash
sudo bash /opt/nexora-panel/scripts/configure-api-token.sh
```

فرمان خودکار `uninstall` نیز وجود ندارد؛ حذف volumeها می‌تواند داده‌ها و گواهی‌ها را برای همیشه از بین ببرد.

## پشتیبانی

- [پشتیبانی مشتریان](https://t.me/crm_nexoravpn)
- [کانال تلگرام نکسورا](https://t.me/yanexoravpn)

`.env`، رمزها، توکن‌ها، کلیدهای خصوصی و فایل پشتیبان خام را برای پشتیبانی نفرستید.
