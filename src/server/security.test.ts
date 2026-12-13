import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";

import { NextRequest } from "next/server";
import sharp from "sharp";

import { validate } from "@/engine/tools/validate";
import { isWorkspaceToken, mintWorkspaceToken, WORKSPACE_COOKIE } from "@/lib/workspace-cookie";
import { cropFrame } from "@/server/photos/crop";
import { decodeFrame } from "@/server/photos";
import { isPhotoFileName, photoUrl } from "@/server/photos/store";
import {
  checkRateLimit,
  checkSameOrigin,
  readJsonObject,
  resetRateLimits,
} from "@/server/security";
import { resolveWorkspaceId, workspaceIdFromToken } from "@/server/workspace";

function request(path: string, init: { headers?: Record<string, string>; body?: string; method?: string } = {}) {
  return new NextRequest(`http://shop.test${path}`, {
    method: init.method ?? (init.body ? "POST" : "GET"),
    headers: { host: "shop.test", ...init.headers },
    body: init.body,
  });
}

describe("checkSameOrigin", () => {
  it("allows same-origin browser requests and non-browser clients", () => {
    assert.equal(checkSameOrigin(request("/api/scan", { headers: { "sec-fetch-site": "same-origin" } })), null);
    assert.equal(checkSameOrigin(request("/api/scan", { headers: { origin: "http://shop.test" } })), null);
    assert.equal(checkSameOrigin(request("/api/scan")), null);
  });

  it("blocks cross-site requests", () => {
    assert.equal(
      checkSameOrigin(request("/api/scan", { headers: { "sec-fetch-site": "cross-site" } }))?.status,
      403,
    );
    assert.equal(
      checkSameOrigin(request("/api/scan", { headers: { "sec-fetch-site": "same-site" } }))?.status,
      403,
    );
    assert.equal(
      checkSameOrigin(request("/api/scan", { headers: { origin: "https://evil.example" } }))?.status,
      403,
    );
    assert.equal(checkSameOrigin(request("/api/scan", { headers: { origin: "null" } }))?.status, 403);
  });
});

describe("checkRateLimit", () => {
  beforeEach(() => resetRateLimits());
  const limit = { bucket: "test", perClient: 2, global: 3 };

  it("limits each client, then the whole instance", () => {
    const a = request("/x", { headers: { "x-forwarded-for": "1.1.1.1" } });
    const b = request("/x", { headers: { "x-forwarded-for": "2.2.2.2" } });
    assert.equal(checkRateLimit(a, limit, 0), null);
    assert.equal(checkRateLimit(a, limit, 0), null);
    const blocked = checkRateLimit(a, limit, 0);
    assert.equal(blocked?.status, 429);
    assert.ok(Number(blocked?.headers.get("retry-after")) >= 1);
    // a's third call still counted globally: b gets one before the global cap.
    assert.equal(checkRateLimit(b, limit, 0)?.status, 429);
  });

  it("resets after the window", () => {
    const a = request("/x");
    checkRateLimit(a, limit, 0);
    checkRateLimit(a, limit, 0);
    assert.equal(checkRateLimit(a, limit, 0)?.status, 429);
    assert.equal(checkRateLimit(a, limit, 60_001), null);
  });
});

describe("readJsonObject", () => {
  it("parses a JSON object", async () => {
    const result = await readJsonObject(request("/x", { body: '{"a":1}' }), 100);
    assert.deepEqual(result.ok && result.value, { a: 1 });
  });

  it("rejects bodies over the limit, even without a content-length", async () => {
    const declared = await readJsonObject(request("/x", { body: JSON.stringify({ a: "x".repeat(200) }) }), 100);
    assert.equal(!declared.ok && declared.response.status, 413);

    const stream = new ReadableStream({
      start(controller) {
        for (let i = 0; i < 10; i += 1) controller.enqueue(new TextEncoder().encode("x".repeat(50)));
        controller.close();
      },
    });
    const chunked = new Request("http://shop.test/x", {
      method: "POST",
      body: stream,
      // @ts-expect-error Node needs duplex for streamed bodies.
      duplex: "half",
    });
    const result = await readJsonObject(chunked, 100);
    assert.equal(!result.ok && result.response.status, 413);
  });

  it("rejects non-objects and invalid JSON", async () => {
    for (const body of ["[1]", "null", '"text"', "{bad"]) {
      const result = await readJsonObject(request("/x", { body }), 100);
      assert.equal(!result.ok && result.response.status, 400, body);
    }
  });
});

describe("workspace sessions", () => {
  it("mints unguessable tokens", () => {
    const token = mintWorkspaceToken();
    assert.ok(isWorkspaceToken(token));
    assert.notEqual(token, mintWorkspaceToken());
  });

  it("derives the workspace from the cookie and never falls back to a shared one", () => {
    const token = mintWorkspaceToken();
    const withCookie = request("/api/items", { headers: { cookie: `${WORKSPACE_COOKIE}=${token}` } });
    assert.equal(resolveWorkspaceId(withCookie), workspaceIdFromToken(token));
    assert.ok(!workspaceIdFromToken(token).includes(token));

    assert.equal(resolveWorkspaceId(request("/api/items")), null);
    assert.equal(
      resolveWorkspaceId(request("/api/items", { headers: { cookie: `${WORKSPACE_COOKIE}=demo` } })),
      null,
    );
    // The old header no longer picks a workspace.
    assert.equal(resolveWorkspaceId(request("/api/items", { headers: { "x-workspace-id": "demo" } })), null);
  });
});

describe("validate size caps", () => {
  it("caps arrays, objects and strings even when the schema doesn't", () => {
    assert.ok(validate(Array(101).fill(1), { type: "array", items: { type: "integer" } }).length);
    assert.ok(validate("x".repeat(2001), { type: "string" }).length);
    const wide = Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`k${i}`, 1]));
    assert.ok(validate(wide, { type: "object" }).length);
  });

  it("enforces minItems and maxItems", () => {
    const box = { type: "array" as const, items: { type: "integer" as const }, minItems: 4, maxItems: 4 };
    assert.deepEqual(validate([1, 2, 3, 4], box), []);
    assert.ok(validate([1, 2, 3], box).length);
    assert.ok(validate([1, 2, 3, 4, 5], box).length);
  });

  it("ignores inherited property names", () => {
    const schema = { type: "object" as const, additionalProperties: false, properties: { a: { type: "string" as const } } };
    assert.ok(validate({ constructor: "x" }, schema).length);
    assert.ok(validate(JSON.parse('{"__proto__": {"polluted": true}}'), schema).length);
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
  });
});

describe("photos", () => {
  it("only accepts random file names", () => {
    assert.ok(isPhotoFileName("0f8fad5b-d9cb-469f-a165-70867728950e.jpg"));
    for (const name of ["../items.json", "..%2Fitems.json", "a.jpg", "0f8fad5b-d9cb-469f-a165-70867728950e.jpg/..", ""]) {
      assert.equal(isPhotoFileName(name), false, name);
    }
    assert.equal(photoUrl("x.jpg"), "/api/photos/x.jpg");
  });

  it("rejects frames that aren't JPEG", () => {
    assert.equal(decodeFrame(Buffer.from("<svg/>").toString("base64")), null);
    assert.equal(decodeFrame(123), null);
  });

  it("refuses decompression bombs", async () => {
    const huge = await sharp({
      create: { width: 9000, height: 9000, channels: 3, background: "#fff" },
      limitInputPixels: false,
    })
      .jpeg({ quality: 10 })
      .toBuffer();
    await assert.rejects(cropFrame(huge));
  });

  it("strips EXIF (e.g. GPS location) from saved crops", async () => {
    const withExif = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#888" } })
      .jpeg()
      .withExif({ IFD0: { Artist: "secret-owner" } })
      .toBuffer();
    assert.ok((await sharp(withExif).metadata()).exif);
    const crop = await cropFrame(withExif);
    assert.equal((await sharp(crop).metadata()).exif, undefined);
  });
});
