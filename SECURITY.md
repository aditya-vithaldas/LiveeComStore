# Security and privacy

How the app protects users' data and the operator's Gemini quota, what the
December 2026 review fixed, and what is still open before a public launch.

## Model

| Concern | How it is handled |
| --- | --- |
| Whose data is whose | Each browser gets a private workspace: `src/proxy.ts` sets an HttpOnly, SameSite=Lax cookie with 256 random bits. The workspace id is a SHA-256 hash of it, so data files, logs and photo paths never contain the token. No request can choose a workspace, and there is no shared fallback. |
| Photos | Photo URLs hold only a random file name. `/api/photos/:file` serves a photo to its owner, or to anyone once its item is listed or sold. Inventory and draft photos stay private even if a URL leaks. Crops are re-encoded, which strips EXIF (including GPS). |
| Cross-site requests | Every state-changing or paid route checks `Sec-Fetch-Site` and `Origin` inside the handler (`src/server/security.ts`), not only in the proxy. |
| Gemini spend | `/api/live-token` and `/api/scan` are same-origin only and rate limited per client and per instance. Live tokens are single-use, expire after 30 minutes and are locked to one purpose's prompt and tools. |
| Input | Bodies are read with a hard size cap (3 MB with a camera frame, 16 KB otherwise). Tool arguments, REST edits and the vision model's output are all validated against the purpose's schema, with length and size caps. |
| Images | Frames must be JPEG (≤ 2 MB). Decoding is capped at 40 MP to stop decompression bombs. |
| Business rules | Status can only be set to `draft` or `ready` directly; listing and selling go through their own flows. Sold items can't be relisted or bought twice. |
| Errors | Clients get generic messages; details go to the server log. |
| Headers | `nosniff`, `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `Permissions-Policy` (camera and mic for this origin only), HSTS, no `X-Powered-By`. |
| Dependencies | Next.js 16.5.1; `npm audit` reports 0 vulnerabilities. |
| Disclosure | Scan pages tell users that camera frames and voice go to Google Gemini, and that photos become public only when listed. |

## Testing

- `npm test` includes `src/server/security.test.ts` (origin checks, rate
  limits, body caps, workspace derivation, validator caps, decompression
  bombs, EXIF stripping).
- `npm run security:smoke` runs 58 black-box attacks against a running
  server (build, then `DATA_DIR=/tmp/ss next start -p 3417`, with
  `GEMINI_API_KEY` unset). It covers workspace isolation, photo privacy,
  path traversal, CSRF, rate limits, oversized and malformed bodies,
  prototype-pollution names and business-rule bypasses. The code before this
  review passed 20 of 58; the patched code passes all 58.

## Still open before a public launch

| Item | Why it matters | Size |
| --- | --- | --- |
| Real sign-in | A workspace is tied to one browser cookie. Clearing cookies loses access, and there is no way to use two devices. | L |
| Edge rate limiting (Cloud Armor or API Gateway) | In-memory limits are per instance and reset on restart. The global cap bounds spend per instance, but not across a scaled-out service. Per-client limits trust `X-Forwarded-For`/`X-Real-IP`. | M |
| Gemini budget alert and API key restrictions | The last line of defence against spend abuse. | S |
| Payments for pre-loved orders | `/api/marketplace/orders` marks an item sold with no payment, so any visitor can "buy" a listing. It is fine for a demo, not for real sellers. | L |
| Full script CSP with nonces | Only framing and plugin directives are set today. | M |
| Production storage | The file item store and photo store are for development (one instance, local disk). Postgres and a private Cloud Storage bucket with signed URLs replace them. | L |
| Voice storefront disclosure | The shop page streams the mic to Gemini without the notice the scan pages show. The "Session internals" debug panel is also visible in production. | S |
| Retention | Items and photos are kept indefinitely; there is no delete-my-data flow. | M |
