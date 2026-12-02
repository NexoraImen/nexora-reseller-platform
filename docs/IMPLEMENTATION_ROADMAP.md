> Current checkpoint (2026-11-27): this is the historical architecture roadmap. Local authentication, RLS, wallets, provisioning, pricing, bot handlers and manual recharge now exist. Use `IMPLEMENTATION_STATUS.md` and `COMPLETION_REVIEW.md` for actual completion and remaining scope.

# Approval-gated implementation roadmap

Date: 2026-11-18. Architecture remains proposed. Phase numbering follows the product brief. No schedule/cost estimate is defensible until provider capabilities, hosting and retail settlement are known.

| Phase | Scope | Exit evidence | Status / gate |
|---|---|---|---|
| 0 | Repository/API/design/skills assessment | Documentation, HTTP evidence, inventory, risks, decisions and handoff | Assessment delivered; upstream discovery and specialized G/H skill coverage incomplete |
| 1 | Ratify architecture, money/retail flow, ERD and internal contracts | Approved ADRs; reviewed schema, policy/permission registry, threat model | Proposed; owner approval required |
| 2 | Foundation: custom user, tenants/RLS, audit, migrations, admin bootstrap, UI primitives | PostgreSQL negative isolation + migration tests, auth/CSRF/suspension tests, RTL component checks | Not started |
| 3 | Connectix adapter, read-only first then verified writes | Imported spec, complete endpoint matrix, sanitized contract fixtures, sandbox failure/retry evidence | Blocked by provider contracts; no guessed stubs |
| 4 | Reseller CRUD, profiles, limits, plan assignments/prices | Backend permission and concurrent quota tests; real local workflow through UI | Not started; provider plans require Phase 3 reads |
| 5 | Ledger/holds/recharges/purchases/refunds/reconciliation | Balance/immutability/concurrency/crash/replay tests; operator reconciliation drill | Not started; local ledger can be isolated, purchases need Phase 3 verified writes |
| 6 | Reseller dashboard/customer/subscription/config/report workflows | End-to-end real backend data and isolated demo fixtures; no fake production metrics | Not started; operational features depend on 3–5 |
| 7 | Multi-bot orchestration, onboarding, shared customer/purchase service, compliant payments | Verified webhook/dedup/ownership/payment/failure tests with approved test bot | Blocked for sales by payment and provider gates |
| 8 | Hardening, capacity, deployment, monitoring, restore and recovery | CI/build, security review, staging load measurements, backup restore and rollback drills | Not started |

## Dependency and delivery strategy

Ratify local contracts first. Build the smallest complete foundation slice: platform admin creates a reseller, reseller logs in, creates a local owned customer, and cannot read another reseller's data at API or DB level. Include actual migrations/RLS and audit, not a static dashboard. No provider integration is needed for that slice.

API discovery can resume independently when documentation arrives. Local ledger credit/recharge tests can follow approved currency rules before upstream writes; purchase execution remains disabled until operation semantics are proven. Real catalog import precedes assigned-plan sales. Customer wallet and in-bot sales do not proceed until their distinct accounting/payment model is approved.

For each feature: inspect real contract → load relevant reviewed skills → schema migration → backend service and negative tests → API → RTL frontend → complete workflow → error/security evidence → status update. Do not install every candidate package or skill in advance.

## Foundation acceptance

- Fresh PostgreSQL migrations succeed; runtime role cannot bypass tenant policies; tenant A/B/missing-context and pooled-context transitions pass.
- Login/logout/reset/session invalidation and reseller suspension tests pass; no seeded default password; CSRF covers login and mutations.
- Permission profile edits cannot be self-granted; create/update joins cannot cross tenant, including jobs and exports.
- UI uses approved Nexora tokens, local lawful fonts/fallback, proper Persian direction and technical LTR isolation.
- Build, type/lint checks and meaningful tests pass with commands/evidence recorded. These commands do not exist yet and must not be reported as run.

## Finance and integration acceptance

Single idempotency key produces one purchase/reservation/capture under concurrent requests; changed payload conflicts. Concurrent wallet use cannot overdraw, quotas include pending reservations, journal entries balance per currency/owner, and posted mutations fail. Timeout-after-success and worker crash preserve UNKNOWN and holds; no blind retry/refund. Duplicate recharge/refund/payment callback cannot duplicate value. Exercise independent DB connections with migrations enabled.

Every upstream matrix row has a verified source or explicit unsupported gate. Missing/stale usage displays as unavailable/last-updated rather than zero. Config links come from verified owned records. Provider outage produces understandable Persian pending/error states without false success.

## UI and bot acceptance

Check 360, 390, 768, 1024 and 1440px with long Persian labels and representative local test data. Verify no document overflow, drawer/modal keyboard/focus/Escape, zoom/touch targets, contrast, reduced motion, tables/search/filters/page numbers, preserved forms and loading/empty/error/success/uncertain states. Mock data belongs only to isolated tests/demo mode.

Bot tests include invalid token, wrong webhook secret, duplicate and reordered update, wrong bot/customer callback, suspended reseller, confirmed payment mismatch, provisioning uncertainty and configuration privacy. A shared worker outage must not corrupt money. Use a test bot and sandbox only after explicit safe setup.

## Deployment and rollback

Start with approved Linux container host/Compose if capacity and availability goals permit. Separate migration and runtime credentials, secrets and encryption keys; private PostgreSQL/Redis; TLS reverse proxy; no credentials baked into images. CI applies migrations and runs PostgreSQL integration tests, then builds locked frontend/backend artifacts and performs staging smoke tests.

Define liveness separately from readiness and provider health. Monitor outbox/inbox age, held balance/unknown purchase age, worker heartbeat and bot error state. Rehearse database plus encryption-key restore, reconcile external operations after restore, and prevent stale outbox replay from redispatching provider writes. RPO/RTO and alert recipients require owner agreement.

Roll back application images only when schema-compatible. Never roll back by deleting ledger entries or purchase/mapping records. Stop new dispatch under incident flags, retain reconciliation and use reviewed forward migrations. Production destructive operations need explicit approval and backups even after the architecture is approved.

## Next action

Owner reviews INITIAL_ASSESSMENT.md and approves or adjusts the local foundation proposal. The paired handoffplan records exact prerequisites and first implementation steps for a fresh session; it preserves this approval boundary.
