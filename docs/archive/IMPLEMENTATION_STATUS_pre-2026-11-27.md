# Local foundation and dashboard status — 2026-11-20

The owner authorized continuation without further questions. The first local vertical slice is implemented;
the full VPN reseller platform is **in progress**, not ready for production.
Historical assessment/plan documents retain their original observations; this page supersedes their “no app” status.

## Implemented

- Django 5.2.19 / DRF 3.18.3, PostgreSQL 18 project-local cluster; React 19.3.1 / TypeScript 7.0.2 / Vite 8.3.8.
- Administrator and reseller session authentication, CSRF including login, strong Argon2 passwords and logout.
- Login limits: ten attempts per normalized username and thirty per IP in a ten-minute window, backed by database locks.
- Interactive admin bootstrap: no shipped/default password, validates confirmation and refuses overwriting an existing user.
- Admin reseller creation, status/profile/custom permissions/customer quota editing and password reset.
- Suspension increments a session epoch; reactivation never revives the old session. Password changes invalidate sessions too.
- Customer create/list/detail/edit/archive, with server-assigned ownership, permissions and strict writable fields.
- Search by name, status filtering, allowlisted sorting, numbered pagination (25 default, 100 maximum).
- Version checks prevent stale customer/reseller edits. Concurrent customer creation locks the parent reseller before counting/creating.
- PostgreSQL RLS on reseller, customer and audit tables; transaction-local tenant context defaults to deny and restores nested contexts.
- Actual runtime/control connections use non-owner, non-superuser, non-BYPASSRLS roles; runtime cannot switch to control.
- Composite customer/audit tenant FK, protected history references, append-only audit trigger and restricted grants.
- Admin/reseller overview using real local counts; immutable domain audit viewer for admin.
- Light lavender Persian RTL dashboard and forms/lists, shared tokens, locally bundled OFL Vazirmatn, responsive navigation, native modal focus containment/Escape/focus restoration, preserved input/error feedback.
- Role-scoped daily local registrations, 7/30/90-day Tehran date ranges, recent records and administrator audit activity. Chart values support keyboard selection and a semantic table alternative; financial/provider data remains unavailable.
- Tailwind 4 across existing screens, Motion entrances with reduced-motion support, and records/audit screen chunks loaded on navigation; current responsive/animation/performance evidence is in `TAILWIND_MOTION_IMPLEMENTATION.md`.
- Thirteen project skill packages from all six mandatory repositories are installed and verified against pinned source manifests; three screenshot/refinement rounds cover both roles. See `ENGINEERING_SKILLS_INVENTORY.md`, `DESIGN_SYSTEM.md` and `REDESIGN_AUDIT.md`.
- Generated internal OpenAPI subset at `/api/v1/schema`; broader proposed routes remain unimplemented.
- Web settings need only runtime/control database credentials; the migration alias is explicitly opt-in.
- The local serving runner and disposable browser servers exclude owner/superuser secrets from child environments.

The four seeded permissions cover only customers in this slice. “Professional” currently has the same four as “Standard”;
it does not grant future financial or provider permissions. Reseller-wide policy JSON is deliberately small and allowlisted.
Bootstrap admin credentials must be created interactively; automated browser users exist only in disposable test databases.

## Verification evidence

The table below records the earlier foundation/redesign checkpoint. The mandatory Tailwind/Motion continuation has **nine browser scenarios passing**, two visual passes, deferred-route request checks and an authenticated Lighthouse comparison; see `TAILWIND_MOTION_IMPLEMENTATION.md` and `evidence/mandatory-motion-validation.json` for current results and limits. The earlier 30-backend-test result is historical; backend code was not changed or retested in this frontend continuation.

| Check | Observed result | Evidence |
|---|---|---|
| Backend suite | 25 passed, zero failures/errors/skips; real PostgreSQL plus a settings subprocess check | `evidence/backend-tests.xml` |
| Historical coverage | 765 / 784 statements = 97.58% on 2026-11-18; includes tests/migrations, not rerun for the 25-case suite | `evidence/backend-coverage.json` |
| Browser workflows | Five scenarios passed without retries: existing workflows plus light dashboard and scoped reporting | `evidence/browser-tests.json` |
| Responsive viewports | Both roles at 360, 390, 768, 1024, 1440px; RTL, bundled font loaded, document width equals viewport width | `evidence/redesign-round3-layouts.json` |
| Visual refinement | Three rounds, 12 captures per round; screenshot inspections and limits documented | `REDESIGN_AUDIT.md` |
| Skill installation | 2,237 pinned-source files across 13 packages match their recorded hashes; no app dependency added | `evidence/skill-inventory-validation.json` |
| Modal checks | Focus inside dialog, Escape closes, trigger focus restored, horizontal bounds fit | browser scenario |
| Frontend | TypeScript check and production bundle succeeded | `npm run build` |
| Django checks | No issues; no model/migration drift | `manage check`, `makemigrations --check` |
| Internal OpenAPI | Validated with fail-on-warning enabled | `evidence/internal-api.yaml` |
| Python dependencies | No known vulnerability reported in installed environment | `evidence/python-audit.json` |
| npm dependencies | Zero reported vulnerabilities | `evidence/npm-audit.json` |

Tests use real PostgreSQL, not SQLite. The role test checks `current_user`, owner, superuser and BYPASSRLS flags.
Isolation tests cover missing/nested context, cross-tenant inserts/FKs and foreign IDs on list/detail/patch/archive.
Other checks cover CSRF, throttle persistence, stale edits, quota races, suspension/reactivation, reset and malformed JSON/oversized page numbers.
Additional tests cover search/status/sort/pagination on both collections, immediate permission revocation,
session expiry, audit attribution/changed fields and absence of audit writes for rejected changes.
Browser failures cover rejected login, simulated transport loss/retry, real quota/version conflicts with preserved drafts,
search clearing, basic permissions, live permission revocation and administrator password reset.
Dashboard tests cover actual API values, tenant-scoped records and counts, all date filters, empty/loading/error recovery,
keyboard chart selection, the data-table alternative and both roles at all five widths.
Cookie removal/reload verifies returning to login; automatic screen replacement on mid-session expiry is not claimed.
Coverage includes the tests themselves, so the aggregate is not a standalone business-code coverage target.
The coverage and `foundation-validation.json` files retain their 2026-11-18 checkpoint; current redesign checks are recorded in `evidence/redesign-validation.json`.
Screenshots `evidence/ui-*.png` and `evidence/redesign-round*.png` contain **synthetic disposable test records**, never real customer data.
Vite emits two Lucide `use client` directive warnings; this client-only application still builds and the runtime scenario passes.

## Local setup (PowerShell)

Prerequisites: Python 3.14, Node 24, PostgreSQL 18 binaries, and Chrome for browser acceptance.
The helper initializes its own cluster under `.local/postgres`, not an existing installed database.

```powershell
python -m venv .venv
.venv/Scripts/python -m pip install -r backend/requirements-dev.lock
# Only if PostgreSQL binaries are in a different directory:
$env:NEXORA_PG_BIN = 'C:/Program Files/PostgreSQL/18/bin'
.venv/Scripts/python scripts/local.py init
.venv/Scripts/python scripts/local.py manage migrate --database migration
.venv/Scripts/python scripts/local.py manage bootstrap_admin your-admin-username
.venv/Scripts/python scripts/local.py manage runserver 127.0.0.1:8000 --noreload
```

In another terminal:

```powershell
cd frontend
npm ci
npm run dev
```

Open `http://127.0.0.1:5173`. The bootstrap command prompts twice for a strong password.
Create a reseller as admin, log out, and log in as that reseller to manage customers.
Credentials remain in ignored `.local/development.json`, with a restricted Windows ACL; keep this folder private.
The helper opts into the owner connection only for migration commands and backend tests. Other `manage` commands
(including `runserver` and `bootstrap_admin`) omit owner/superuser credentials and the migration-enable flag.
For direct Django migrations outside the helper, supply `NEXORA_ENABLE_MIGRATIONS=1` and the owner secret only to that job;
omit both from the WSGI/web environment. Runtime still needs the restricted control role for authentication/admin work.
The browser orchestrator uses owner credentials for disposable database setup/cleanup, then strips them before launching web servers.
PostgreSQL listens only on loopback port 55432. Use `scripts/local.py stop` / `start` to control only this cluster.
If a port is occupied, inspect its owner rather than stopping an unrelated service.

## Reproduce checks

```powershell
.venv/Scripts/python scripts/local.py start
.venv/Scripts/python scripts/local.py test -q
.venv/Scripts/python scripts/local.py manage check
.venv/Scripts/python scripts/local.py manage makemigrations --check --dry-run
.venv/Scripts/python scripts/local.py manage spectacular --file docs/evidence/internal-api.yaml --validate --fail-on-warn
.venv/Scripts/python -m ruff check backend scripts
.venv/Scripts/python -m ruff format --check backend scripts
.venv/Scripts/python scripts/local.py exec .venv/Scripts/python scripts/browser_tests.py
cd frontend
npm run build
```

The backend suite creates/drops `test_nexora`. The browser runner creates a random `nexora_e2e_*` database,
migrates/seeds synthetic users, starts test servers and drops only that generated database in `finally`.
Do not point either test runner at a production PostgreSQL instance. Tests are intended for this project-local development cluster.
The dependency lock is a development environment lock; a Linux production image/lock has not been verified.

## Boundaries and remaining work

- Connectix: zero verified operations; no API token stored, no HTTP business endpoints guessed, no live reads/writes attempted.
- No wallet/ledger, subscription provisioning, plans/pricing, payments or Telegram implementation yet.
- Money unit, retail liabilities, provider contract/sandbox and Telegram payment eligibility remain unresolved gates.
- On 2026-11-25, per the owner's request for a full visual redesign prior to Connectix integration, the pale-lavender UI was replaced by the Obsidian & Cobalt Operations Console (`DESIGN.md`, `.impeccable/design.json`) with optional daylight theme toggle (`data-theme="light"`), updated across login/shell/overview/records/audit and verified with 10/10 Playwright browser/motion scenarios.
- No proprietary fonts copied; OFL Vazirmatn is bundled locally and IRANSansX remains an optional installed face.
- The 2026-11-19 Dribbble reference note above is historical; current design review uses locally rendered screenshots (`.impeccable/review/*.png`) and `DESIGN.md`.
- The RLS custom setting protects against missing filters; the backend/control-role boundary is trusted and is not a defense against backend compromise.
- Production must provision secrets separately; local web/migration separation is tested but deployment is not. It also needs HTTPS/host/origin configuration,
  HSTS policy, MFA, edge rate limits, monitoring, backup/restore and security/load tests before a pilot.
- Local `check --deploy` reports development HTTPS/cookie/DEBUG/HSTS warnings by design. This is not a deployment approval.
- Selected browser error/permission paths are tested; exhaustive error-path/accessibility audit, cross-browser testing,
  200% zoom, screen readers and physical touch devices are not verified.
- During final review, `backend/core` unexpectedly became absent. Cause was not established. Source was restored from this session,
  re-staged for recovery, and migrations plus all backend/browser checks were rerun; the incident must not be erased from handoff history.

## Next bounded phase

1. Establish reproducible Linux/container CI with restricted runtime/control roles and a separate migration job.
2. Expand expiry UX/accessibility and operational backup/restore checks; preserve the current safe subset.
3. Implement finance only behind an explicit, labeled currency/accounting configuration and tested immutable journals; no live credit implied.
4. When a real Connectix contract becomes available, inspect it and implement read-only adapter operations first.
5. Add paid provisioning and Telegram only after their documented financial/provider/payment gates are satisfied.
