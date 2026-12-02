# Connectix integration proposal

Status: proposed; contracts absent. No endpoint or payload below is an upstream contract.

## Boundary

Dashboard/bot handler → authorized domain service → owned local mapping → Connectix adapter → fixed approved upstream origin. Controllers cannot supply arbitrary URLs, provider IDs, authentication headers or retries. The adapter receives validated local operation context and uses documented fields only once available.

Keep one adapter module initially. Candidate internal capabilities are catalog reads, owned-client reads, provision, renew, disable, usage, config and operation lookup. Do not implement stubs returning fake success. Unsupported capabilities raise a typed unavailable error and are hidden/disabled with an explanation.

## Transport policy

- TLS verification mandatory; restrict configured origin and redirects to prevent token leakage/SSRF. Configuration changes are privileged, audited, and validated.
- Token injected from server-side secret storage; never in Vite variables, URLs, exception text, browser responses or fixtures. Auth header remains unknown until documented.
- Proposed initial timeout budget: 5s connect, 20s read, 30s total per attempt; tune only from verified contracts and observed sandbox behavior. Bound response size and validate response types/schemas.
- Read-only retries: at most two additional attempts with capped exponential backoff/jitter for confirmed transient failures; honor documented Retry-After. These numbers are local policy, not provider limits.
- Writes: zero automatic transport/queue retries after a dispatch may have occurred. Explicitly persist dispatch intent first. Documented provider idempotency, if proven, may later allow replay using the exact same key.
- One main upstream token means throttling must be global as well as fair per reseller. Unknown limits start conservatively; do not invent an upstream SLA. Circuit-break read traffic under repeated failures without converting stale values to fresh ones.

## State and reliability

Store external operation identity, purchase reference, request fingerprint, sanitized outcome, status, attempt count, started/completed timestamps and correlation ID. Write intent and transactional outbox together. The queue is delivery transport, never the source of purchase truth.

A worker claims a local operation under a short transaction and records DISPATCHING before the network call. It releases database locks for network I/O. A crash in DISPATCHING becomes UNKNOWN for reconciliation; a redelivered job must not reissue the write. Finalization uses state/version checks and unique financial references to ensure a single capture.

Creating a client is also a potentially non-idempotent write. A timeout may leave an orphan client; use a documented request reference/lookup if available, otherwise quarantine for provider-assisted reconciliation. Do not create again merely because local mapping is missing.

## Error translation and logs

Typed categories: invalid credentials, invalid request, forbidden capability, throttled, upstream unavailable, contract mismatch, definitive rejection, outcome unknown. Translate to short Persian messages with a request ID and useful next action; never raw upstream error bodies. A timeout on a purchase returns pending/review status, not failed or success.

Log operation type, local correlation/purchase/tenant IDs, upstream status class, duration and error category. Exclude request/response bodies by default, credentials, configuration URLs, customer names and Telegram tokens. Provider errors may echo secrets; allowlist logged fields. Restricted API logs retain evidence hashes/reference IDs instead of full payloads.

## Health and tests

Separate local liveness, DB/queue readiness and upstream health. External outages should degrade the integration, not trigger application restart loops. Dashboard shows last checked time, read/write availability, queue age and unresolved operation count. Health checks never purchase or create clients.

Use sanitized spec-derived fixtures, an HTTP test transport, fake clock and failure injection. Test malformed JSON, wrong schemas, auth errors, 429, timeout after provider success, connection reset, duplicate job, crash before/after dispatch, stale catalog, wrong-tenant mapping and key reuse with a different payload. No money or VPN links may be fabricated in a production response.

Reference: [Celery task acknowledgement and idempotency](https://docs.celeryq.dev/en/stable/userguide/tasks.html). Queue redelivery is expected; application state must make it safe.
