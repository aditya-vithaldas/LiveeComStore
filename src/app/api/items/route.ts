import { NextResponse, type NextRequest } from "next/server";

import { getItemRepository, listActiveItems, toPublicItem } from "@/server/items";
import { requireWorkspace } from "@/server/workspace";

/** GET ?purpose= → the caller's own items. */
export async function GET(request: NextRequest) {
  const workspace = requireWorkspace(request);
  if (!workspace.ok) return workspace.response;

  const purposeId = request.nextUrl.searchParams.get("purpose") ?? undefined;
  const items = await listActiveItems(getItemRepository(), {
    workspaceId: workspace.value,
    purposeId,
  });

  return NextResponse.json(
    { items: items.map(toPublicItem) },
    { headers: { "cache-control": "private, no-store" } },
  );
}
