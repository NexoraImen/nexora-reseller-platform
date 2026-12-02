> **Connected checkpoint — 2026-11-27:** primary-data central access restored and read-verified (11 plans, 8 accounts). See `CENTRAL_CONNECTION_RESTORED.md`. No real purchase/payment was performed.

> Current checkpoint (2026-11-27): adapter, wallet/provisioning, bot handlers and manual funding workflows are implemented locally. The November 25 handoff records authenticated live reads. Token-setup and implementation-order statements below are historical; no fresh live operation was performed in this review. The delivered isolated preview intentionally omits upstream tokens. See `COMPLETION_REVIEW.md` for current gates.

# API gaps and feasibility gates

Updated: 2026-11-25 against `Seller External API v1.2.0` ([`docs/specs/connectix-seller-external-api-v1.2.0.json`](specs/connectix-seller-external-api-v1.2.0.json)).

## What is verified

- The complete OpenAPI 3.0.3 contract (`v1.2.0`, 26 endpoints) is exported and audited (`API_AUDIT.md`, `API_ENDPOINT_MATRIX.md`).
- An unauthenticated request to `https://seller-api.connectix.vip/externel/v1/seller/balance` returned `401 {"message":"Unauthenticated."}`, confirming the external API route responds as JSON over HTTPS and validates bearer auth.
- Virtual local sub-reseller isolation is confirmed necessary because Connectix states sub-seller records are excluded from the external API; Nexora already enforces local isolation via PostgreSQL RLS and RBAC.

## Resolved gaps (vs 2026-11-18 audit)

- **OpenAPI / Auth / Units:** Resolved (`Authorization: Bearer <token>`, currency `IRT` Toman, traffic `GB`, duration `period + period_unit`).
- **Usage / Config / Subscription Link / Plan Lists / Balance:** Resolved (`GET /clients/show`, `GET /clients/get-enabled-plans`, `GET /plans`, `GET /seller/balance`).
- **Safe Read-Only Probe Capability:** Ready to execute immediately as soon as the seller configures an API token safely in the backend environment.

## Remaining hard gates & safeguards

| Gap | Consequence | Safe fallback / design requirement |
|---|---|---|
| No Connectix token configured in backend yet | Authenticated live reads/writes cannot run yet | Owner clicks `Generate New Token` in `/profile/api-token` when ready and places it in backend `.local` / env (never in chat/repo) |
| **No provider idempotency keys (`v1.2.0`)** | Automatic retry on timeout can purchase twice | Single-dispatch DB lock + zero blind retries on `POST /clients/store` or `POST /clients/add-plan` |
| **No operation-lookup endpoint (`v1.2.0`)** | Timeout response cannot query transaction receipt by ref | Reconcile `UNKNOWN` attempts by inspecting `GET /clients/show?id=<uuid>` (`plans` timestamps / `client_id`) and `GET /seller/balance`, plus `REVIEW_REQUIRED` fallback |
| Upstream `available_credit` / unpaid-invoice lock | `POST /clients/store` / `add-plan` fail (`403`/`422`) even if local reseller has credit | Check `GET /seller/balance` (`available_credit`, `is_blocked_by_unpaid_invoice`) before dispatch; release local wallet hold cleanly on definitive failure |
| Conditional refunds only | `delete` / `delete-plan` apply panel rules (`refund_message`); arbitrary partial refunds absent | Separate upstream refund status from local reseller credit adjustments |
| No live concurrency / rate-limit headers documented | Active session count unknown; burst rate limits undocumented | Show `count_of_devices` as plan limit only; throttle adapter calls conservatively and handle unexpected `429`/`5xx` cleanly |
| Reseller wallet / payment gateway / Telegram Stars policy | Automated top-ups & in-bot digital payments remain gated | Start Connectix read-only sync (`plans`, `balance`, mapped `clients`) + admin-reviewed local funding before live sales |

## Implementation order from here

1. **Token setup + Backend Read-Only Connectix Client (`Phase A`):** Server-side `httpx` client for `GET /seller/balance`, `GET /plans`, `GET /clients/get-enabled-plans`, `GET /clients`, `GET /clients/show?id=...` with encrypted/env token storage, timeout/error mapping, and quarantine for unmapped upstream clients.
2. **Local Tenant Mapping + Catalog & Balance Views (`Phase B`):** Sync Connectix plans & seller balance read-only (admin sees upstream balance & unmapped clients; resellers see ONLY mapped clients, `subscription_link`, `used_traffic`, `expire_date` inside isolated UI views).
3. **Wallet Ledger (`IRT`) & Safe Write State Machine (`Phase C`):** Implement `WALLET_ARCHITECTURE.md` double-entry Toman ledger + single-dispatch `store` (`multipart/form-data`) / `add-plan` / `extend-plan` / `update-is-active` with `UNKNOWN` reconciliation before opening pilot purchases.
