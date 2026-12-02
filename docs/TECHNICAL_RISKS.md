# Technical and financial risk register

Initial assessment 2026-11-18; likelihood reflects available evidence, not measured production rates.

| ID | Risk / impact | Evidence and likelihood | Mitigation / launch gate | Owner |
|---|---|---|---|---|
| R01 | Unknown Connectix contract blocks functional service | High: 9 documentation GETs return 404 | Export/spec, read-only sandbox then verified writes | Nexora + provider |
| R02 | Timeout/retry creates duplicate cost or free service | Unknown provider semantics; inherent crash window | Hold, one dispatch, UNKNOWN state, authoritative lookup; no blind replay/refund | Backend |
| R03 | Cross-tenant data or credentials exposed | Shared main seller token, no upstream isolation verified | Local maps, RLS, composite FKs, scoped jobs/exports, negative tests | Security/backend |
| R04 | Concurrent purchases/quotas overdraw credit | No implementation yet; high consequence | Real PostgreSQL locking + unique keys + pending allocations + race tests | Billing |
| R05 | Ledger/recharge/refund corruption | No chart of accounts or money unit agreed | Integer explicit units, balanced immutable journals, evidence-linked refund, accountant review | Nexora/billing |
| R06 | Retail and reseller wallets conflated | Customer wallet requested, settlement undefined | Separate liabilities and flows; defer retail wallet until explicit design | Product/billing |
| R07 | Bot digital sales violate platform payment policy | Official Telegram digital-goods Stars rule | Decide compliant Stars/eligibility and refunds; do not route around with gateway/recharge | Product/legal |
| R08 | Shared integration credential compromised | One token affects ecosystem | Server secrets, origin restrictions, log redaction, rotation and incident drill | Operations/security |
| R09 | DB isolation appears tested but bypassed | Owner/superuser bypass RLS; common test pitfall | Actual non-owner runtime role, FORCE RLS, pooled-tenant tests | Database/QA |
| R10 | Worker redelivery repeats money/provider side effect | Queues redeliver; no exactly-once guarantee | Durable inbox/outbox, claim/state transitions, no write autoretry, crash tests | Backend/QA |
| R11 | Unverified design/fonts delay UI | Candidate found, owner not confirmed; no fonts/screenshot supplied | Confirm contract before UI; lawful local fallback; no fake source approval | Product/frontend |
| R12 | Local development cannot prove DB/container behavior | Docker/psql absent from PATH | Approved PostgreSQL test service and Linux container runtime before acceptance | Operations |
| R13 | Skill availability mistaken for expertise | 1,286 on-disk entries; many unreviewed or irrelevant | Explicit evidence levels, source/hash records, phase-specific loading; G/H gaps retained | Engineering |
| R14 | Commercial/legal eligibility of VPN reselling unknown | No provider terms/jurisdiction supplied | Owner confirms provider resell rights, target markets, processor and platform eligibility | Nexora |
| R15 | Restore fails or encryption keys lost | No infrastructure/backup policy | Encrypted DB+key backups, restore drill, agreed RPO/RTO, reconciliation after recovery | Operations |

Highest priority order: R01 provider feasibility, R02/R05 money semantics, R03/R09 isolation, R07 payment eligibility. Local foundation may proceed after approval without enabling provider-dependent features. Production launch cannot proceed with unresolved critical risks merely because local tests pass.

Sources grounding platform mechanics: [PostgreSQL RLS](https://www.postgresql.org/docs/current/ddl-rowsecurity.html), [Celery task semantics](https://docs.celeryq.dev/en/stable/userguide/tasks.html), [Telegram Stars](https://core.telegram.org/bots/payments-stars). Connectix availability evidence is local in evidence/connectix-http-probes.json.
