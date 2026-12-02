# Connectix API audit

Checked & Updated: 2026-11-25. **Specification obtained and gateway confirmed live; ready for safe read-only adapter implementation once token is placed securely in backend config.**

The official specification was retrieved directly from the authenticated seller portal Explorer (`https://seller.connectix.vip/profile/api-token`, Swagger UI export):
- **Saved clean specification:** [`docs/specs/connectix-seller-external-api-v1.2.0.json`](specs/connectix-seller-external-api-v1.2.0.json) (`82,995` bytes, SHA-256 `ecda64fe052a9853f3aa1e6f39dbd242c750f0fa0779f3641887c46ef51fb828`, synthetic email only `john.doe@example.com`, zero live secrets/PII).
- **Title & Standard:** `Seller External API` v`1.2.0` (`OpenAPI 3.0.3`).
- **Base Server URL:** `https://seller-api.connectix.vip/externel/v1` (`externel` spelling confirmed in official OAS `servers[0].url`).

## Live Connectivity & Retrieval Evidence

- Earlier 2026-11-18 unauthenticated probes against root/guessable doc paths (`/`, `/externel/v1`, `/docs`, `/openapi.json`, `/swagger.json`) returned `404` HTML ([connectix-http-probes.json](evidence/connectix-http-probes.json)) because Connectix embeds the Swagger Explorer strictly inside the authenticated panel (`/profile/api-token`) as a client-side OAS 3.0.3 export rather than hosting an unauthenticated public spec file.
- **2026-11-25 Direct Endpoint Gateway Probe:** An unauthenticated `GET https://seller-api.connectix.vip/externel/v1/seller/balance` (`Accept: application/json`) returned **`HTTP 401` `application/json`** with `{"message":"Unauthenticated."}` — proving the external API gateway route `/externel/v1/*` is active and validates bearer tokens as documented, rather than returning `404`.
- No live token was generated, viewed, copied, or submitted in this audit; authenticated calls wait until the owner sets their generated token in the backend's local/runtime secure environment (never in chat, docs, or frontend).

## Verified Contract Summary (`v1.2.0`, 26 Operations)

- **Authentication:** `BearerAuth` (`Authorization: Bearer <token>`) + `Accept: application/json`. Scope isolates records owned by the authenticated seller; native sub-seller records are excluded.
- **Units:** Currency `IRT` (Toman); traffic `GB` (`used_traffic`, `traffic_amount`; `null` means unlimited); duration `period` + `period_unit` (`Days` | `Weeks` | `Months` | `Years`) plus `gift_days` and `full_period_days`; dates ISO `date-time` (with `YYYY-MM-DD` on `extend-plan` and Tehran `UTC+03:30` `YYYY-MM-DD HH:mm:ss` on coupons).
- **Errors:** `401` / `403` / `404` return `{ "message": string }`; `422` returns `{ "message": string, "errors": { "<field>": string[] } }`. Rate-limit headers / `429` are not documented in OAS `1.2.0`.
- **Content-Type Quirk:** `POST /clients/store` requires **`multipart/form-data`** (whereas all other `POST` operations use `application/json`).
- **Idempotency & Concurrency:** **No idempotency key headers and no operation-lookup endpoint exist.** `POST /clients/add-plan` explicitly warns against automatic retries after an uncertain response. Safe integration MUST persist single-dispatch intent locally and reconcile ambiguous outcomes via `GET /clients/show?id=<uuid>` and `GET /seller/balance`.
- **Missing Hardware/Telemetry Capabilities:** No active VPN connection-count telemetry/session kick API is present beyond per-plan `count_of_devices`.
