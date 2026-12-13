# Architecture

One platform, many purposes. A **purpose** is a use case — buying from the
store, selling what's on your shelves, recording a home inventory,
decluttering before a move. Each purpose is a manifest; the engine, tool
gateway, item store, jobs and connectors are shared.

```
 App (web, mobile)  ── audio + camera frames ──▶  Gemini Live
   │  UI tools run here                            (ephemeral token,
   │                                                scoped to a purpose)
   ▼
 API (Next.js route handlers)
   /api/live-token   token per purpose
   /api/tools/:name  gateway for data tools
   /api/items        item CRUD, publish
   /api/scan         one-frame scan, no voice
   │
   ├─▶ Item store (file adapter in dev → Postgres + pgvector)
   └─▶ Job queue (in-process → Cloud Tasks / Pub/Sub)
          └─ enrichers (pricing) and connectors (marketplaces)
```

## Principles

1. **Live media never passes through our servers.** The browser streams
   audio and camera frames straight to Gemini Live with a single-use token
   minted for one purpose. The backend only handles tool calls and data,
   which keeps it cheap to scale.
2. **Purposes are data, not branches.** `src/purposes/*` declares the
   prompt, tools (and whether each runs in the browser or on the server),
   the item attribute schema, enrichers and publish targets. Adding a use
   case is adding a manifest and listing it in `src/purposes/index.ts`.
3. **One gateway for data tools.** `/api/tools/:name` checks the purpose
   allows the tool, validates arguments against the declared schema, runs
   the handler and writes an audit line. Model-recoverable errors go back as
   `{ error }` so the model can correct itself.
4. **One item model.** Fixed columns plus purpose-specific `attributes`.
   Every query is scoped to a workspace. Until sign-in exists, each browser
   gets its own private workspace from an HttpOnly cookie (`src/proxy.ts`);
   only a hash of it is stored. See [SECURITY.md](SECURITY.md).
5. **Repeat sightings merge.** The camera sees the same object in many
   frames; `dedupe.ts` matches by embedding when available, else by title
   tokens within a category, and never across a brand/model/room conflict.
6. **Facts come from data, not the model.** Prices come from marketplace
   listings via enrichers; prompts forbid quoting prices from memory.
7. **Slow work is asynchronous and idempotent.** Tool calls return in
   milliseconds; enrichers run as jobs and report state per item.
8. **Publishing is a user action.** Connectors are never model tools.
9. **Two-sided by default.** The storefront is itself a connector: a seller
   lists a scanned item at an asking price, it appears in the store's
   pre-loved department (search, voice tools and product pages treat it like
   any product), and buying it marks the item sold for the seller.

## Code map

| Path | What |
| --- | --- |
| `src/engine/live/` | Purpose-agnostic Gemini Live config and `useLiveSession` hook (mic, camera frames, playback, tool plumbing) |
| `src/engine/tools/` | JSON Schema subset, validator, client tool dispatcher |
| `src/purposes/` | Purpose manifests and registry |
| `src/server/items/` | Item model, repository port, dev file adapter, use cases, dedupe |
| `src/server/tools/` | Server tool handlers and audit log |
| `src/server/jobs/` | Job queue port and enrichment scheduling |
| `src/server/enrichers/` | Pricing providers |
| `src/server/connectors/` | Marketplace connectors |
| `src/server/vision/` | One-shot frame extraction with structured output |
| `src/server/photos/` | Photo crops from camera frames (Gemini 0–1000 boxes) and the photo store |
| `src/server/marketplace/` | Listed items as store products for the pre-loved department |
| `src/components/scan/` | Scanner UI shared by camera purposes |
| `src/server/security.ts` | Same-origin check, rate limits, body size caps for every API route |
| `src/proxy.ts` | Issues the per-browser workspace cookie |
| `db/schema.sql` | Target Postgres + pgvector schema |

## Adding a purpose

1. Create `src/purposes/<id>.ts` exporting a `PurposeManifest`. Camera
   purposes can reuse `cameraItemTools(attributesSchema)`.
2. Add it to the list in `src/purposes/index.ts`.
3. If it needs a new server tool, add the handler to
   `src/server/tools/handlers.ts` (the registry test fails until you do).

Camera purposes get `/scan/<id>` automatically.

## Scaling path

| Now (single instance) | Next |
| --- | --- |
| File item store in `.data/` | Postgres adapter for `ItemRepository` using `db/schema.sql`; pgvector for dedupe |
| Photos in `.data/photos`, served by `/api/photos` | Cloud Storage bucket behind `PhotoStore`, served directly |
| Store in USD only; sellers type a dollar price | Store currency per market; convert pricing estimates for the suggested price |
| Orders just mark items sold | Payments, seller payouts and notifications |
| In-process job queue | Cloud Tasks or Pub/Sub behind `JobQueue`; pending jobs survive restarts |
| `x-workspace-id` header / demo workspace | Auth (users, workspaces, roles); workspace from the verified session |
| Title-based dedupe | Image embeddings of item crops |
| Tool log in stdout / JSONL | `tool_calls` table, per-session cost meter (frames, tokens) |
| Copy-paste listing connector | eBay Inventory API connector, then others with APIs |
| Storefront voice session in `storefront-provider.tsx` | Move it onto `useLiveSession` + the dispatcher, so the shop purpose uses the same engine as the scanner |
