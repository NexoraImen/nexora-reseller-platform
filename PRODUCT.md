# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Nexora Super Admin** (inferred primary operator from `docs/PRODUCT_BRIEF.md`): manages independent VPN resellers, permissions, customer quotas, audit events, and platform oversight from a central workspace.
- **Nexora Reseller** (inferred tenant operator from `docs/PRODUCT_BRIEF.md`): operates inside an isolated tenant workspace to register and manage their own customers, monitor daily registrations, and prepare for future subscription/wallet/Telegram bot workflows.

## Product Purpose

Nexora is a multi-tenant VPN reseller management platform built to sit on top of the Connectix Seller External API. Its purpose is to give each reseller an isolated, intuitive Persian RTL management workspace while giving Nexora central administrative control, database-enforced tenant boundaries, and auditable operations — replacing the complexity of operating directly inside a single shared upstream seller panel.

Success for the current local vertical slice means:
- Fast, reliable daily operations for Super Admin and Resellers in Persian RTL across desktop and mobile (`360px`–`1440px`).
- Strict tenant isolation (PostgreSQL RLS + server-side role/permission/version enforcement) and zero fabricated metrics or fake upstream statuses.
- A cohesive, distinctive, high-craft operational UI ready to accept Connectix and financial modules once their external contracts are supplied.

## Positioning

Unlike generic SaaS templates or raw single-account VPN panels, Nexora enforces local virtual-reseller ownership, per-tenant quotas, optimistic concurrency, and immutable domain audit trails above a single upstream seller account — keeping every tenant isolated even when upstream sees one main seller.

## Operating Context

- **Language & Direction:** Persian (`fa`), RTL (`dir="rtl"`), `Asia/Tehran` reporting day boundaries, locally hosted open-source `Vazirmatn` font (optional `IRANSansX` if locally installed).
- **Privacy & Security:** Private authenticated operations console (`noindex, nofollow, noarchive`); session cookies with CSRF protection, Argon2 passwords, login rate-limiting, `Cache-Control: no-store`, and strict separation of runtime/control/migration database roles.
- **Usage Scene:** Daily operational work in Persian on desktop workstations (`1024px`–`1440px+`) and phones (`360px`–`390px`) for looking up resellers/customers, tracking 7/30/90-day registrations, editing records/permissions/quotas, reviewing audit events, and monitoring integration readiness.

## Capabilities and Constraints

- **Implemented & Real:**
  - Session login/logout with CSRF and throttling; Super Admin & Reseller role scoping.
  - Admin reseller CRUD, granular permission assignment (`customers.read`, `customers.create`, `customers.update`, `customers.archive`), profile presets, `max_customers` quota enforcement, status suspension (with session invalidation), and password reset.
  - Reseller customer CRUD (`name`, optional `email`/`phone`, `status`), search (`q`), status filter, sorting, numbered pagination (`25` per page), and local archival with confirmation and `expected_version` optimistic locking.
  - Role-scoped overview with actual non-archived/active counts, 7/30/90-day `Asia/Tehran` daily registration series (customer & reseller), recent 5 records, and admin-only immutable `AuditLog` feed + dedicated audit log view.
- **Explicitly Unavailable / Gated (Must Never Be Fabricated):**
  - **Connectix API (`https://seller-api.connectix.vip/externel/v1`):** zero verified upstream operations (`API_AUDIT.md`); plans, VPN subscriptions, traffic usage, and configuration retrieval are blocked until OpenAPI/auth contracts arrive.
  - **Wallet, Financial Ledger & Payments:** deferred pending money-unit (IRR/Toman) and accounting decisions (`WALLET_ARCHITECTURE.md`).
  - **Dedicated Telegram Bots:** deferred pending upstream/payment eligibility (`TELEGRAM_ARCHITECTURE.md`).
- **Owner Direction (2026-11-18 & 2026-11-25):** Complete visual redesign of the existing web app now before moving on to Connectix integration; proceed autonomously without repeating questions.

## Brand Commitments

- Brand name: **Nexora / نکسورا** with shield identity (`ShieldCheck` / custom shield mark).
- Honest system communication: unavailable capabilities (`Connectix`, `Wallet`, `Subscriptions`, `Telegram`) must always be surfaced honestly as unavailable/pending documentation rather than mocked zeroes or fake healthy indicators.
- Reversible visual design assumption: the earlier light-lavender redesign (`docs/DESIGN_SYSTEM.md`) is explicitly being replaced per the owner's 2026-11-25 directive for a complete design transformation.

## Evidence on Hand

- Live local Django/DRF + PostgreSQL 18 backend and React 19 + TypeScript + Vite 8 + Tailwind CSS 4 + Motion 14 frontend.
- Locally bundled OFL `Vazirmatn` variable WOFF2 (`frontend/public/fonts/vazirmatn/vazirmatn-variable.woff2`).
- Existing automated backend (`test_foundation.py`, `test_private_indexing.py`, `test_runtime_settings.py`) and Playwright E2E/motion verification suites (`foundation.spec.ts`, `ui-motion.spec.ts`).
- Absent external material: no Connectix OpenAPI spec, no live VPN config/usage data, no real financial balances/transactions.

## Product Principles

1. **Tenant & Data Truth First:** Never obscure permissions, optimistic version conflicts, quotas, or unavailable services behind decorative chrome.
2. **Operate Over Ornament:** Every view serves daily administrative or reseller tasks with clear scanning hierarchy, dense-yet-breathable tables, and instant keyboard/pointer affordances.
3. **Resilient Mixed-Direction RTL:** Persian prose aligns right-to-left, technical identifiers (`username`, `email`, `phone`, timestamps) isolate cleanly LTR via `<bdi>`, and chronological charts progress left-to-right with Persian labels.
4. **Accessible & Motion-Respectful:** Minimum `44px` interactive hit targets, strong contrast (`>=4.5:1`), native top-layer `<dialog>` focus traps, and full `prefers-reduced-motion` support.
5. **Fast Initial Entry:** Keep initial JS/CSS lean so mobile and desktop dashboards open rapidly without heavy third-party UI kits.

## Accessibility & Inclusion

- Semantic landmarks, visible keyboard `:focus-visible`, accessible table/chart-table alternatives, `role="status"` / `role="alert"` live feedback, preserved form drafts on error, `>=4.5:1` body contrast, `16px` mobile inputs to avoid zoom, and full reduced-motion parity.
