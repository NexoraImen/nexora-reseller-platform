# Current implementation status

Updated: **2026-11-27**, after restoring the central connection.

## Active connected local panel

Open **http://127.0.0.1:5181/** on this computer. This uses the **primary local database and real Connectix connection**. Credentials are in private `.local/connected-access.txt`; the earlier `.local/preview-access.txt` link has the current administrator access too. Existing business-user passwords were not reset. The administrator credential delivered earlier is retained through a local operator account.

The central token had remained valid. The disconnected state came from the intentionally isolated prior preview, which omitted upstream secrets and used synthetic data. That prior checkpoint is preserved in [the archive](archive/IMPLEMENTATION_STATUS_isolated-2026-11-27.md).

Connected mode now loads the token only into the backend, uses distinct session/CSRF cookies, disables debug pages and binds to loopback. Mode and port are remembered in `.local/panel-mode.json`, so restarting normally will not silently fall back to isolated mode.

```powershell
.venv/Scripts/python scripts/local.py init
.venv/Scripts/python scripts/preview.py serve --mode connected --port 5181
# Read-only live acceptance; no purchase or bot send:
node scripts/connected_smoke.cjs
```

The current server runs in a managed foreground terminal session. Hidden detached startup was rejected by automatic policy; the older isolated server was left untouched. A public URL or permanent deployment is not claimed.

## Verified now

| Check | Result |
|---|---|
| Seller balance / enabled plans | Both HTTP 200 with the existing backend token |
| Connected dashboard | Available, 11 enabled plans |
| Central client browser | Available, 8 accounts |
| Ten checked module GET endpoints | All returned HTTP 200 |
| Connected browser acceptance | 17 checks, administrator login and five module screens; zero runtime errors |
| Backend | 67 passed, 66.16 seconds |
| Connected startup regressions | 3 passed: mode/token boundary, primary-data marker, backup/account preservation |
| Frontend | TypeScript/Vite build passed |
| Python quality | Modified startup/config/test files pass lint/format |
| Pre-migration backup | 109,719-byte private custom archive; archive listing verified |
| Live purchases, payments, bot messages performed by checks | 0, 0, 0 |

Evidence: [connection restoration](CENTRAL_CONNECTION_RESTORED.md), `evidence/connected-validation.json`, `.local/connected-backend-tests.log`, `.local/connected-smoke.log`.

## Data and capability boundaries

- Forward migrations through `0015` were applied to the primary database only after taking a private backup. A local operator account was added; existing reseller/customer records and existing passwords were preserved. No synthetic reseller/customer was inserted into primary data.
- The administrator can browse real central accounts. Unmapped accounts remain quarantined until their reseller/customer ownership is explicitly assigned.
- Wallet/report values come from the local ledger, not an invented copy of the upstream balance.
- Primary data has **zero configured Telegram bots**. Live Telegram needs a BotFather token entered through protected settings and a public HTTPS webhook.
- No real payment gateway is configured. Nothing was charged and no payment proof was fabricated.
- The existing local features include RLS, 15 independent grants, customer quotas/reservations, wallets, manual funding requests, pricing, reports, provisioning and bot handlers. Real purchase mutations were not exercised during restoration.

## Isolated mode and earlier checks

An explicitly isolated environment remains available with `scripts/preview.py serve --mode isolated --port 5182`; it omits upstream tokens and uses its separate synthetic database. The earlier isolated delivery passed 10 browser scenarios and 29 preview checks. Those are historical isolated results, not live-payment or connected-write certification.

Backend tests still strip the real provider token and use disposable databases:

```powershell
.venv/Scripts/python scripts/local.py test -q
.venv/Scripts/python scripts/local.py exec .venv/Scripts/python scripts/browser_tests.py
```

## Remaining operational scope

Read [the completion review](COMPLETION_REVIEW.md#remaining-work-and-operational-gates) for public deployment/TLS, real payment settlement, Telegram delivery, durable jobs, additional resource/pricing policies, exports/refunds and disaster-recovery rehearsal. A readable backup is not a completed restore rehearsal. The earlier Python advisory scan timed out at PyPI and remains unverified.
