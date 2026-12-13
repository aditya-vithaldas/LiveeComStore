import { NextResponse, type NextRequest } from "next/server";

import { getItemRepository } from "@/server/items";
import {
  BODY_LIMITS,
  RATE_LIMITS,
  checkRateLimit,
  checkSameOrigin,
  readJsonObject,
} from "@/server/security";

const PRODUCT_ID_PATTERN = /^m-[0-9a-f-]{36}$/;

/**
 * POST { productId } → buy a pre-loved item from the store. Marks it sold
 * so it leaves the catalogue. Payment is out of scope for the demo, so only
 * this site's checkout may call it, and calls are rate limited.
 */
export async function POST(request: NextRequest) {
  const blocked = checkSameOrigin(request) ?? checkRateLimit(request, RATE_LIMITS.orders);
  if (blocked) return blocked;

  const parsed = await readJsonObject(request, BODY_LIMITS.small);
  if (!parsed.ok) return parsed.response;
  const productId = typeof parsed.value.productId === "string" ? parsed.value.productId : "";

  if (!PRODUCT_ID_PATTERN.test(productId)) {
    return NextResponse.json({ error: "Not a marketplace product." }, { status: 400 });
  }

  const repository = getItemRepository();
  const listed = (await repository.listListed()).find(
    (entry) => entry.listings.storefront === productId,
  );
  // Re-read just before writing so two buyers can't both get the same item.
  const item = listed ? await repository.get(listed.workspaceId, listed.id) : null;
  if (!item || item.status !== "listed") {
    return NextResponse.json({ error: "This item is no longer available." }, { status: 409 });
  }

  await repository.update(item.workspaceId, item.id, { status: "sold" });
  console.log(JSON.stringify({ kind: "order", productId, itemId: item.id }));
  return NextResponse.json({ ok: true, status: "sold" });
}
