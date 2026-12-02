# Current implementation status

Updated: **2026-11-27**. This supersedes the [archived checkpoint](archive/IMPLEMENTATION_STATUS_pre-2026-11-27.md). The current deliverable is a reviewed local application and an isolated password-protected preview; the full enterprise brief still has documented remaining scope.

## Implemented locally

- Administrator/reseller session login, Argon2, CSRF, login throttling, suspension and session revocation.
- PostgreSQL runtime/control/migration role separation and tenant Row-Level Security.
- Scoped customer create/edit/archive, optimistic versions, search/filter/sort/pagination and administrator customer overview.
- Fifteen independent reseller grants covering customers, subscriptions, plans, wallets, order history, bots and reports. APIs, dashboard data, Telegram operator actions and navigation enforce the scopes.
- Customer quotas include reserved/dispatching/unknown new-account orders; permissions are checked again before money reservation.
- Audited double-entry IRT wallets with immutable journals/entries, nonnegative available/held balances and administrator adjustments.
- Manual recharge requests, administrator verification/approval/rejection, immutable terminal history and exactly-once concurrent approval.
- Connectix v1.2.0 contract adapter, quarantined upstream clients, tenant ownership mappings, plan assignments/pricing and single-dispatch purchase holds/capture/release.
- Unknown account-creation recovery requires a verified upstream UUID and review note, and creates/links the missing customer.
- New request fingerprints cover password/contact data with SHA-256 only; legacy keys retain their original replay semantics.
- Plan categories/assignments, wholesale/retail pricing and loss guards, price history, per-order snapshots, reports and low-balance alerts.
- Encrypted Telegram bot tokens, secret-checked/deduplicated webhooks, pairing/private operator menus, QR and linked customer status/support. Group chats cannot receive sensitive responses.
- Persian RTL, local Vazirmatn, light/dark themes, lazy routes, accessible dialogs/charts and responsive layouts.

## Verification

| Check | Result |
|---|---|
| PostgreSQL backend suite | 64 passed, 53.10 seconds |
| Playwright acceptance | 10 passed, 1.4 minutes |
| Built isolated preview | 29 checks, 5 screenshots, no runtime errors |
| TypeScript / Vite | Passed |
| Ruff lint / format | Passed; 53 Python files formatted |
| Django / schema drift | Zero issues; no changes detected |
| OpenAPI generation and validation | Passed without warnings/errors |
| Dependency consistency | pip check and lock dry run passed |
| Frontend runtime advisory audit | No vulnerabilities reported |
| Python advisory audit | Incomplete: PyPI read timeout |
| Configured-secret comparison | 499 text files checked; no matches |

Machine-readable evidence: `evidence/completion-validation.json`, `evidence/browser-tests.json`, `evidence/preview-validation.json`, `evidence/secret-scan.json`, `evidence/internal-api.yaml`. Private CLI logs remain under ignored `.local/`. Dependency-level `use client` build warnings remain nonfatal. The counts are not exhaustive operational/security certification.

## Password-protected local preview

Open **http://127.0.0.1:5180/** on this computer. Separate generated administrator/reseller passwords are in ignored `.local/preview-access.txt` and `.local/preview-access.json`, protected by the current user's OS ACL. Password values are not included in tracked documents.

The preview database is `nexora_preview`, containing one explicitly named test reseller and two test customers. A visible notice labels the synthetic environment. Built assets and the real Django API are served by one loopback worker. Source files, `.local`, upstream tokens and database-owner credentials are not served/loaded into the web worker. Debug pages are off and cookie names differ from normal development.

```powershell
# Run from the project directory; init is repeatable and starts the workspace cluster.
.venv/Scripts/python scripts/local.py init
npm.cmd --prefix frontend run build
.venv/Scripts/python scripts/preview.py setup
.venv/Scripts/python scripts/preview.py serve
# In another terminal, while the preview is running:
node scripts/preview_smoke.cjs
```

Setup preserves existing preview accounts and refuses to overwrite changed passwords. The server runs while its process and the local PostgreSQL cluster remain running. It is not a public URL.

## Normal development and tests

The normal helper can load a real provider token from private backend settings. Backend/browser test runners remove it. Do not run unattended real purchases through the normal development environment.

```powershell
.venv/Scripts/python scripts/local.py test -q
.venv/Scripts/python scripts/local.py manage check
.venv/Scripts/python scripts/local.py manage makemigrations --check --dry-run
.venv/Scripts/python scripts/local.py manage spectacular --file docs/evidence/internal-api.yaml --validate --fail-on-warn
.venv/Scripts/python -m ruff check backend scripts
.venv/Scripts/python -m ruff format --check backend scripts
npm.cmd --prefix frontend run build
.venv/Scripts/python scripts/local.py exec .venv/Scripts/python scripts/browser_tests.py
```

Backend/browser runners create disposable databases. Browser tests use ports 8000/5173; the preview on 5180 can stay open. New migrations through `0015` were applied to disposable databases and the isolated preview. The original business database was not migrated or modified during this review; before deliberate primary-data development run `scripts/local.py manage migrate --database migration`.

## Remaining scope

The [completion review](COMPLETION_REVIEW.md#remaining-work-and-operational-gates) lists remaining enterprise features and operational gates: public TLS deployment, real webhook/payment setup, durable background jobs, additional resource policies/pricing ceilings, dedicated refunds, exports/bulk workflows and backup/restore rehearsal. None is silently claimed complete. Historical authenticated provider reads are recorded in the November 25 handoff; this review performed no real upstream write or payment.
