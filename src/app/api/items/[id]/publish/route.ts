import { NextResponse, type NextRequest } from "next/server";

import { getPurpose } from "@/purposes";
import { getConnector, PublishError } from "@/server/connectors";
import { getItemRepository } from "@/server/items";
import { resolveWorkspaceId } from "@/server/workspace";

type Context = { params: Promise<{ id: string }> };

async function loadItem(request: NextRequest, id: string) {
  const workspaceId = resolveWorkspaceId(request);
  const item = await getItemRepository().get(workspaceId, id);
  return item && item.status !== "removed" ? item : null;
}

/**
 * POST { connector, price? } → publish an item through a connector its
 * purpose allows. A user action only; models can't call this.
 */
export async function POST(request: NextRequest, { params }: Context) {
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as {
    connector?: string;
    price?: unknown;
  } | null;
  const item = await loadItem(request, id);

  if (!item) return NextResponse.json({ error: "Item not found." }, { status: 404 });
  if (item.status === "sold") {
    return NextResponse.json({ error: "This item has already sold." }, { status: 409 });
  }

  const purpose = getPurpose(item.purposeId);
  const connectorId = body?.connector ?? "manual";
  const connector = getConnector(connectorId);
  if (!connector || !purpose?.publishTargets.includes(connectorId)) {
    return NextResponse.json(
      { error: `Connector "${connectorId}" isn't available for this item.` },
      { status: 400 },
    );
  }

  const price = typeof body?.price === "number" ? body.price : undefined;

  try {
    const result = await connector.publish(item, { price });
    await getItemRepository().update(item.workspaceId, id, {
      ...result.itemPatch,
      status: result.status,
      listings: { ...item.listings, [connectorId]: result.listingId },
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof PublishError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    throw error;
  }
}

/** DELETE ?connector=storefront → take an item off a marketplace. */
export async function DELETE(request: NextRequest, { params }: Context) {
  const { id } = await params;
  const connectorId = request.nextUrl.searchParams.get("connector") ?? "storefront";
  const item = await loadItem(request, id);
  const connector = getConnector(connectorId);

  if (!item || !connector || !item.listings[connectorId]) {
    return NextResponse.json({ error: "Listing not found." }, { status: 404 });
  }
  if (item.status === "sold") {
    return NextResponse.json({ error: "This item has already sold." }, { status: 409 });
  }

  await connector.unpublish?.(item);
  const listings = { ...item.listings };
  delete listings[connectorId];
  await getItemRepository().update(item.workspaceId, id, {
    listings,
    status: Object.keys(listings).length ? item.status : "ready",
  });
  return NextResponse.json({ ok: true });
}
