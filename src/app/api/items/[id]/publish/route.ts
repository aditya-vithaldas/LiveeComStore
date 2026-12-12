import { NextResponse, type NextRequest } from "next/server";

import { getConnector } from "@/server/connectors";
import { getItemRepository } from "@/server/items";
import { resolveWorkspaceId } from "@/server/workspace";
import { getPurpose } from "@/purposes";

type Context = { params: Promise<{ id: string }> };

/**
 * POST { connector } → publish an item through a marketplace connector the
 * item's purpose allows. A user action only; models can't call this.
 */
export async function POST(request: NextRequest, { params }: Context) {
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { connector?: string } | null;
  const workspaceId = resolveWorkspaceId(request);
  const repository = getItemRepository();
  const item = await repository.get(workspaceId, id);

  if (!item || item.status === "removed") {
    return NextResponse.json({ error: "Item not found." }, { status: 404 });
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

  const result = await connector.publish(item);
  await repository.update(workspaceId, id, {
    status: connectorId === "manual" ? "ready" : "listed",
    listings: { ...item.listings, [connectorId]: result.listingId },
  });

  return NextResponse.json(result);
}
