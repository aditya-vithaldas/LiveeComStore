import { NextResponse, type NextRequest } from "next/server";

import { getItemRepository, listActiveItems, toPublicItem } from "@/server/items";
import { resolveWorkspaceId } from "@/server/workspace";

export async function GET(request: NextRequest) {
  const workspaceId = resolveWorkspaceId(request);
  const purposeId = request.nextUrl.searchParams.get("purpose") ?? undefined;
  const items = await listActiveItems(getItemRepository(), { workspaceId, purposeId });

  return NextResponse.json({ items: items.map(toPublicItem) });
}
