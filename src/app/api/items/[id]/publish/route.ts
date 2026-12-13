import { NextResponse, type NextRequest } from "next/server";

import { getPurpose } from "@/purposes";
import { getConnector, PublishError } from "@/server/connectors";
import { getItemRepository } from "@/server/items";
import {
  BODY_LIMITS,
  RATE_LIMITS,
  checkRateLimit,
  checkSameOrigin,
  readJsonObject,
} from "@/server/security";
import { requireWorkspace } from "@/server/workspace";

type Context = { params: Promise<{ id: string }> };

async function loadItem(workspaceId: string, id: string) {
  const item = await getItemRepository().get(workspaceId, id);
  return item && item.status !== "removed" ? item : null;
}

/**
 * POST { connector, price? } → publish one of the caller's items through a
 * connector its purpose allows. A user action only; models can't call this.
 */
export async function POST(request: NextRequest, { params }: Context) {
  const blocked = checkSameOrigin(request) ?? checkRateLimit(request, RATE_LIMITS.write);
  if (blocked) return blocked;
  const workspace = requireWorkspace(request);
  if (!workspace.ok) return workspace.response;

  const { id } = await params;
  const parsed = await readJsonObject(request, BODY_LIMITS.small);
  if (!parsed.ok) return parsed.response;
  const body = parsed.value;

  const item = await loadItem(workspace.value, id);
  if (!item) return NextResponse.json({ error: "Item not found." }, { status: 404 });
  if (item.status === "sold") {
    return NextResponse.json({ error: "This item has already sold." }, { status: 409 });
  }

  const purpose = getPurpose(item.purposeId);
  const connectorId = typeof body.connector === "string" ? body.connector : "manual";
  const connector = getConnector(connectorId);
  if (!connector || !purpose?.publishTargets.includes(connectorId)) {
    return NextResponse.json(
      { error: "That connector isn't available for this item." },
      { status: 400 },
    );
  }

  const price = typeof body.price === "number" ? body.price : undefined;
  if (price !== undefined && (!Number.isFinite(price) || price <= 0)) {
    return NextResponse.json({ error: "Price must be a positive number." }, { status: 400 });
  }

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

/** DELETE ?connector=storefront → take one of the caller's items off a marketplace. */
export async function DELETE(request: NextRequest, { params }: Context) {
  const blocked = checkSameOrigin(request) ?? checkRateLimit(request, RATE_LIMITS.write);
  if (blocked) return blocked;
  const workspace = requireWorkspace(request);
  if (!workspace.ok) return workspace.response;

  const { id } = await params;
  const connectorId = request.nextUrl.searchParams.get("connector") ?? "storefront";
  const item = await loadItem(workspace.value, id);
  const connector = getConnector(connectorId);

  if (!item || !connector || !Object.hasOwn(item.listings, connectorId)) {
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
