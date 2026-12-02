# Initial project assessment

Date: 2026-11-18, Asia/Tehran. Scope: Part 18 of the supplied product brief.
Status: assessment delivered; architecture proposed, implementation awaiting approval.

## Product understanding

Nexora owns one Connectix seller integration and provides independent reseller accounts, Persian RTL dashboards, customer/subscription management, pricing, wallets, reporting, and dedicated reseller bots. Nexora must enforce ownership locally even if Connectix sees only a single seller. Financial correctness and tenant isolation determine whether this product can launch; a polished dashboard alone does not satisfy the brief.

## Findings and evidence

| Requested item | Assessment | Detailed record |
|---|---|---|
| Repository assessment | Empty Git repository, no commits, no remote, initial branch master | REPOSITORY_AUDIT.md |
| Existing stack | None; Python 3.14.7, Node 24.19.0 and npm 12.2.2 available on host | REPOSITORY_AUDIT.md |
| Connectix discovery | Supplied path plus eight bounded probes returned unauthenticated 404; zero contracts verified | API_AUDIT.md |
| API capability matrix | All upstream-dependent rows explicitly UNVERIFIED, not asserted supported/unsupported | API_ENDPOINT_MATRIX.md |
| Direct provider features | None verified; plans, clients, subscriptions, usage and config retrieval are candidates only | API_GAP_ANALYSIS.md |
| Local features | Tenants, auth, RBAC, quotas, assignments, pricing, wallets, ledger, audit, reports, bot orchestration | SYSTEM_ARCHITECTURE.md |
| Manual/unsupported | BotFather onboarding retained; gateway and legal eligibility unselected; ambiguous purchases need manual resolution if no lookup | API_GAP_ANALYSIS.md |
| System architecture | Proposed Django REST Framework modular monolith, React/TS/Vite, PostgreSQL, Redis/Celery | SYSTEM_ARCHITECTURE.md |
| Initial ERD/schema | Ownership-bearing composite relationships and balanced financial journals | DATABASE_DESIGN.md |
| Tenant strategy | Application scoping, PostgreSQL RLS, constrained relationships, isolated jobs/cache/exports | SECURITY_STRATEGY.md |
| Wallet architecture | Immutable double entry; reservations before dispatch; uncertain-result reconciliation | WALLET_ARCHITECTURE.md |
| Telegram architecture | Shared durable inbox/outbox and worker pool; secret verification and per-bot deduplication | TELEGRAM_ARCHITECTURE.md |
| Skills discovery | Disk-wide inventory, three trusted source repositories, category mapping and explicit gaps | ENGINEERING_SKILLS_INVENTORY.md |
| Skills selected | Official Vercel React performance and web interface review skills | ENGINEERING_SKILLS_INVENTORY.md |
| Actual installation | Two project skills installed at pinned commit; entrypoints byte-verified | evidence/skill-installation-verification.json |
| Missing dependencies | No Docker, psql or bd executable found on PATH; database/service availability not established | REPOSITORY_AUDIT.md |
| Risks | Unknown provider semantics, tenant leakage, uncertain purchases, currency confusion, Telegram payment rules | TECHNICAL_RISKS.md |
| Roadmap | Approval-gated phases 0–8 with tests and operational exit criteria | IMPLEMENTATION_ROADMAP.md |
| Owner decisions | Architecture approval, design confirmation, currency, retail settlement, deployment and provider policy | OWNER_DECISIONS.md |
| Handoff | Paired skill-generated handoff and execution plan in plans/handoffs | ../plans/handoffs/ |

## Architecture recommendation

Prefer a modular monolith over microservices for the first release. Use Django/DRF for authentication, migrations, permissions and operational administration; React/TypeScript/Vite for the custom RTL interface; PostgreSQL for relational ownership, RLS and money; Redis/Celery for bounded background work. Keep HTTP adapters outside domain services and put all consequential mutations in explicit service functions. These are proposed choices, not installed application dependencies.

FastAPI is viable, but requires assembling more authentication/admin/migration pieces for this admin-heavy product. No measured throughput requirement justifies that extra assembly yet. Django's built-in capabilities and FastAPI's API-oriented features were checked against their official documentation; this choice is an engineering judgment. See [Django security](https://docs.djangoproject.com/en/5.2/topics/security/), [DRF](https://www.django-rest-framework.org/), and [FastAPI features](https://fastapi.tiangolo.com/features/).

Use Django 5.2 LTS as the proposed support line, latest patched compatible versions when implementation starts. Do not copy historical dependency versions from the design brief. Pin application and image versions after resolving the complete Python/DRF/Celery/PostgreSQL/Node compatibility set. See [Django supported versions](https://www.djangoproject.com/download/) and [Vite prerequisites](https://vite.dev/guide/).

## External capability boundaries

No request headers, authentication scheme, body fields, response shapes, pagination, rate limits or write semantics were verified for Connectix. HTTP 404 does not prove that the API is discontinued: it may require a different documentation URL, access control, or provider assistance. Never implement guessed bearer authentication or guessed endpoint names.

Telegram's current documentation supports managed bots, so the brief's blanket statement that bots cannot participate in creating other bots is outdated. The narrower BotFather-created bot plus submitted token flow remains the requested initial implementation. Managed-bot onboarding is a later option requiring an explicit product decision. See [Managed Bots](https://core.telegram.org/bots/features#managed-bots).

Telegram requires Stars for digital goods/services sold inside Telegram. Treat VPN subscription sales in the bot as subject to that rule until the provider/platform confirms otherwise; a generic external gateway or manual recharge must not be used as a policy workaround. This is a launch dependency, not an implemented payment method. See [Telegram digital-goods payments](https://core.telegram.org/bots/payments-stars).

## What can proceed without provider documentation

- After architecture approval: local identity, tenant enforcement, migrations, audit, admin reseller management, design primitives, ledger primitives and local recharge review.
- Keep provider-derived values unavailable, with reason and freshness, instead of fake zeroes or fake plans.
- Before integration: obtain an OpenAPI export, sanitized examples, documented authentication and sandbox terms; begin with read-only contract checks.
- Before purchases: verify definitive success/failure signals, reconciliation lookup or provider idempotency, ownership mapping and legal/commercial permission for virtual reselling.

## Verification and completion limits

HTTP probe results, repository environment, skill sources, complete on-disk inventory, installation hashes and documentation checks are retained in docs/evidence. No production token was supplied or used; no authenticated provider call, upstream write, database migration, application build, UI test or deployment was performed. This is not a production-readiness claim.

The [documentation validation record](evidence/documentation-validation.json) confirms required-file presence, local-link/fence checks, input-copy integrity, inventory counts, installation entrypoint hashes and handoff/plan structure. These checks validate the assessment package only.

The owner responded that only the supplied material is currently available. No immediate action is required from the owner to read this assessment. API-dependent delivery stays gated; a Persian support-request draft is included in OWNER_DECISIONS.md. No major architecture or destructive change may start until the requested approval is given.
