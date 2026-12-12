import { NextResponse, type NextRequest } from "next/server";

import { getItemRepository } from "@/server/items";

/**
 * POST { productId } → buy a pre-loved item from the store. Marks it sold
 * so it leaves the catalogue. Payment is out of scope for the demo.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { productId?: unknown } | null;
  const productId = typeof body?.productId === "string" ? body.productId : "";

  if (!productId.startsWith("m-")) {
    return NextResponse.json({ error: "Not a marketplace product." }, { status: 400 });
  }

  const repository = getItemRepository();
  const item = (await repository.listListed()).find(
    (entry) => entry.listings.storefront === productId,
  );
  if (!item) {
    return NextResponse.json({ error: "This item is no longer available." }, { status: 409 });
  }

  await repository.update(item.workspaceId, item.id, { status: "sold" });
  console.log(JSON.stringify({ kind: "order", productId, itemId: item.id }));
  return NextResponse.json({ ok: true, status: "sold" });
}
