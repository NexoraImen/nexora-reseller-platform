# Wallet, ledger and purchase integrity proposal

Status: design only. Currency, wholesale/retail settlement and accounting treatment require owner approval before live money. No sales, balances or refunds exist in this repository.

## Monetary representation

Store bounded integer minor-unit amounts, an explicit currency and configured exponent. Serialize amounts as decimal strings to avoid JavaScript precision loss. Never use binary floats for prices or balances. IRR versus toman display is unresolved: define one storage unit and exact labeled conversion; never silently treat them interchangeably. Stars (`XTR`) and local fiat are separate units; no implicit conversion or commingled balance.

Initial balances are balanced ADMIN_CREDIT journals with reason/actor/reference, not direct balance assignments. Price snapshots are immutable. A reseller's deposit is a platform liability until consumed, not automatically platform revenue. Revenue recognition, tax, provider cost and customer retail receipts need an owner/accountant-approved chart of accounts.

## Double-entry operational subledger

Each journal balances debit and credit per tenant/currency. Use tenant-scoped available liability, held liability, funding control and service-clearing accounts. Control/clearing accounts are not an assertion that bank cash was collected or revenue recognized; accounting integration may post distinct general-ledger entries later.

| Event | Debit | Credit | Effect |
|---|---|---|---|
| Verified admin funding | Funding control | Available wallet liability | Increases spendable credit with evidence |
| Purchase reservation | Available wallet liability | Held wallet liability | Reduces available; total owed unchanged |
| Definitive purchase success | Held wallet liability | Service clearing | Consumes reserved credit once |
| Definitive failure before consumption | Held wallet liability | Available wallet liability | Releases credit once |
| Approved refund after capture | Service clearing | Available wallet liability | Linked credit; upstream outcome independently verified |

A posted journal has at least two entries, equal debit/credit totals, one currency and owner, actor, reason, operation reference and UTC timestamp. Enforce these at database commit, not merely in Python. Entries/header cannot be changed/deleted after posting; compensating entries reference originals. Restricted runtime cannot bypass posting controls. MANUAL_ADJUSTMENT requires a signed direction and reason mapped to balanced accounts, never an arbitrary balance setter.

## Safe purchase state machine

```mermaid
stateDiagram-v2
    [*] --> RESERVED: validate and atomically hold
    RESERVED --> DISPATCHING: persist single dispatch intent
    RESERVED --> CANCELLED: no dispatch, release hold
    DISPATCHING --> SUCCEEDED: authoritative success, capture once
    DISPATCHING --> FAILED: definitive nonfulfillment, release once
    DISPATCHING --> UNKNOWN: timeout, crash, ambiguous reply
    UNKNOWN --> SUCCEEDED: reconciliation proves success
    UNKNOWN --> FAILED: reconciliation proves nonfulfillment
    UNKNOWN --> REVIEW_REQUIRED: no authoritative lookup
    REVIEW_REQUIRED --> SUCCEEDED: documented provider evidence
    REVIEW_REQUIRED --> FAILED: documented provider evidence
```

1. Authenticate; derive tenant; check active status, permission, customer ownership, assigned plan, quota, snapshot version, quantity, duration/bytes and discount bounds. Do not accept upstream IDs or authoritative prices from the client.
2. In one short DB transaction: lock tenant allocation, subscription for renewals and wallet in deterministic order; claim unique `(tenant,operation,idempotency_key)`; compare canonical request fingerprint; check available credit; create purchase + hold + balanced reservation journal + audit/outbox. Commit before dispatch. A key reused with changed payload returns conflict; same payload returns existing purchase state.
3. A worker locks the operation, checks it is RESERVED, rechecks permission/status for initiating a new operation, transitions to DISPATCHING and commits. Only that successful claimant calls the adapter. If policy changed, cancel/release before dispatch. Do not hold database locks during provider HTTP.
4. Provider write has no automatic retry unless verified provider idempotency permits exact replay. Store any provider reference before capture where possible. Definitive success finalizes subscription/mapping, capture journal, quota conversion, audit and notification outbox in one local transaction. Unique capture reference and state guard reject duplicates.
5. Definitive rejection releases hold/quota in a transaction. A timeout, malformed response, lost acknowledgement or worker crash after DISPATCHING is UNKNOWN. Keep funds held and quota reserved. Never show failed or refund on uncertainty; reconcile by verified authoritative lookup/reference.
6. If lookup is absent, block auto-resolution and route to restricted manual review with provider evidence, actor and reason. Elapsed time alone does not prove failure. A stale RESERVED operation may be cancelled only when no dispatch claim was made; never expire an uncertain hold blindly.

There is no atomic transaction spanning PostgreSQL and Connectix. The crash window between marking dispatch and obtaining a response cannot be eliminated locally; it is made visible and resolved rather than pretending exactly-once delivery is guaranteed. Provider-side idempotency/lookup is a feasibility gate for unattended sales.

For a new local customer, create/verify an upstream client through its own durable external operation before a subscription write; an ambiguous client creation blocks the chain. Never retry that step because mapping is absent. The smallest initial purchase supports quantity one. Later bulk purchases must decompose into individually reserved/settled items with explicit partial/unknown outcomes; never charge/refund the entire batch based on one response. Safe admin bulk status changes similarly need preview, authorization per item and reported partial outcomes.

## Recharge, payment and refund controls

Recharge request is intent only; rejection has no ledger effect. Approval locks request+wallet, checks reviewer authority/evidence/currency, and posts a unique approval journal once. Concurrent approvals cannot double credit. Manual deductions cannot exceed available funds; initial policy disallows overdraft. UI showing a request as approved is never proof of money.

External payment requires authenticated server-side verification of merchant, charge ID, expected amount, currency, owner and order/purpose; enforce unique charge identity. A Telegram callback or redirect query is not payment evidence. Dashboard reseller-wallet funding and Telegram customer retail payments are separate flows and accounting entities.

A refund references the original capture, original tenant/currency and unrefunded amount. Lock original capture/refund aggregate so concurrent partial refunds cannot exceed capture. Upstream disable/refund status and local goodwill credits are explicitly different decisions. If provider outcome is ambiguous, enter review instead of assuming service was revoked. Refund approval and journal happen once with audit evidence.

## Customer retail funding boundary

The initial ERD models the required reseller wholesale wallet. It does not silently treat a Telegram customer's wallet as the reseller wallet. Customer-owned stored credit would add a second liability subledger, identity rules and settlement/refund controls; that decision is outstanding. Until decided/implemented, customer-wallet and bot-purchase actions remain unavailable. Do not present wallet feature completion with this gap.

## Reconciliation and acceptance

Rebuild available/held account balances from immutable entries; compare any cached projection. Match each hold to exactly one purchase and at most one capture/release; match captured purchase to verified provider subscription; flag unknown and aging operations. Alert with amount/age and ownership; no automatic destructive repair. Persist reconciliation runs and evidence references, sanitized.

Tests required: simultaneous overspend; same-key retry; changed-payload conflict; duplicate/out-of-order jobs; crash before dispatch, after provider success and before local commit; provider timeout; duplicate recharge approval; multiple partial refunds; unbalanced/cross-tenant/currency journal rejection; posted-row mutation rejection; quota races; real migration restore. Use independent PostgreSQL connections and commit-time checks; SQLite and eager-worker-only tests cannot prove these properties.

References: [Django transaction boundaries](https://docs.djangoproject.com/en/5.2/topics/db/transactions/), [PostgreSQL explicit locks](https://www.postgresql.org/docs/current/explicit-locking.html), [Django transaction-test caveat](https://docs.djangoproject.com/en/5.2/ref/models/querysets/#select-for-update). Financial controls are proposed software invariants, not audited financial advice or a production guarantee.
