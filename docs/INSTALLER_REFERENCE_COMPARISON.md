# مقایسهٔ واقعی مخزن‌ها و برنامهٔ اصلاح نصب

تاریخ ممیزی: ۲۰۲۶-۱۲-۰۳. این گزارش پیش از تغییر کد اجرایی نوشته شد.

## مبنای بررسی

| نقش | مخزن | شاخه و commit بررسی‌شده |
|---|---|---|
| هدف؛ تنها محل تغییر | NexoraImen/nexora-reseller-platform | main / adc5fab88df1b8d191c1f5f6f17c9704bb0a6ee3؛ VERSION=0.1.2 |
| مرجع؛ فقط خواندنی | NexoraImen/nexora-panel | main / 485553bb2be36562e90aeb473a7d440d3e811c0c؛ VERSION=2.4.1 |

وضعیت هدف پیش از کار پاک بود. هر دو origin/default branch واقعی از GitHub بررسی شدند. مرجع در پوشهٔ موقت جداگانه clone شد؛ هیچ فایل یا ref آن تغییر داده نمی‌شود. علاوه بر فایل‌های زیر، AGENTS.md، PRODUCT.md، DESIGN.md، Dockerfile، compose.yaml، deploy/Caddyfile، .env.example، فهرست docs/assets/scripts/workflows و مسیرهای health/admin هدف خوانده شدند. PRODUCT.md بخش‌های تاریخی دارد؛ رفتار اجرایی فعلی از source بررسی شد.

## جدول مقایسه

| دسته | پیاده‌سازی مرجع | پیاده‌سازی هدف در مبنا | شکاف دقیق | اصلاح لازم |
|---|---|---|---|---|
| برند ترمینال | install.sh: هدر ASCII NEXORA و توابع ok/warn/die/step | scripts/install-server.sh: printf انگلیسی و پایان فارسی | برند فقط در پایان دیده می‌شود | هدر نسخه‌دار و خروجی مشترک فارسی |
| هدر نصب | install.sh:35–50 نسخه و کانال | هدف قبل از prompt هدر ندارد | محصول/نسخه قبل از شروع مشخص نیست | عنوان پنل نمایندگی، نسخه، پشتیبانی |
| رنگ | C_BLUE/C_LBLUE/C_GRAY و نشانگرها در install.sh و CLI | هدف فاقد helper رنگ | start/success/error یکدست نیست | ANSI فقط در TTY و TERM مناسب؛ NO_COLOR |
| مراحل | step() و مراحل Configuration تا Final در مرجع | printfهای پراکنده در server installer | پیشرفت وابستگی‌ها خوانا نیست | مراحل شماره‌دار واقعی با تأیید پس از موفقیت |
| پیشرفت | install.sh:338ff build log و گزارش انتظار | هدف docker compose build و حلقه‌های خام انتظار | مرحلهٔ جاری/انتظار مشخص نیست | زمان/تعداد تلاش، بدون درصد تخمینی |
| promptها | install.sh دامنه، رمز، انتخاب SSL | هدف domain/admin/API/confirm انگلیسی؛ رمز در bootstrap_admin | ظاهر فارسی یکدست نیست | prompt و خطاهای wrapper و admin به فارسی |
| رازها | رمز prompt؛ تولید کلید سمت سرور | prompt_secret و write-installer-env.py، .env mode 0600 | مسیر امن موجود است ولی پیام‌ها انگلیسی | حفظ ورودی مخفی، عدم ثبت راز و تست خروجی |
| دامنه | PANEL_DOMAIN و SSL branchها | regex در install-server.sh و Python initializer | اعتبارسنجی وجود دارد ولی reserved domain کامل نیست | validation واحد و تست ورودی نامعتبر |
| DNS | صدور certbot و هشدار در شکست | check-installer-domain.py مقایسه A/AAAA و IPify؛ override | helper فعلی syntax خاص Python 3.14 دارد؛ VPS 24.04 Python 3.12 است | تست grammar Python 3.12؛ mismatch نامشهود موفق نشود |
| HTTPS | nginx + certbot/Origin/HTTP | Caddy؛ curl HTTPS /health/ready | معماری متفاوت و باید حفظ شود؛ پاسخ تنها status code است | حفظ Caddy؛ بررسی certificate، body آمادگی و endpoint محلی |
| خطا | warn/bad/die و پیشنهاد دستور | die انگلیسی؛ خطا ممکن است فقط command error باشد | مرحلهٔ شکست/ادامهٔ ایمن ضعیف است | trap بدون چاپ فرمان محرمانه، راهنمای حفظ داده |
| پایان | install.sh:663ff URL مخفی، SSL، CLI، کانال | نسخه، دامنه و سلامت کلی | وضعیت جزئی مراحل و دستور CLI اختصاصی ندارد | خروجی خوانا و نتایج واقعاً تأییدشده |
| CLI | nexora-cli.sh: url/status/logs/update/backup/restore/rollback/doctor | scripts/nexora: help/status/url/version/logs/restart/backup/doctor/check | نام nexora و home با مرجع مشترک؛ doctor شکست را با exit 0 گزارش می‌کند | nexora-reseller، هویت پروژه، exit درست، بدون فرمان ساختگی |
| README | هدر capsule، badges، معرفی، جدول فرمان، Persian/English | favicon کوچک؛ Markdown فارسی و ۴ screenshot | RTL صریح و هدر مناسب/فهرست CLI ندارد | هدر asset هدف، badges واقعی، RTL، نصب و جدول فرمان |
| assetها | assets/subscription-page.svg و bot-and-billing.svg | docs/screenshots/ چهار PNG و favicon.svg | تصاویر مرجع محصول متفاوت‌اند | نگهداری PNGهای خود هدف؛ بدون کپی UI مرجع |
| مستندات مشتری | INSTALL.md: requirements، SSL، central، recovery، update | docs/INSTALLATION.md و OPERATIONS.md | مسیر مشترک؛ recovery بیشتر مشاهدهٔ log است | مسیر اختصاصی، راهنمای legacy و خطای نصب واقعی |
| پشتیبانی | README و پایان installer لینک‌های تلگرام | README/docs/end هر دو لینک رسمی | خطاها مسیر کمک یکدست ندارند | کانال yanexoravpn و پشتیبانی crm_nexoravpn |
| انتشار | VERSION و tag v2.4.1؛ scripts انتشار خود مرجع | release.yml: CI → archive prefixed → checksum → gh release | release وجود دارد؛ upload ساختار واقعاً باید سنجیده شود | download/verify archive و hash؛ بدون publish یا tag جدید |
| بازیابی | INSTALL.md و CLI دارای full backup/restore/update مختص مرجع | backup فقط DB؛ update/restore/uninstall غایب | نباید قابلیت مرجع را ادعا کرد؛ backup timestamp قابل برخورد است | backup غیرقابل overwrite، محدودیت روشن، recovery بدون حذف |
| مسیر نصب | install.sh:20 و INSTALL.md /opt/nexora-panel | install.sh همان path | برخورد قطعی دو محصول | نصب تازه /opt/nexora-reseller-platform؛ legacy جابه‌جا نشود |
| فرمان جهانی | install.sh:630–632 /usr/local/bin/nexora | install-server.sh همین destination | overwrite یا توقف نصب دو محصول | /usr/local/bin/nexora-reseller؛ nexora موجود دست‌نخورده |
| Compose/volumes | مرجع systemd/nginx؛ Compose در مسیر نصب ندارد | name: nexora → nexora_postgres_data و caddy_* | تغییر سادهٔ name دادهٔ قبلی را ظاهراً خالی می‌کند | fallback قدیمی nexora؛ new .env دارای COMPOSE_PROJECT_NAME=nexora-reseller |
| پورت‌ها | nginx روی 80/443؛ preparation mode مجزا | Caddy bind روی 80/443 TCP/UDP | مسیر مجزا به معنی قابلیت همزیستی وب روی همان پورت نیست | پیش‌پرواز تداخل و توضیح VPS جدا/معماری proxy بررسی‌شده |

## برنامهٔ اولویت‌دار اجرا

1. **P0 — هویت نصب و سازگاری:** bootstrap مقصد اختصاصی؛ CLI namespaced؛ تشخیص مثبت target؛ نصب legacy بدون جابه‌جایی و حفظ COMPOSE_PROJECT_NAME قدیمی و volumes؛ پیش‌پرواز برخورد.
2. **P0 — صحت اجرا:** grammar Python 3.12 برای helperهای میزبان؛ بررسی پاسخ واقعی health و TLS، خروج غیرصفر عیب‌یابی شکست‌خورده و backup بدون overwrite.
3. **P1 — تجربهٔ ترمینال:** helper رنگ/هدر/مرحله/موفقیت/هشدار/خطا؛ prompt فارسی امن؛ مراحل متکی به خروج واقعی هر فرمان؛ راهنمای بازیابی.
4. **P1 — معرفی و مستندات:** README با asset خود هدف، چهار screenshot واقعی، RTL و badges/link واقعی؛ نصب/عملیات/legacy/TLS و پشتیبانی منطبق با کد.
5. **P1 — آزمون و review:** تست‌های Bash، input، collision، CLI، secret، grammar، Compose config، README links، release archive؛ CI روی Ubuntu 24.04؛ PR روی ali_، بدون merge/tag/release.

## مرزهای اجرا

Django REST Framework، React/TypeScript، PostgreSQL، Docker Compose و Caddy حفظ می‌شوند. nginx، 3x-ui، bot installer یا systemd unitهای مرجع منتقل نمی‌شوند. systemctl فقط برای Docker daemon موجود به‌کار می‌رود. سیستم‌عامل upgrade نمی‌شود و سرویس بی‌ربط متوقف نمی‌شود. هیچ داده، volume، .env یا path موجود پاک/جابه‌جا نمی‌شود. CLI جدید فرمان update/rollback/restore/uninstall یا repair ندارد.

مجوز این کار شامل اصلاحات محلی، push شاخه و PR برای review است. دستور کار فعلی merge و Release بدون مجوز را منع کرده است؛ release فعلی v0.1.2 تا تصمیم بعدی همان نسخهٔ عمومی می‌ماند. آزمون CI یا help مساوی نصب VPS نیست.

## مهارت‌های قابل اعمال

terminal-ops (شاهد و diff محدود)، deployment-patterns (ترتیب/health)، docker-patterns (Compose و volume)، github-ops (PR/CI و انتشار فقط با مجوز)، security-review (ورودی و راز)، linux-server-troubleshooting (تشخیص پیش از تغییر)، nexora-infrastructure (پایداری و عدم دست‌زدن به مشتری)، engineering:documentation (README/runbook)، engineering:testing-strategy و verification-loop (حالت‌های شکست و تفکیک پذیرش VPS).

اسکیل docs مبتنی بر connector برای نگارش repository Markdown انتخاب اجرایی مناسبی نیست؛ مستندسازی repository با engineering:documentation انجام می‌شود. قواعد اسکیل‌ها اجازهٔ تغییر معماری صریح کاربر را نمی‌دهند.

