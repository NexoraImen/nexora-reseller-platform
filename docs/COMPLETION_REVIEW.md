> **Restoration addendum — 2026-11-27:** the active panel is now connected to primary data at `http://127.0.0.1:5181/`, with 67 backend tests and 17 read-only connected checks. See [CENTRAL_CONNECTION_RESTORED.md](CENTRAL_CONNECTION_RESTORED.md). The isolated-preview delivery below is retained as history; its disabled central connection is no longer the active delivery.

# Local completion review and preview delivery

Review date: **2026-11-27**, Asia/Tehran.

## Result

The local application was reviewed, repaired, extended with the outstanding manual-recharge workflow, and delivered as an isolated password-protected preview. Full runs passed **64 backend tests** and **10 browser scenarios**. **29 additional checks** passed against the built preview, with five screenshots and no browser runtime errors.

This is a local delivery. The complete enterprise brief still includes the feature gaps and operational gates below; they are not represented as already deployed or tested against live financial services.

## Findings and fixes

| Finding | Change and verification |
|---|---|
| Customer visibility also granted financial/bot/report access | 15 independent grants; API guards, dashboard redaction, Telegram checks and scoped UI; API/bot regression tests |
| Recharge requests missing | Tenant-scoped requests; admin review; unique references; audited double-entry credit; terminal-history protection; concurrent approval and browser tests |
| Private Telegram replies could go into groups | Require positive private sender/chat identity before sensitive processing; wallet/status/pairing group regressions |
| Telegram exceptions could contain token-bearing URLs | Generic transport errors and redacted descriptions, no token-bearing traceback; mocked failures and log assertions |
| OpenAPI generation had 136 errors across 30 views | Explicit API method/request/response declarations and typed serializer methods; schema validation now passes |
| Schema endpoint was public | Authenticated schema serving; anonymous 401 checked |
| Outstanding account creations did not consume customer quota | Include reserved/dispatching/unknown creations in both creation paths; regression test |
| Permission revocation could race upstream catalog reads | Recheck locked tenant before reserving funds; no hold/dispatch after revocation |
| Recovery of an unknown purchase could leave no local customer | Require verified client UUID and review note; create/link recovered customer atomically; missing/invalid/valid UUID tests |
| Request fingerprints omitted password/contact fields | Hash full canonical new payload; retain old fingerprint replay compatibility; changed password/contact regression |
| Dependency lock omitted HTTP/crypto/QR dependencies | Pin installed libraries/transitives; lock dry run and `pip check` pass |
| Quality checks failed | Fix 18 import/unused-import findings and format affected Python files; Ruff passes |
| Status docs claimed integration/wallets/bots were absent | Preserve old checkpoint in `archive/`; synchronize current README and status |

## Recharge guarantees

- Submission never proves payment and never increases a wallet balance.
- Administrator review requires a description; the UI requests independent verification of the bank transfer.
- Approval locks reseller/request and posts the balanced journal in the same transaction as finalization.
- Concurrent approvals and repeated same-outcome decisions credit exactly once; opposite-outcome replay conflicts.
- Rejection creates no financial journal.
- Requests have tenant RLS, a same-tenant journal foreign key, amount/status constraints and an immutable-history trigger.
- Amounts: 1–10,000,000,000 IRT; at most ten pending requests per tenant; latest 100 requests are listed.

## Permission scopes

Customer read/create/update/archive; subscription read/create/renew/manage; plan read/retail pricing; wallet read/recharge request; order read; bot management; financial report read.

Migration `0015` expands known legacy Basic/Standard arrays while leaving other custom arrays without automatic new grants. Public customer bot routes remain bound to the bot, active reseller and linked Telegram identity. The overview redacts modules for which the reseller has no permission.

## Preview delivery

- URL: `http://127.0.0.1:5180/`, on this computer.
- Passwords: private ignored `.local/preview-access.txt`; generated independently for administrator and reseller.
- Database: `nexora_preview`, one explicitly named test reseller and two test customers; visible demo notice before/after login.
- Server: loopback WSGI server, built frontend and real local Django API. No Vite source server is exposed.
- Upstream tokens, migration credentials and cluster-owner passwords are omitted from the web worker.
- Debug pages are disabled; cookie names are separate from ordinary development.
- Incorrect passwords, anonymous API/schema access, cross-role access and static traversal were checked.
- Restart/check commands: [implementation status](IMPLEMENTATION_STATUS.md).

Five screenshots and machine-readable checks are in `evidence/preview-validation.json` and `evidence/preview-*.png`.

## Remaining work and operational gates

| Area | Boundary / next requirement |
|---|---|
| Public deployment | Hosting/domain/TLS, deployment image, secure secret provisioning, edge limits and monitoring remain. Preview is accessible only on this computer. |
| Live Connectix verification | Contract adapter and mocks exist; no real purchase/renewal/deletion/refund was performed in this review. Preserve `externel` in the URL. |
| Telegram delivery | Public HTTPS webhook registration, a test-bot end-to-end run and production key-rotation procedure remain. |
| Payments and retail settlement | No real gateway/confirmed retail accounting flow; manual requests are bookkeeping, not payment proof. Automated customer payments remain gated. |
| Refunds | Failed purchases release holds; unknowns require review. Automated provider refunds and a dedicated linked-refund workflow are absent. Manual adjustments require independent evidence. |
| Background reliability | Durable queue/outbox, worker heartbeat and comprehensive retry/reordered-webhook handling are absent. |
| Additional limits | Customer quotas and plan eligibility work; independent subscription-count/traffic/duration/discount/quantity policies beyond the single-order flow are incomplete. |
| Pricing ceilings | Per-plan wholesale/retail and below-wholesale authorization work; independent minimum/maximum retail ceilings are incomplete. |
| Exports and bulk operations | Reports/filtering work; scoped exports and broader safe bulk workflows are absent. |
| Disaster recovery | Database/encryption-key backup and restore rehearsal, recovery targets and restore reconciliation are unverified. |
| Security/accessibility | Python advisory scan timed out at PyPI; MFA, security/load review and exhaustive device/browser/screen-reader/zoom checks remain. Frontend runtime dependency audit reported zero advisories. |

## Evidence

| Check | Result | Location |
|---|---|---|
| Backend PostgreSQL suite | 64 passed, 53.10s | `.local/backend-final.log` |
| Playwright | 10 passed, 1.4m | `evidence/browser-tests.json`, `.local/acceptance-final.log` |
| Built preview | 29 passed, 5 screenshots | `evidence/preview-validation.json` |
| TypeScript/Vite | Passed | `.local/build-final.log` |
| Ruff | Passed; 53 formatted Python files | CLI verification |
| Django / drift / OpenAPI | Zero issues; no changes; valid schema | `evidence/internal-api.yaml`, `.local/schema-final.log` |
| Dependency consistency | Passed | `.local/lock-check.log` |
| Frontend runtime advisories | Zero reported | `.local/npm-audit.json` |
| Python advisories | Unverified due to PyPI timeout | `.local/pip-audit.log` |
| Configured-secret comparison | 499 text files; no matches | `evidence/secret-scan.json` |

Build warnings about dependency-level `use client` directives remain; build/browser checks pass. The secret scan compares configured secrets with project text files; it is not an exhaustive secret detector. Backend/browser suites use disposable databases and strip real upstream credentials. No live-payment or production-readiness claim follows from the counts above.
