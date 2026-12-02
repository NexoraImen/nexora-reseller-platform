# ADR-0002: Immutable ledger and uncertain-write reconciliation

**Date:** 2026-11-18
**Status:** proposed
**Deciders:** owner and accounting review pending

## Context

The brief requires immutable money history and protection from duplicate deductions. PostgreSQL and an external provider cannot share an atomic commit. Connectix idempotency, lookup and refund behavior are unverified.

## Decision

Propose a balanced immutable operational subledger with explicit units, available/held credit, unique intent keys and a durable dispatch state machine. Timeouts become UNKNOWN and retain holds; no automatic replay/refund without authoritative evidence. Keep retail customer liabilities separate from reseller wholesale funding.

## Alternatives Considered

- Mutable balance only: smallest schema, but fails traceability/reconstruction and cannot explain adjustments.
- Deduct then refund on timeout: appears convenient, but can deliver a subscription and release credit simultaneously.
- Retry every Celery failure: handles transient reads, but can repeat paid writes; queue acknowledgements cannot prove external nonfulfillment.

## Consequences

Extra journal/hold/reconciliation state is necessary to expose uncertainty. Full unattended sales depend on verified provider semantics. Currency, accounting recognition and customer retail flow remain owner decisions; local invariants must be tested under actual PostgreSQL races and commit-time constraints.
