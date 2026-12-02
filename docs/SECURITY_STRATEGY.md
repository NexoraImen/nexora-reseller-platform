# Multi-tenant security and initial threat model

Status: proposed controls, not tested implementation. No application vulnerabilities can be claimed from an empty repository.

## Trust boundaries

Untrusted browser, bot update/callback data, imported provider responses, tenant-uploaded proof files and queue delivery cross into trusted backend services. Provider token and bot decryption keys remain server-side. A shared upstream seller token is a high-impact secret: compromise can affect every reseller.

## Tenant enforcement

- Derive tenant from authenticated persisted membership; reject body/query overrides. Admin-selected tenant context is available only in dedicated audited admin routes after platform-admin authorization.
- Check account active status, capability permission, resource ownership and limits before data access and before initiating work. An object permission alone does not scope collection/search/export endpoints.
- RLS on every owned table uses transaction-local tenant setting established from trusted identity, default deny when absent, USING plus WITH CHECK. Never leave tenant settings session-global on pooled connections.
- A custom PostgreSQL setting is defense against missed application filters, not an independent authentication system. The application sets it; SQL injection could undermine that boundary. Parameterized queries and least privilege remain mandatory.
- Runtime role cannot own tenant tables, bypass RLS, TRUNCATE, SET ROLE to admin, or change policies. FORCE RLS does not constrain superusers/BYPASSRLS roles; those credentials stay outside reseller request handling.
- Composite tenant foreign keys prevent cross-tenant writes through valid foreign IDs. RLS also applies to jobs, join/link tables, caches, report files and download handlers.
- Return the same not-found behavior for absent and other-tenant resources. Admin cross-tenant access and sync use a separate narrowly privileged path; browser-supplied `is_admin` never affects DB policy.
- UUIDs, hidden navigation and frontend permission flags are usability measures only. Suspension revokes sessions and blocks new dispatch, while reconciliation still settles existing commitments.

## Authentication and web security

Use Django password hashing with Argon2 configured if the dependency is selected; no custom crypto. Explicit bootstrap with no default password. Secure/HttpOnly session cookies in HTTPS production, SameSite and CSRF including login, origin/host allowlists, login throttling at edge plus application, and short one-use reset tokens with session invalidation. Restrict privileged staff access and require an approved MFA solution before production administration.

React renders text safely by default; do not render raw provider/user HTML. CSP and security headers, bounded uploads with MIME/size checks and private storage, formula-safe CSV exports, input length/number bounds, and no secrets in localStorage. Config links are bearer-like secrets: authenticated owner-only delivery, no shared cache, no telemetry capture, no referrer leakage. Bot token input is write-only and cleared after successful save.

## Threat register

| Threat | Impact | Proposed control | Required evidence |
|---|---|---|---|
| IDOR / mixed joins | Cross-reseller customer/finance exposure | Scoped query + composite FK + RLS | Two tenants, ID swapping across every verb and export |
| Shared token leak / SSRF | Seller-wide compromise | Fixed origin, redirect restrictions, redaction, secret storage | Malicious base URL/redirect and error-echo tests |
| Forged/replayed webhook | Unauthorized purchase or duplicate action | Per-bot secret, durable unique inbox, actor ownership, callback nonce | Wrong secret/bot/user, duplicate and reordered updates |
| Concurrent purchases/credits | Overspend/double credit | Locked reservations, unique keys, balanced journal | Multi-connection PostgreSQL race tests |
| Forged payment callback | Unfunded service delivery | Server verification, unique charge, amount/order/tenant match | Mismatch/replay/failure tests |
| Privilege escalation | Unauthorized actions | Allowlisted profile edits, immediate policy check/version | Reseller self-grant, suspended tenant, stale task tests |
| Secret-bearing exports/logs | Long-lived account compromise | Allowlisted log fields, private expiring files | Scan captured logs/errors/fixtures for synthetic canary secrets |
| Worker crash / poison update | Lost or replayed side effects | Durable inbox/outbox, terminal states, bounded retries, operator queue | Crash injection and redelivery tests |

## Acceptance tests before pilot

Use PostgreSQL with separate actual runtime and migration credentials, not an owner test connection. Test tenant A/B across list/detail/create/update/archive, wallets, plans, bots, reports, exports, configuration download and background jobs. Missing context must deny; pooled A→B→missing transitions must not leak; cross-tenant composite FK must fail. Test supervisor/admin access explicitly as well as rejection.

Run migration-enabled integration tests and true independent transactions/connections for money and quota races. Include CSRF at login and mutation routes, session revocation, forged webhook, duplicate charge, log redaction, malicious URL and input boundaries. No production secrets or real customer records in fixtures.

References: [PostgreSQL row-security limits](https://www.postgresql.org/docs/current/ddl-rowsecurity.html), [Django security](https://docs.djangoproject.com/en/5.2/topics/security/), [Telegram webhook secret](https://core.telegram.org/bots/api#setwebhook). Detailed legal eligibility and data retention policies require owner decisions; no compliance certification is claimed.
