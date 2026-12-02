# ADR-0001: Django/DRF modular monolith and PostgreSQL

**Date:** 2026-11-18
**Status:** accepted for local foundation on 2026-11-18
**Deciders:** owner authorized continued implementation in chat; operational launch remains gated

## Context

The repository contains no application stack. Nexora needs relational tenant isolation, authentication, operational administration, reliable money workflows and a custom Persian dashboard. Provider contracts are unavailable and no measured scale requirement justifies distributed services.

## Decision

Propose Django/DRF with explicit domain services and PostgreSQL; React/TypeScript/Vite custom frontend; one Redis/Celery worker pool. Same-origin sessions with CSRF; database RLS plus composite tenant FKs. Pin compatible patched dependencies during approved foundation work.

## Alternatives Considered

- FastAPI: strong API/schema tooling; more separate auth/admin/ORM/migration assembly for this product. Reconsider if team expertise or verified async workload makes it simpler.
- Microservices: independent scale/deployment, but distributed finance/identity/operations cost is unjustified at this stage.
- Copy neighboring Nexora app: possible reuse only after explicit source/security audit; no authorization or evidence that its backend fits this new reseller model.

## Consequences

One codebase and transaction boundary reduce operational complexity. Django tenant scoping is not automatic: RLS, explicit context, protected admin paths and isolation tests remain mandatory. PostgreSQL and a supported container/test environment are needed; no current application dependency has been installed.
