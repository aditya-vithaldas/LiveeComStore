/**
 * Black-box security checks against a running server.
 *
 *   npm run build && DATA_DIR=/tmp/ss-data npx next start -p 3417
 *   BASE=http://127.0.0.1:3417 node scripts/security-smoke.mjs
 *
 * Run it with GEMINI_API_KEY unset: it checks the paid endpoints fail safely
 * without spending anything. Exits non-zero if any check fails.
 */
import sharp from "sharp";

const BASE = process.env.BASE ?? "http://127.0.0.1:3417";
const HOST = new URL(BASE).host;
const results = [];

function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

/** A browser-like client with its own cookie jar. */
function client(ip) {
  let cookie = "";
  return {
    get cookie() {
      return cookie;
    },
    async fetch(path, { headers = {}, json, body, method, sameOrigin = true } = {}) {
      const response = await fetch(`${BASE}${path}`, {
        method: method ?? (json !== undefined || body !== undefined ? "POST" : "GET"),
        headers: {
          ...(sameOrigin ? { "sec-fetch-site": "same-origin", origin: BASE } : {}),
          ...(json !== undefined ? { "content-type": "application/json" } : {}),
          ...(cookie ? { cookie } : {}),
          "x-forwarded-for": ip,
          ...headers,
        },
        body: json !== undefined ? JSON.stringify(json) : body,
        redirect: "manual",
      });
      const setCookie = response.headers.get("set-cookie");
      if (setCookie) cookie = setCookie.split(";")[0];
      const text = await response.text();
      let data = null;
      try {
        data = JSON.parse(text);
      } catch {}
      return { status: response.status, headers: response.headers, data, text };
    },
  };
}

const frame = (
  await sharp({ create: { width: 640, height: 480, channels: 3, background: "#4a7" } })
    .jpeg()
    .withExif({ IFD0: { Artist: "owner-name" } })
    .toBuffer()
).toString("base64");

const alice = client("10.0.0.1");
const bob = client("10.0.0.2");

// 1. Session cookie and headers.
const home = await alice.fetch("/");
const setCookie = home.headers.get("set-cookie") ?? "";
check("page sets a private workspace cookie", /workspace_session=[A-Za-z0-9_-]{43}/.test(setCookie));
check("cookie is HttpOnly and SameSite=Lax", /HttpOnly/i.test(setCookie) && /SameSite=Lax/i.test(setCookie));
check("no X-Powered-By header", !home.headers.get("x-powered-by"));
for (const header of [
  "x-content-type-options",
  "x-frame-options",
  "content-security-policy",
  "permissions-policy",
  "referrer-policy",
]) {
  check(`security header ${header}`, Boolean(home.headers.get(header)), home.headers.get(header) ?? "missing");
}
await bob.fetch("/");

// 2. Workspace isolation.
const added = await alice.fetch("/api/tools/addItem", {
  json: {
    purpose: "sell",
    args: { title: "Sony WH-1000XM4 headphones", category: "electronics", confidence: 0.9, box: [100, 100, 900, 900] },
    frame,
  },
});
const aliceItem = added.data?.result?.item;
check("alice can add an item", added.status === 200 && Boolean(aliceItem?.itemId), JSON.stringify(added.data).slice(0, 120));
const aliceList = await alice.fetch("/api/items?purpose=sell");
const stored = aliceList.data?.items?.[0];
const photo = stored?.photos?.[0] ?? "";
check("photo URL carries no workspace id", /^\/api\/photos\/[0-9a-f-]{36}\.jpg$/.test(photo), photo);
check("stored item has no raw session token", !JSON.stringify(aliceList.data).includes(alice.cookie.split("=")[1]));

const bobList = await bob.fetch("/api/items?purpose=sell");
check("bob can't see alice's items", bobList.status === 200 && bobList.data.items.length === 0);
const anonymous = await fetch(`${BASE}/api/items`, { headers: { "x-workspace-id": "demo" } });
check("x-workspace-id header no longer selects a workspace", (await anonymous.json()).items?.length === 0);

const bobPatch = await bob.fetch(`/api/items/${aliceItem.itemId}`, { method: "PATCH", json: { title: "pwned" } });
check("bob can't edit alice's item", bobPatch.status === 404, String(bobPatch.status));
const bobDelete = await bob.fetch(`/api/items/${aliceItem.itemId}`, { method: "DELETE" });
check("bob can't delete alice's item", bobDelete.status === 404, String(bobDelete.status));
const bobTool = await bob.fetch("/api/tools/removeItem", { json: { purpose: "sell", args: { itemId: aliceItem.itemId } } });
check("bob can't remove alice's item through the model tools", Boolean(bobTool.data?.result?.error));
const bobPublish = await bob.fetch(`/api/items/${aliceItem.itemId}/publish`, { json: { connector: "storefront", price: 1 } });
check("bob can't publish alice's item", bobPublish.status === 404, String(bobPublish.status));

// 3. Photo privacy.
const bobPhoto = await bob.fetch(photo);
check("bob can't see alice's unlisted photo", bobPhoto.status === 404, String(bobPhoto.status));
const strangerPhoto = await fetch(`${BASE}${photo}`);
check("a stranger can't see an unlisted photo", strangerPhoto.status === 404);
const ownPhoto = await alice.fetch(photo);
check("alice sees her own photo, privately cached", ownPhoto.status === 200 && /no-store/.test(ownPhoto.headers.get("cache-control") ?? ""));
const photoBytes = Buffer.from(await (await fetch(`${BASE}${photo}`, { headers: { cookie: alice.cookie } })).arrayBuffer());
check("saved photo has no EXIF", (await sharp(photoBytes).metadata()).exif === undefined);
for (const path of [
  "/api/photos/..%2Fitems.json",
  "/api/photos/..%2F..%2Fitems.json",
  "/api/photos/%2e%2e%2fitems.json",
  `/api/photos/${aliceItem.itemId}/x.jpg`,
  "/api/photos/items.json",
]) {
  const response = await alice.fetch(path);
  check(`path traversal blocked: ${path}`, response.status === 404 && !response.text.includes("workspaceId"), String(response.status));
}

// 4. Business rules.
const forceListed = await alice.fetch(`/api/items/${aliceItem.itemId}`, { method: "PATCH", json: { status: "listed" } });
check("status can't be forced to listed", forceListed.status === 400);
const longTitle = await alice.fetch(`/api/items/${aliceItem.itemId}`, { method: "PATCH", json: { title: "x".repeat(500) } });
check("over-long title rejected", longTitle.status === 400);
const badAttrs = await alice.fetch(`/api/items/${aliceItem.itemId}`, {
  method: "PATCH",
  json: { attributes: { condition: "mint", evil: "<script>alert(1)</script>" } },
});
check("attributes validated against the purpose schema", badAttrs.status === 400);
const negative = await alice.fetch(`/api/items/${aliceItem.itemId}/publish`, { json: { connector: "storefront", price: -5 } });
check("negative price rejected", negative.status === 400);
const listed = await alice.fetch(`/api/items/${aliceItem.itemId}/publish`, { json: { connector: "storefront", price: 25 } });
check("alice lists her item", listed.status === 200 && listed.data?.status === "listed", JSON.stringify(listed.data).slice(0, 100));
const publicPhoto = await fetch(`${BASE}${photo}`);
check("listed photo is public", publicPhoto.status === 200);

const crossOrder = await bob.fetch("/api/marketplace/orders", {
  json: { productId: `m-${aliceItem.itemId}` },
  headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
});
check("cross-site order blocked", crossOrder.status === 403);
const order = await bob.fetch("/api/marketplace/orders", { json: { productId: `m-${aliceItem.itemId}` } });
check("bob buys the item", order.status === 200);
const again = await bob.fetch("/api/marketplace/orders", { json: { productId: `m-${aliceItem.itemId}` } });
check("it can't be bought twice", again.status === 409);
const relist = await alice.fetch(`/api/items/${aliceItem.itemId}/publish`, { json: { connector: "storefront", price: 30 } });
check("a sold item can't be relisted", relist.status === 409);
const unsell = await alice.fetch(`/api/items/${aliceItem.itemId}`, { method: "PATCH", json: { status: "draft" } });
check("a sold item's status can't be reset", unsell.status === 400);

// 5. Cross-site requests and quota abuse.
for (const [label, headers] of [
  ["Origin", { origin: "https://evil.example" }],
  ["Sec-Fetch-Site", { "sec-fetch-site": "cross-site" }],
]) {
  const tool = await alice.fetch("/api/tools/listItems", { json: { purpose: "sell", args: {} }, sameOrigin: false, headers });
  check(`cross-site tool call blocked (${label})`, tool.status === 403);
  const token = await alice.fetch("/api/live-token", { sameOrigin: false, headers });
  check(`cross-site live-token blocked (${label})`, token.status === 403);
  const scan = await alice.fetch("/api/scan", { json: { purpose: "sell", image: frame }, sameOrigin: false, headers });
  check(`cross-site scan blocked (${label})`, scan.status === 403);
}
const token = await alice.fetch("/api/live-token");
check("live-token fails safely without a key", token.status === 503 && !/GEMINI_API_KEY/.test(token.text), token.text);
const scan = await alice.fetch("/api/scan", { json: { purpose: "sell", image: frame } });
check("scan errors don't leak internals", scan.status === 502 && scan.data?.error === "Scan failed. Try again.", scan.text);

const flood = client("10.9.9.9");
await flood.fetch("/");
const statuses = [];
for (let i = 0; i < 12; i += 1) statuses.push((await flood.fetch("/api/live-token")).status);
check("live-token is rate limited per client", statuses.includes(429), statuses.join(","));

// 6. Malformed and oversized input.
const big = await alice.fetch("/api/tools/listItems", { body: `{"purpose":"sell","pad":"${"x".repeat(5 * 1024 * 1024)}"}` });
check("5 MB body rejected", big.status === 413, String(big.status));
const midsize = await alice.fetch("/api/items/" + aliceItem.itemId, { method: "PATCH", body: `{"title":"${"x".repeat(64 * 1024)}"}` });
check("oversized small-route body rejected", midsize.status === 413, String(midsize.status));
const badJson = await alice.fetch("/api/tools/listItems", { body: "{not json", headers: { "content-type": "application/json" } });
check("invalid JSON rejected", badJson.status === 400);
for (const name of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
  const response = await alice.fetch(`/api/tools/${name}`, { json: { purpose: "sell", args: {} } });
  check(`prototype tool name blocked: ${name}`, response.status === 403 || response.status === 404, String(response.status));
}
const hugeBox = await alice.fetch("/api/tools/addItem", {
  json: { purpose: "sell", args: { title: "Lamp", category: "home", confidence: 0.5, box: Array(5000).fill(1) } },
});
check("huge box array rejected", /at most 4 entries/.test(hugeBox.data?.result?.error ?? ""), hugeBox.data?.result?.error);
const proto = await alice.fetch("/api/tools/addItem", {
  body: '{"purpose":"sell","args":{"title":"Lamp","category":"home","confidence":0.5,"attributes":{"__proto__":{"admin":true}}}}',
});
check("__proto__ attribute rejected", Boolean(proto.data?.result?.error), proto.data?.result?.error);

const bomb = (
  await sharp({ create: { width: 9000, height: 9000, channels: 3, background: "#fff" }, limitInputPixels: false })
    .jpeg({ quality: 1 })
    .toBuffer()
).toString("base64");
const bombCall = await alice.fetch("/api/tools/addItem", {
  json: { purpose: "sell", args: { title: "Big poster", category: "art", confidence: 0.5 }, frame: bomb },
});
const health = await alice.fetch("/api/items?purpose=sell");
check(
  "decompression-bomb frame doesn't crash the server or attach",
  bombCall.status === 200 && health.status === 200 && bombCall.data?.result?.item && !health.data.items.find((i) => i.title === "Big poster")?.photos?.length,
);
const svg = await alice.fetch("/api/tools/addItem", {
  json: {
    purpose: "sell",
    args: { title: "Vinyl record", category: "music", confidence: 0.5 },
    frame: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString("base64"),
  },
});
check("non-JPEG frame ignored", svg.status === 200);

const oldRoute = await alice.fetch(`/api/photos/demo/${photo.split("/").pop()}`);
check("old workspace photo route is gone", oldRoute.status === 404);

const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed (host ${HOST})`);
process.exit(failed.length ? 1 : 0);
