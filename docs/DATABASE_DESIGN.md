# Initial ERD, schema and migration proposal

Status: conceptual design; no SQL or Django migrations executed. IDs below are local UUIDs unless stated. Tenant tables carry non-null `reseller_id`, UTC `timestamptz` creation time, and explicit lifecycle state. Units and limits are validated at the service and database boundary.

```mermaid
erDiagram
    RESELLER ||--o{ USER : authenticates
    RESELLER ||--|| RESELLER_POLICY : restricts
    RESELLER ||--o{ RESELLER_PERMISSION : grants
    RESELLER ||--o{ CUSTOMER : owns
    RESELLER ||--o{ RESELLER_PLAN : assigns
    PLAN ||--o{ RESELLER_PLAN : priced_as
    CUSTOMER ||--o| EXTERNAL_CLIENT_MAPPING : maps
    CUSTOMER ||--o{ SUBSCRIPTION : holds
    CUSTOMER ||--o{ PURCHASE : orders
    RESELLER_PLAN ||--o{ PURCHASE : snapshots
    SUBSCRIPTION o|--o{ PURCHASE : created_or_renewed_by
    RESELLER ||--|| WALLET : funds
    WALLET ||--o{ LEDGER_ACCOUNT : owns
    JOURNAL ||--|{ LEDGER_ENTRY : balances
    LEDGER_ACCOUNT ||--o{ LEDGER_ENTRY : records
    PURCHASE ||--o| WALLET_HOLD : reserves
    PURCHASE ||--o{ EXTERNAL_OPERATION : dispatches
    WALLET ||--o{ RECHARGE_REQUEST : requests
    PURCHASE o|--o{ PAYMENT : retail_payment
    RESELLER ||--o{ TELEGRAM_BOT : operates
    CUSTOMER ||--o{ TELEGRAM_CUSTOMER : identifies
    TELEGRAM_BOT ||--o{ TELEGRAM_CUSTOMER : registers
    TELEGRAM_BOT ||--o{ TELEGRAM_UPDATE : deduplicates
    RESELLER ||--o{ AUDIT_LOG : scopes
    RESELLER ||--o{ API_REQUEST_LOG : traces
    RESELLER ||--o{ NOTIFICATION : receives
    RESELLER ||--o{ OUTBOX_EVENT : dispatches
```

## Identity, ownership and catalog

| Entity | Core fields | Constraints / indexes |
|---|---|---|
| User | username, password hash, role, nullable reseller_id, active, session version | Case-insensitive unique username; role/tenant consistency; admin and reseller identities cannot be mixed |
| Reseller | name, status, optional contact, created_by | Status enum; financial/history references protected from cascade deletion |
| PermissionProfile | name, version | Basic/Standard/Professional/Custom; permission-code allowlist |
| ResellerPermission | reseller_id, permission_code, allowed | Unique (reseller_id, permission_code); default deny |
| ResellerPolicy | reseller_id, profile/version, customer/active-subscription limits, max duration/bytes/quantity/discount, credit policy | One per tenant; explicit null semantics; non-negative bounds; discount 0–10000 basis points |
| Plan | upstream provider account + plan ID, sanitized snapshot, state, observed_at, version | Unique (provider_account, upstream_plan_id); fields cannot be finalized without spec |
| ResellerPlan | reseller_id, plan_id, enabled, wholesale_minor, recommended/min/max retail_minor, currency, version | Unique tenant+plan; min ≤ recommended ≤ max when supplied; immutable purchase snapshots |
| Customer | reseller_id, display name, optional contact, status, archived_at | Unique (reseller_id,id); indexes tenant+status+created_at; no provider-wide ID supplied by reseller |
| ExternalClientMapping | reseller_id, customer_id, provider_account, upstream_client_id, verified_at | Unique (provider_account,upstream_client_id), unique customer mapping in initial single-account model; composite tenant FK to customer |
| Subscription | reseller_id, customer_id, mapping_id, plan_id, upstream_subscription_id, state, expiry, used/total bytes, observed_at, version | Composite owner FKs; unique provider account+external subscription ID when known; tenant+status+expiry index |

Public UUIDs are an enumeration-resistance convenience, not authorization. Internal identity choices can be revisited if measured index cost warrants; never substitute unguessable IDs for RLS or ownership checks.

## Billing and orchestration

| Entity | Core fields | Constraints / indexes |
|---|---|---|
| Wallet | reseller_id, currency, status | One currency wallet per reseller initially; immutable currency after first posting |
| LedgerAccount | reseller_id, wallet_id, code, currency, normal_side | Unique wallet+account code; tenant-specific available/held/clearing/control accounts |
| Journal | reseller_id, kind, currency, reference, original_journal_id, created_by, posted_at, reason | Append-only posted journal; unique tenant+operation reference; refunds reference original |
| LedgerEntry | reseller_id, journal_id, account_id, debit_minor, credit_minor | Exactly one side positive, other zero; composite tenant FKs; same currency and balanced journal enforced on posting/commit |
| WalletHold | reseller_id, wallet_id, purchase_id, amount_minor, state, reserve/capture/release journal IDs | Unique purchase; amount > 0; one terminal resolution; ambiguous holds never auto-expire |
| Purchase | reseller_id, customer_id, reseller_plan_id, optional subscription_id, actor/source, idempotency key/hash, pricing snapshot, state | Unique tenant+operation+idempotency key; tenant+state+created_at index; composite customer/plan-assignment/subscription FKs |
| ExternalOperation | reseller_id, purchase_id or customer intent, kind, state, correlation/reference, fingerprint, attempt/evidence timestamps | One dispatch record per intent; unique correlation; state/version compare-and-set |
| RechargeRequest | reseller_id, wallet_id, amount_minor, currency, status, requested_by, reviewed_by, evidence reference | Approval journal unique; no credit for request/rejection; review version prevents races |
| Payment | reseller_id, customer_id, optional purchase_id, purpose, provider, currency/unit, expected amount, provider_charge_id, state, verified_at | Unique provider+merchant account+charge ID; server-verified amount/order/tenant; no float conversion |
| OutboxEvent | reseller_id, event type, resource reference, state, next_attempt_at | Insert atomically with domain state; payload contains references rather than credentials |

WalletTransaction is an API/read projection of Journal + LedgerEntry, not a separately mutable source of balance. RECHARGE_REQUEST and RECHARGE_REJECTION are lifecycle/audit events rather than money postings. ADMIN_CREDIT, RECHARGE_APPROVAL, RESELLER_PURCHASE, REFUND and MANUAL_ADJUSTMENT produce appropriately balanced journals.

## Bots and audit

| Entity | Core fields | Constraints / indexes |
|---|---|---|
| TelegramBot | reseller_id, Telegram bot numeric ID, username, encrypted token/key version, secret hash, status, checked_at | Globally unique bot ID; initial partial unique active bot per tenant; no plaintext token returns |
| TelegramCustomer | reseller_id, bot_id, Telegram user bigint, customer_id | Unique bot+Telegram user; composite tenant FKs; Telegram identity never merges across resellers |
| TelegramUpdate | reseller_id, bot_id, update_id bigint, sanitized payload, state, received_at, processed_at | Unique bot+update_id; durable inbox; bounded retention and payload size |
| AuditLog | reseller_id where applicable, actor/system identity, action, local target, sanitized diff/reason, correlation ID, created_at | Append-only app role; separate retention/export; global admin events use restricted global store |
| ApiRequestLog | reseller_id or restricted system scope, operation, status class, duration, correlation, evidence hash | No body/token/config URL; restricted access; bounded retention |
| Notification | reseller_id, recipient, type, local reference, read_at | Scoped reads and recipient FK; no secrets in message content |

## Database enforcement

1. Every tenant-owned parent exposes `UNIQUE(reseller_id,id)`; child relations use `(reseller_id,parent_id)` foreign keys. A valid ID from another tenant must fail at commit, including inserts/updates and link tables.
2. RLS uses both USING and WITH CHECK. Runtime role is neither superuser, table owner nor BYPASSRLS. FORCE ROW LEVEL SECURITY on owned tables; separate migration owner and restricted admin/sync role. Missing tenant context denies access.
3. Posting service locks affected wallet/account aggregate rows in deterministic order, creates one balanced journal, records audit/outbox, and commits atomically. Deferred constraint trigger validates at least two entries, equal debit/credit sum, same tenant/currency and required references.
4. Posted journal header and entries are immutable: reject UPDATE/DELETE and post-insert mutation via permissions and triggers. Corrections are linked reversal journals. Runtime cannot TRUNCATE or disable triggers/RLS.
5. Persisted balance/available amounts, if added for locking/performance, are rebuildable projections updated only by posting in the same transaction. They never replace the ledger. Reconciliation compares projection and journal sums.
6. Check legal state transitions under lock/version; indexes start with reseller_id for tenant queries. Enforce uniqueness at DB level, not a pre-insert existence check.

## Migration strategy

Create custom User first; then identity/tenant/catalog/customer; billing and operation tables next; bot/audit/outbox tables; then RLS/composite FKs/ledger triggers through explicit reviewable migrations. Django model state and PostgreSQL-only constraints must remain synchronized using appropriate migration operations. Verify schema introspection after deployment.

Run migrations on clean PostgreSQL and upgrade fixtures with migrations enabled. Exercise non-owner runtime credentials and connection-pool tenant switching. Use expand/backfill/contract for changes; never rewrite posted journals or reuse upstream mappings. Before destructive migrations: approval, backup, restore rehearsal and maintenance procedure. App rollback must preserve completed purchases; prefer compatible forward fixes to deleting financial data.

Primary references: [PostgreSQL RLS and bypass caveats](https://www.postgresql.org/docs/current/ddl-rowsecurity.html), [row locking](https://www.postgresql.org/docs/current/explicit-locking.html), [Django select_for_update and testing caveats](https://docs.djangoproject.com/en/5.2/ref/models/querysets/#select-for-update). The schema is a Nexora proposal, not an audited accounting system.
