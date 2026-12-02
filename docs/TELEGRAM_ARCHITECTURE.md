# Dedicated reseller bot architecture

Status: proposed; no bot connected, webhook changed or message sent. Current official documentation checked 2026-11-18.

## Onboarding and platform constraints

Initial requested flow: reseller creates a bot through BotFather, submits the token to an authenticated backend endpoint, backend calls getMe, verifies a bot identity, prevents duplicate/cross-tenant binding, encrypts the token, configures a public HTTPS webhook and checks getWebhookInfo. Report active only after registration succeeds. Store failure state and allow explicit reconnect; do not overwrite an already-active bot binding based only on a new token.

Encrypt token using an established authenticated-encryption library, unique nonce and key version. Keep master key outside the DB and logs; define rotation and key-backup restore. Validate token size/form before a bounded outbound call. The API token appears in Telegram API URL paths, so HTTP client/APM/exception logs must redact full request URLs. Responses return bot ID/username/status, never token or webhook secret.

The brief's absolute restriction on bot creation is outdated: current Telegram documentation includes managed bots with owner participation and management-mode setup. Retain BotFather onboarding for the first release; do not implement management mode or assume a generic createBot endpoint. See [Managed Bots](https://core.telegram.org/bots/features#managed-bots).

## Durable centralized update processing

1. Route `/webhooks/telegram/{opaque_bot_binding}` to a persisted active bot. This is a proposed Nexora route, not Telegram's API. The binding is not a token and does not prove authentication.
2. Verify the per-bot `X-Telegram-Bot-Api-Secret-Token` in constant time before accepting a bounded JSON body. Reject missing/wrong secrets and inactive bindings. Secret exemptions are limited to this webhook; normal web CSRF remains enforced.
3. Insert durable inbox row under unique `(bot_id,update_id)` and local owner. A duplicate returns success after confirming the original row exists. Commit inbox plus outbox before acknowledging; on DB failure return non-success so delivery can retry. Redis enqueue alone is not durable acceptance.
4. Shared workers derive tenant from binding, validate sender/user/chat/action and re-check current reseller permissions/limits. Register a local customer by bot+Telegram user; names/usernames are display text, not proof of identity.
5. Callback data carries a short opaque action/quote reference with expiration, expected bot/user/customer and one-use nonce. Server resolves plan/price and checks state. Acknowledge callback promptly; purchases use the same service/idempotency rules as dashboard requests.
6. Preserve ordering per customer or subscription for consequential actions using row locks/state versions. Out-of-order updates cannot replay consumed actions. Retrying an inbox handler never redispatches an UNKNOWN provider write.

Use one bounded worker pool for all bots, with fair per-bot/tenant quotas and platform-wide backpressure. No subprocess per bot. Jobs reference token record IDs rather than carrying plaintext tokens through broker payloads. Bot connection/disconnection/suspension and secret rotations are audited.

## Features and dependencies

| Feature | Implementation | Gate |
|---|---|---|
| Start/registration/support | Local customer map, persisted reseller welcome/support settings | Privacy/retention policy and bot association |
| Available plans | Enabled local assignments with verified catalog snapshot | Real provider catalog; no mock plans |
| Wallet/balance/history | Explicit retail customer wallet if approved, distinct from reseller wallet | Retail liability/settlement design unresolved |
| Purchase/renewal | Shared purchase orchestration; reserve reseller wholesale credit and verified customer entitlement/payment | Provider semantics + payment policy |
| Configuration delivery | Owned mapping, verified config retrieval, private intended recipient | Confirmed upstream endpoint; no logs or fabricated links |
| Usage/expiry | Verified snapshots with last-updated indication | Provider telemetry capability |
| Bot health | getMe/getWebhookInfo, inbox lag, heartbeat, errors | Public HTTPS and test bot |

Telegram digital-goods payments must use Stars (`XTR`). Bot subscription sales are treated as digital services for planning; validate permitted offering and merchant/region terms before launch. External gateways/manual funding are not assumed valid substitutes for in-bot checkout. Outside-Telegram reseller funding is a distinct business flow. See [Stars payment requirements](https://core.telegram.org/bots/payments-stars).

Do not fulfill on pre-checkout callback alone. For a selected compliant processor, persist/verify successful payment, unique processor charge, amount, currency, bot, tenant and order. If a retail payment succeeds but provisioning remains UNKNOWN, show pending and reconcile; do not silently refund and risk delivering free service. If provisioning definitively fails, execute the processor-specific approved refund workflow with an audit trail.

## Retries and health

Respect documented retry_after for throttling. Bound retries for read/health operations. Outbound messages can duplicate after an acknowledgement is lost; prefer updating a known message where appropriate and never let notification retries repeat financial actions. Do not claim exactly-once Telegram message delivery.

Health distinguishes token invalid, webhook unregistered, pending updates, worker lag, provider outage and disabled reseller. Last success/error timestamps and sanitized categories are visible to authorized users. A bot outage must not mutate financial truth. Do not discard pending updates by setting drop_pending_updates without an explicit operational decision.

## Tests

Wrong/missing secret; another bot binding; duplicate update; callback from wrong user; expired/replayed quote; malformed/oversized update; DB failure before ack; queue outage after inbox commit; worker crash/redelivery; suspended reseller; invalid/revoked token; Telegram 429; token echo redaction; two bots with same update_id; successful payment with wrong currency/amount/tenant; provider UNKNOWN; config delivery to wrong chat. No real customer messages in automated tests.

References: [Telegram API/getMe](https://core.telegram.org/bots/api#getme), [setWebhook](https://core.telegram.org/bots/api#setwebhook), [getWebhookInfo](https://core.telegram.org/bots/api#getwebhookinfo), [Update deduplication](https://core.telegram.org/bots/api#update), [Stars](https://core.telegram.org/bots/payments-stars). No unsupported throughput or webhook retry SLA is assumed.
