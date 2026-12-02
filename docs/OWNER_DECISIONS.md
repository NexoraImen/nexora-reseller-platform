> **Connected checkpoint — 2026-11-27:** primary-data central access restored and read-verified (11 plans, 8 accounts). See `CENTRAL_CONNECTION_RESTORED.md`. No real purchase/payment was performed.

> Current checkpoint (2026-11-27): local construction is authorized and implemented. Read `IMPLEMENTATION_STATUS.md` and `COMPLETION_REVIEW.md` for the verified state. The approval/missing-implementation statements below are historical; they do not revoke continuation authorization. Real payments, production destructive work and public deployment still require their own concrete configuration/authorization.

# Owner decisions and missing inputs

## Continuation approval — 2026-11-18

The owner explicitly instructed: «بله لطفا ادامه بده و دیگ از من سوال نپرس ولی بین مواردی که انجام میدی به خودت استراحت بده».
This authorizes the proposed local foundation and autonomous reversible implementation decisions. Do not repeat the architecture approval question.
Use the preserved candidate design as a reversible working assumption; do not claim a separate explicit design confirmation.
Take short breaks between major stages. No approval for destructive production operations or real payments is inferred.
The paragraphs below preserve the assessment-time state and are superseded for local construction by this entry.

The owner said on 2026-11-18 that only the supplied brief is currently available. This is not approval of the proposed architecture or confirmation of the neighboring design document. No immediate credential sharing or production access is needed.

## Decisions that change implementation

| Decision | Proposed default | Needed before |
|---|---|---|
| Approve architecture/local foundation | Django/DRF modular monolith + React/TS/Vite + PostgreSQL + shared Celery | Application bootstrap |
| Confirm design document | Candidate copied from Nexora-Task; matching tokens, authority unconfirmed | Frontend implementation |
| Money unit | One explicitly labeled storage currency; no overdraft | Financial schema/postings |
| Retail settlement | Separate reseller wholesale funding and Telegram customer retail payment; no customer wallet presumed | Customer wallet/bot purchases |
| Telegram payment eligibility | Stars for in-bot digital-goods payments; offering eligibility to be confirmed | In-bot sales |
| Provider virtual resale/sandbox | Obtain permission, docs and safe test environment | Connectix integration |
| Hosting/domain/security ops | Public HTTPS, PostgreSQL, secret-key custody, backup owner and RPO/RTO | Deployment planning/pilot |
| Retail refund/accounting/retention rules | Preserve traceable history; explicit linked refunds and evidence | Live payment acceptance |

Non-blocking defaults: Persian RTL/dark, custom Nexora primitives/Lucide, one active bot and one wholesale currency wallet per reseller initially, archive rather than hard-delete financially linked customers, no default admin password, provider prices read-only. These are proposals that can be adjusted during approval.

## Documentation request to Connectix support

Prepared for the owner to send manually; it was **not sent** by the agent:

> سلام. برای اتصال امن پنل نمایندگان Nexora به Seller External API به مستندات نیاز داریم. نشانی `https://seller-api.connectix.vip/externel/v1` در بررسی بدون ورود خطای ۴۰۴ می‌دهد. لطفاً لینک فعلی API Explorer یا فایل خروجی OpenAPI JSON/YAML و راهنمای احراز هویت را ارسال کنید. همچنین لطفاً محیط تست، محدودیت درخواست‌ها، واحد مبلغ/حجم/زمان، قابلیت‌های مشتری و اشتراک و دریافت کانفیگ، روش جلوگیری از خرید تکراری و استعلام نتیجهٔ درخواست مبهم، و مجاز بودن مدیریت چند نماینده با یک حساب اصلی را مشخص کنید. فعلاً نیازی به ارسال توکن یا اطلاعات مشتری در تیکت نداریم.

If only an authenticated documentation page exists, use a secure owner-controlled channel to inspect it. Do not paste the main token in chat or commit it. A provider export can be sanitized while retaining schema definitions and examples with fictitious identifiers. Provider support should clarify whether a failed/timeout purchase can be looked up by a caller-supplied reference; this determines whether automated purchases are feasible.

## Approval boundary

Review the assessment and decide whether to approve the proposed local architecture and foundation. The product brief explicitly requires approval before major architecture/destructive changes. Documentation and two narrowly scoped project skills are the only additions so far; no application was bootstrapped. Missing provider docs need not block an approved local foundation, but never authorize invented integrations.
