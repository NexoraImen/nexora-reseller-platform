# Central connection restored

Date: **2026-11-27**, Asia/Tehran.

## Cause and correction

The prior preview deliberately excluded upstream credentials and used a synthetic database. The original server-side Connectix token was still valid: fresh GET requests to seller balance and enabled plans both returned HTTP 200.

The local panel now has explicit `connected` and `isolated` modes. Connected mode loads the primary database and Connectix token only into the backend. Its mode/port are persisted, and its visible notice identifies real service data rather than a disconnected demo.

## Active access

- URL: `http://127.0.0.1:5181/`.
- Credentials: ignored/private `.local/connected-access.txt`; the old access-text link is also updated.
- The previously delivered administrator credential remains valid. A separate local operator account was added to the primary DB; existing user passwords and roles were not overwritten.
- Existing reseller/customer records were preserved; no synthetic reseller or customer was added.
- Server: loopback-bound managed terminal session. Detached hidden startup was automatically rejected; the controlled foreground server is running instead. The old isolated worker was not stopped.
- Normal restarts read `.local/panel-mode.json`, which records connected mode and port 5181.

```powershell
.venv/Scripts/python scripts/local.py init
.venv/Scripts/python scripts/preview.py serve --mode connected --port 5181
node scripts/connected_smoke.cjs
```

Setup for future schema updates is `scripts/preview.py setup --mode connected --port 5181`; it creates a private backup before applying migrations and refuses to overwrite a mismatched existing account password/role.

## Verification

| Check | Observed result |
|---|---|
| Seller balance endpoint | HTTP 200 |
| Enabled plans endpoint | HTTP 200 |
| Connected dashboard | `available: true`, 11 enabled plans |
| Central client browser | Available, 8 accounts |
| Resellers/customers/wallets/orders/plans/bots/reports/funding requests/audit GETs | All ten checked routes returned 200 |
| Browser | Administrator login and five module screens passed; zero runtime errors |
| Connected acceptance | 17 checks passed |
| Backend | 67 tests passed, 66.16 seconds |
| Frontend | TypeScript/Vite build passed |
| Startup regression coverage | Explicit token isolation, protected worker environment, connected-mode marker, backup-before-migration and account preservation |
| Backup | 109,719-byte private custom archive; pg_restore archive listing succeeded |
| Real purchases / payments / bot sends during checks | 0 / 0 / 0 |

Evidence: `evidence/connected-validation.json`; private logs: `.local/connected-smoke.log`, `.local/connected-backend-tests.log`, `.local/connected-setup.log`. Backup path and SHA-256 are in the evidence JSON; backup contents and credential values are not in documentation.

## Explicit remaining connections

- Telegram: the primary DB contains **zero configured bots**. A BotFather token must be entered through the protected bot settings, and live update delivery needs public HTTPS webhook configuration. No bot was falsely marked active.
- Payments: no real payment gateway is configured; nothing was fabricated or charged.
- Upstream accounts remain quarantined until explicitly mapped to a reseller/customer. Connecting the main account does not justify inventing ownership assignments.
- Local wallet/report values come from the primary ledger; they are not copies of the upstream seller balance or invented demo credit.
- A readable backup archive is not a disaster-recovery restore rehearsal. The broader gaps in `COMPLETION_REVIEW.md` remain.
