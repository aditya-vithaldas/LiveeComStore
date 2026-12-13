import { NextResponse, type NextRequest } from "next/server";

/**
 * Request guards shared by every API route. They run in the route handlers
 * themselves (not only in proxy.ts) so a proxy bypass can't skip them.
 *
 * - Same-origin check: state-changing and paid endpoints only answer requests
 *   made by this site's own pages, which blocks cross-site request forgery
 *   and other sites spending our Gemini quota.
 * - Rate limits: per client and per instance, in memory. The global cap bounds
 *   cost even when a caller spoofs its address. Production should add an edge
 *   limit (Cloud Armor or API Gateway) because each instance counts alone.
 * - Body size caps: bodies are read with a hard limit instead of trusting the
 *   caller to send something small.
 */

export type Guarded<T> = { ok: true; value: T } | { ok: false; response: NextResponse };

function forbidden(message: string) {
  return NextResponse.json({ error: message }, { status: 403 });
}

/** The host the browser addressed, as seen behind a proxy. */
function requestHost(request: NextRequest) {
  return (
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    request.headers.get("host") ||
    request.nextUrl.host
  );
}

/**
 * Rejects requests a browser marks as coming from another site. Requests
 * without these headers (curl, server-to-server) pass, and are left to the
 * rate limits.
 */
export function checkSameOrigin(request: NextRequest): NextResponse | null {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    return forbidden("Cross-site requests are not allowed.");
  }

  const origin = request.headers.get("origin");
  if (origin && origin !== "null") {
    let originHost: string;
    try {
      originHost = new URL(origin).host;
    } catch {
      return forbidden("Invalid origin.");
    }
    if (originHost !== requestHost(request)) {
      return forbidden("Cross-site requests are not allowed.");
    }
  } else if (origin === "null") {
    return forbidden("Cross-site requests are not allowed.");
  }
  return null;
}

type Window = { count: number; resetAt: number };

const globalLimits = globalThis as typeof globalThis & { __rateWindows?: Map<string, Window> };

function windows() {
  globalLimits.__rateWindows ??= new Map();
  return globalLimits.__rateWindows;
}

/** Test hook: forget every counter. */
export function resetRateLimits() {
  windows().clear();
}

function hit(key: string, limit: number, windowMs: number, now: number) {
  const store = windows();
  if (store.size > 20_000) {
    for (const [entryKey, entry] of store) if (entry.resetAt <= now) store.delete(entryKey);
  }
  const current = store.get(key);
  if (!current || current.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterMs: 0 };
  }
  current.count += 1;
  return { allowed: current.count <= limit, retryAfterMs: current.resetAt - now };
}

export function clientAddress(request: NextRequest) {
  return (
    request.headers.get("x-real-ip")?.trim() ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "local"
  );
}

export type RateLimit = {
  /** Name of the bucket, e.g. "scan". */
  bucket: string;
  /** Requests per client per window. */
  perClient: number;
  /** Requests per instance per window, across all clients. */
  global: number;
  windowMs?: number;
};

export function checkRateLimit(
  request: NextRequest,
  { bucket, perClient, global, windowMs = 60_000 }: RateLimit,
  now = Date.now(),
): NextResponse | null {
  const perClientHit = hit(`${bucket}:ip:${clientAddress(request)}`, perClient, windowMs, now);
  const globalHit = hit(`${bucket}:global`, global, windowMs, now);
  const blocked = !perClientHit.allowed ? perClientHit : !globalHit.allowed ? globalHit : null;
  if (!blocked) return null;

  return NextResponse.json(
    { error: "Too many requests. Wait a moment and try again." },
    {
      status: 429,
      headers: { "retry-after": String(Math.max(1, Math.ceil(blocked.retryAfterMs / 1000))) },
    },
  );
}

function tooLarge(maxBytes: number) {
  return NextResponse.json(
    { error: `Request body is too large (max ${Math.floor(maxBytes / 1024)} KB).` },
    { status: 413 },
  );
}

/**
 * Reads a JSON object body, stopping as soon as it passes `maxBytes`.
 * Anything other than a JSON object is a 400.
 */
export async function readJsonObject(
  request: Request,
  maxBytes: number,
): Promise<Guarded<Record<string, unknown>>> {
  const declared = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { ok: false, response: tooLarge(maxBytes) };
  }

  const chunks: Uint8Array[] = [];
  let received = 0;
  const reader = request.body?.getReader();
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > maxBytes) {
        await reader.cancel().catch(() => {});
        return { ok: false, response: tooLarge(maxBytes) };
      }
      chunks.push(value);
    }
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: "Expected a JSON body." }, { status: 400 }),
    };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Expected a JSON object." }, { status: 400 }),
    };
  }
  return { ok: true, value: parsed as Record<string, unknown> };
}

/** Body caps per route family. */
export const BODY_LIMITS = {
  /** Tool calls and scans carry one camera frame (2 MB JPEG as base64). */
  withFrame: 3 * 1024 * 1024,
  small: 16 * 1024,
} as const;

/** Rate limits per route family (per minute). */
export const RATE_LIMITS = {
  liveToken: { bucket: "live-token", perClient: 10, global: 120 },
  scan: { bucket: "scan", perClient: 20, global: 240 },
  tools: { bucket: "tools", perClient: 300, global: 6000 },
  write: { bucket: "write", perClient: 60, global: 3000 },
  orders: { bucket: "orders", perClient: 20, global: 600 },
} satisfies Record<string, RateLimit>;

/** Logs the real error and returns a generic one, so internals don't leak. */
export function internalError(context: string, error: unknown, message: string, status = 500) {
  console.error(
    JSON.stringify({
      kind: "error",
      context,
      error: error instanceof Error ? error.message : String(error),
    }),
  );
  return NextResponse.json({ error: message }, { status });
}
