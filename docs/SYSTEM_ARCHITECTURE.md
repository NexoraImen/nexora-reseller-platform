# Proposed system architecture

Status: PROPOSED, pending owner approval. Date: 2026-11-18.

```mermaid
flowchart TD
    Browser[Persian RTL React dashboard] --> Proxy[TLS reverse proxy, same origin]
    Proxy --> API[Django REST Framework API]
    Telegram[Telegram webhook] --> Inbox[Secret-verified durable inbox]
    Inbox --> DB[(PostgreSQL)]
    API --> Auth[Session, role, tenant, limits]
    Auth --> Services[Reseller, customer, catalog, wallet, purchase services]
    Services --> DB
    Services --> Outbox[Transactional outbox]
    Outbox --> Queue[Redis and Celery shared workers]
    Queue --> Services
    Services --> Adapter[Connectix adapter: contract gated]
    Adapter --> Connectix[Main Nexora seller account]
    Queue --> BotAPI[Telegram API adapter]
    Queue --> Reconcile[Reconciliation and operational alerts]
    Reconcile --> DB
```

## Proposed stack and trade-offs

| Layer | Choice | Why / cost |
|---|---|---|
| Web | React + TypeScript + Vite | Custom compact RTL dashboard; typed API boundary; no SSR requirement |
| Styles | Nexora tokens, custom primitives, Lucide | Preserve design identity; no unrelated UI kit |
| Backend | Django/DRF modular monolith | Reuse auth, sessions, admin, ORM and migrations; explicit services for consequential writes |
| Database | PostgreSQL | RLS, composite constraints, transactional row locks; requires real PostgreSQL tests |
| Async | Redis + Celery, same codebase worker image | One managed worker pool for all bots/tenants; durable work state stays in PostgreSQL |
| HTTP | One HTTP client library chosen during foundation | Timeouts/test transport and controlled adapter boundaries; not requests scattered through controllers |
| Tests | pytest/pytest-django, Vitest/Testing Library, Playwright | DB/integration tests first for ownership/money; browser tests on real implemented workflows |
| Deployment | Docker Compose initially, TLS reverse proxy | Operationally small; production HA depends on owner RPO/RTO and capacity decisions |

Django 5.2 LTS is the proposed backend support line, not the current latest feature release. Pin patched compatible dependencies at foundation; no lockfiles have been created. FastAPI was considered: good API/schema tooling, but more auth/admin/ORM assembly for this product. No existing code is replaced. Microservices, Kubernetes, a generic provider framework and separate bot processes are premature.

## Modules and ownership

`identity` owns user/session/security events; `tenants` owns reseller state, policy and allocation; `customers` owns customer/archive and external mappings; `catalog` owns upstream snapshots and local assignments/prices; `billing` owns wallet/journal/holds/recharges/payments; `purchases` owns orchestration and external operations; `integrations/connectix` and `integrations/telegram` own transport; `audit` owns immutable business events. Reports initially use scoped queries/projections, not a separate analytics platform.

Use Django models/querysets directly in selectors and service functions. Do not add generic repositories or a dependency-injection framework. Keep provider HTTP in adapters and financial postings in a single explicit posting service; avoid signals for money or upstream writes. Domain mutation, audit event and outbox insert commit together where they share a transaction.

## Identity and roles

One custom User model from migration one; platform-admin user has no reseller, reseller user belongs to exactly one reseller initially. Admin account creation is an explicit management command with prompted secret, not a hardcoded seeded password. Password reset produces one-use short-lived credentials and invalidates sessions; delivery channel is an owner decision.

Use server sessions and same-origin HttpOnly/Secure/SameSite cookies with CSRF protection, including login. Do not store provider credentials or long-lived app tokens in browser storage. Per-reseller account status and policy are checked on every request and background execution. Define Basic, Standard, Professional and Custom profiles as explicitly seeded permission sets, not frontend-only roles.

## Source of truth

| Concern | Authority |
|---|---|
| Reseller identity, permission, customer owner, assignment | Local PostgreSQL |
| Posted wallet movement and holds | Local ledger / reservation state |
| Provider subscription state/usage/config | Verified provider response plus freshness |
| Purchase progress | Local state machine plus authoritative provider evidence |
| Retail payment | Verified payment processor record; separate from reseller funding |
| UI labels/tokens | Product brief and confirmed design contract |

## Quotas and pricing

Serialize resource allocation against the tenant quota row and count pending reservations as well as active resources. Release only after definitive failure or terminal deactivation; do not decrement on ambiguous provider results. Unknown provider concurrency cannot be enforced locally. Enforce duration/traffic/quantity/discount bounds and assigned enabled plan at both request and dispatch.

Snapshot wholesale charge, recommended/min/max retail prices, discount basis points, currency, plan version, duration and bytes at purchase. Reject stale quotes/version conflicts before reserving. Renewal serializes against the subscription to prevent simultaneous renewals from dashboard and bot. Never let a reseller submit an authoritative wholesale price.

## Runtime boundaries

All jobs carry validated local tenant/resource references, establish fresh tenant DB context, and re-check authorization before a new provider dispatch. Reconciliation/finalization of an already dispatched purchase must continue even if the tenant is suspended, under a narrowly authorized system workflow. Admin cross-tenant reports and sync use explicitly separated privileged credentials, not a bypass flag taken from the request.

Cache keys include tenant, actor-permission version and resource version when appropriate. Sessions/tenant switches clear client caches. Exports and stored report files re-check ownership on download and expire. Background work uses fair bounded concurrency so one reseller cannot monopolize the shared main account.

## Observability and operations

Structured redacted logs, request IDs, last-sync timestamps, unresolved purchases, held amount/age, worker heartbeat, outbox age and bot webhook health. Alerts need an owner and response runbook. No synthetic revenue/healthy state from missing configuration. Database backups include encryption-key recovery procedures; rehearse restore and ledger reconciliation before launch.

References: [Django transactions](https://docs.djangoproject.com/en/5.2/topics/db/transactions/), [PostgreSQL RLS](https://www.postgresql.org/docs/current/ddl-rowsecurity.html), [Celery delivery behavior](https://docs.celeryq.dev/en/stable/userguide/tasks.html). Design choices above are Nexora proposals, not claims made by those sources.
