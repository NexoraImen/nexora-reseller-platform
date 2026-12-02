> Current checkpoint (2026-11-27): this matrix describes the upstream contract audit. See `IMPLEMENTATION_STATUS.md` and generated `evidence/internal-api.yaml` for current local endpoint implementation. Contract support does not imply that a live write was executed.

# Capability and endpoint matrix

Updated: 2026-11-25 against official Connectix `Seller External API v1.2.0` (`OpenAPI 3.0.3`, [`docs/specs/connectix-seller-external-api-v1.2.0.json`](specs/connectix-seller-external-api-v1.2.0.json)). Rows marked `SPEC_VERIFIED` document verified OpenAPI contracts (runtime live token execution remains gated until token is set privately in backend config).

| Feature | Classification | Evidence status | Connectix method/path | Implementation and limit |
|---|---|---|---|---|
| Provider authentication | DIRECT_API | SPEC_VERIFIED (401 JSON verified live) | `Authorization: Bearer <token>`, `Accept: application/json` | Main seller token only in backend environment; base URL `https://seller-api.connectix.vip/externel/v1` |
| Plans/catalog | DIRECT_API | SPEC_VERIFIED | `GET /plans`, `GET /plans/options`, `GET /clients/get-enabled-plans`, `POST /plans/check-price` | Read sellable plans (`sell_price`, `price`, `net_profit` in `IRT`, `traffic_amount` GB, duration) |
| Plan CRUD / visibility | DIRECT_API | SPEC_VERIFIED | `POST /plans/{store,update,delete,update-is-archived,update-is-displayed-in-panel,update-is-displayed-in-robot,update-index}` | Seller catalog management; default plans cannot be deleted |
| Provider account/balance | DIRECT_API | SPEC_VERIFIED (401 probe verified) | `GET /seller/balance` | `wallet_balance`, `currency` (`IRT`), `debt_amount`, `current_invoice_amount`, `unpaid_invoices_amount`, `credit_limit`, `available_credit`, `is_blocked_by_unpaid_invoice`; separate from virtual reseller wallets |
| Client list/detail | DIRECT_API | SPEC_VERIFIED | `GET /clients`, `GET /clients/show?id=<uuid>` | Local mapping + RLS required; `GET /clients` returns full seller list, never expose unmapped clients to resellers |
| Client creation | DIRECT_API | SPEC_VERIFIED | `POST /clients/store` (`multipart/form-data`) | Requires `password` (5–8 chars) + `plan_id` (uuid); returns `{ message, client_id, text_to_copy }`; persist mapping + reconcile ambiguous timeouts via `GET /clients` / `GET /clients/show` |
| Client editing/status | DIRECT_API | SPEC_VERIFIED | `POST /clients/update`, `POST /clients/update-is-active` | Verify local owner before provider call |
| Client deletion | DIRECT_API | SPEC_VERIFIED | `POST /clients/delete` | Removes user & refunds under panel rules (`refund_message`); deleted users cannot be restored; prefer local archive or explicit admin confirmation |
| Subscription creation/queue | DIRECT_API | SPEC_VERIFIED | `POST /clients/add-plan` (`{ id, plan_id }`) | Queues if active plan exists, else activates immediately; **no idempotency key** — use local single-dispatch hold/reconciliation |
| Subscription renewal / extend | DIRECT_API | SPEC_VERIFIED | `POST /clients/add-plan`, `POST /clients/extend-plan` (`extend_days: 1..100`) | `extend-plan` has eligibility restrictions (no queued/unlimited reseller/pre-2025-08-23 plans, returns 403) |
| Subscription removal / disabling | DIRECT_API | SPEC_VERIFIED | `POST /clients/delete-plan`, `POST /clients/update-is-active` | `delete-plan` ends service immediately & applies panel refund rules |
| Usage/expiry | DIRECT_API | SPEC_VERIFIED | `GET /clients/show?id=<uuid>` (`active_plan`, `plans[].used_traffic`, `traffic_amount`, `expire_date`, `is_expired`) | Retain measured timestamp; handle unlimited (`null`) cleanly |
| Configuration/subscription link retrieval | DIRECT_API | SPEC_VERIFIED | `GET /clients/show?id=<uuid>` (`client.subscription_link`, `client.username`, `client.password`), `POST /clients/store` (`text_to_copy`) | Deliver strictly to authorized owner/admin |
| Coupons management | DIRECT_API | SPEC_VERIFIED | `GET /coupons`, `POST /coupons/{store,update,update-status,delete}` | Amounts in `IRT`; start/end in Tehran time (`UTC+03:30`) |
| Upstream refund | DIRECT_API | SPEC_VERIFIED (conditional) | `POST /clients/delete`, `POST /clients/delete-plan` | Refund follows Connectix panel rules and returns `refund_message`; never assume unconditional full refund |
| Operation lookup/idempotency | DIRECT_API | ABSENT_IN_SPEC | none documented in OAS 1.2.0 | **No idempotency key or operation-lookup route exists** — hard safeguard requires single-dispatch lock + `UNKNOWN` reconciliation via `GET /clients/show` |
| Native provider sub-resellers | DIRECT_API | CONFIRMED_UNSUPPORTED | excluded (`"sub-seller records are never included"`) | Confirmed Nexora must enforce virtual sub-reseller ownership locally via PostgreSQL RLS + `reseller_client_map` |
| Reseller lifecycle/RBAC/limits/audit | LOCAL_BACKEND | IMPLEMENTED | PostgreSQL + Django/DRF | Already live in `backend/core/` |
| Wallet/ledger/reservations | LOCAL_BACKEND | DESIGNED (`WALLET_ARCHITECTURE.md`) | pending ledger migration | Ready for `IRT` Toman integer ledger once admin funding mode approved |
| Bot integration / payments | BOT_INTEGRATION | TELEGRAM_DOCUMENTED / POLICY_GATE | Bot API + wallet adapter | Telegram setup/menu UI; Stars/gateway rules still gated on payment policy |
| Concurrent live VPN session control | UNSUPPORTED | ABSENT_IN_SPEC | none documented in OAS 1.2.0 | Only static `count_of_devices` plan attribute exists; do not claim active-session kick/count |
