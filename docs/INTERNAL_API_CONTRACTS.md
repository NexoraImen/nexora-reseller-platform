# Initial internal API contracts

**Proposal only. These are Nexora routes, never claimed Connectix endpoints.** They are not implemented and are not a complete machine-readable OpenAPI specification. Date: 2026-11-18.

## Shared contract

Same-origin `/api/v1/`, JSON snake_case, session authentication + CSRF on unsafe methods (including login), deny-by-default permissions. UUID resource IDs; money `{amount_minor: "integer-string", currency: "explicit-unit"}`; UTC ISO-8601 timestamps; bytes as integer strings when needed. Frontend handles Persian labels, digit entry and Jalali display; raw identifiers stay unchanged.

Collections use `page` (1-based), `per_page` (default 25, max 100), allowlisted `q`, `status`, date bounds and `sort`; deterministic sort adds ID tie-breaker. Return `{data: [], meta: {page, per_page, total, total_pages}}`. Counts and aggregates are tenant scoped. Invalid parameters fail validation; no arbitrary SQL columns/filter expressions.

Success returns `{data: resource}`. Failure returns `{error: {code, message_fa, fields?}, request_id}` with no raw provider body. Validation 400, unauthenticated 401, forbidden capability 403, missing/foreign-owned object 404, state/idempotency conflict 409, throttled 429, unavailable capability/provider 503. Definitive upstream protocol failure may use 502 for read requests. Session authentication's DRF default 403 behavior must be deliberately aligned with the selected 401 contract and tested.

Use `Idempotency-Key` on monetary/consequential POSTs; bounded key length, unique tenant+operation scope, canonical body fingerprint, replay returns existing resource and progress. Different body under same key returns 409. Persist financial deduplication references for the full retention of related transactions. Optional `expected_version` prevents stale policy/pricing edits.

Initial purchase quantity is one; reject larger quantities until per-item reservation/partial-result batch semantics are implemented. A reseller's configured maximum quantity does not imply bulk checkout is already supported.

## Resource proposals

| Method and local path | Actor/permission | Input / outcome |
|---|---|---|
| POST `/auth/login` | Public but CSRF + rate limited | username/password → rotated server session; no token in body |
| POST `/auth/logout` | Authenticated | Invalidate session |
| GET `/me` | Authenticated | role, reseller status, effective permissions and policy version |
| GET/POST `/admin/resellers` | Platform admin | Paginated list / name, username, initial policy; password via secure creation/reset workflow |
| GET/PATCH `/admin/resellers/{id}` | Platform admin | Profile/status/version; audit changes; suspension revokes sessions |
| POST `/admin/resellers/{id}/password-reset` | Platform admin | One-use reset workflow; never return password hash |
| GET/PUT `/admin/resellers/{id}/permissions` | Platform admin | Allowlisted codes/profile version; reject unknown codes |
| GET/PUT `/admin/resellers/{id}/limits` | Platform admin | Nonnegative limits, explicit null semantics and version |
| GET/PUT `/admin/resellers/{id}/plans/{plan_id}` | Platform admin | Assignment and separate wholesale/retail bounds/currency/version |
| GET `/dashboard` | Role and permitted aggregates | Actual local counts; upstream values nullable with availability/freshness |
| GET/POST `/customers` | customers.read/create | Scoped list / display name and optional contact; ownership server-assigned |
| GET/PATCH `/customers/{id}` | customers.read/update + owner | Allowed profile/state fields; reject reseller/provider ID reassignment |
| POST `/customers/{id}/archive` | customers.archive + owner | Confirmation/version; archive local record; never implicitly delete upstream service |
| GET `/plans` | plans.read | Assigned enabled catalog/pricing; stale/unavailable flags |
| POST `/purchases` | subscriptions.create + owner | customer_id, assigned_plan_id, quote/version, bounded quantity; 202 purchase intent |
| GET `/purchases/{id}` | purchases.read + owner | state, amounts, timestamps, review reason and safe next action |
| GET `/subscriptions` | subscriptions.read | Tenant-scoped list and verified telemetry |
| POST `/subscriptions/{id}/renewals` | subscriptions.renew + owner | quote/version/key; 202 purchase intent, serialized renewal |
| POST `/subscriptions/{id}/disable` | subscriptions.disable + owner | Confirmation/version/key; 202 operation, only when upstream verified |
| GET `/subscriptions/{id}/configuration` | configurations.read + owner | Verified secret payload; private/no-store; no logs |
| GET `/wallet` | wallet.read | currency, available, held, posted balance, as_of |
| GET `/transactions` | transactions.read | Immutable scoped journal projection; filters/page |
| POST `/recharge-requests` | wallet.recharge.request | Positive amount/currency and optional private proof reference; no credit |
| POST `/admin/resellers/{id}/credits` | Platform finance admin | Key, amount, currency, reason/evidence; balanced journal |
| POST `/admin/recharge-requests/{id}/review` | Platform finance admin | expected_version, approve/reject, reason/evidence; unique approval |
| POST `/admin/purchases/{id}/refunds` | Platform finance admin | original capture, amount/currency, evidence, reason/key; reject ambiguous/excess refund |
| POST `/admin/external-operations/{id}/resolution` | Restricted operator | Verified provider evidence + outcome/reason/version; no arbitrary balance edit |
| GET/PUT `/telegram-bot` | bot.read/manage | Settings and state only; no token in read response |
| POST `/telegram-bot/connection` | bot.manage | Token write-only; asynchronous validate/register; no token echo |
| POST `/telegram-bot/disconnect` | bot.manage | Version/confirmation; revoke local binding and reconcile webhook teardown |
| GET `/reports`, POST `/report-exports` | reports.read/export | Tenant filters; async private expiring export, formula-safe CSV |
| GET `/admin/audit-logs` | Platform audit admin | Redacted actor/action/correlation and scoped filters |
| GET `/admin/integrations/health` | Platform admin | Last known provider, bot, queue states and freshness |

Customer deletion initially means archive to preserve ownership/finance records. Unsupported capabilities return a machine-readable unavailable reason; menus cannot claim action success. Super-admin views of a tenant use explicit admin routes/context and the same domain invariants; reseller routes cannot accept an arbitrary tenant parameter.

## Permission registry

Seed distinct read/create/update/archive customer capabilities; configuration create/read; subscription read/renew/disable; usage.read; wallet.read; wallet.recharge.request; bot.read/manage; discounts.manage; reports.read/export; transactions.read. Profile definitions list explicit sets; professional does not imply unrestricted or admin rights. Fields containing usage/customer details need corresponding visibility permissions, including exports and bot replies.

## Example asynchronous purchase response

```json
{"data":{"id":"<local-purchase-uuid>","state":"RESERVED","amount":{"amount_minor":"<quoted-integer>","currency":"<approved-unit>"},"next_action":"wait"}}
```

Angle-bracket values are schema notation, not demo production values. For UNKNOWN/REVIEW_REQUIRED, the response says pending review; the client polls the same resource and never silently submits a new purchase/key. Foundation must turn these route proposals into a validated, generated internal OpenAPI contract with ownership/permission tests before frontend integration.
