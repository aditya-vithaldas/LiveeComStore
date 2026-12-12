import { NextResponse, type NextRequest } from "next/server";

import {
  getItemRepository,
  removeItem,
  toPublicItem,
  updateItem,
  type ItemStatus,
} from "@/server/items";
import { resolveWorkspaceId } from "@/server/workspace";

type Context = { params: Promise<{ id: string }> };

const EDITABLE_STATUSES: ItemStatus[] = ["draft", "ready", "listed", "sold"];

export async function PATCH(request: NextRequest, { params }: Context) {
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }

  const status = body.status as ItemStatus | undefined;
  if (status && !EDITABLE_STATUSES.includes(status)) {
    return NextResponse.json({ error: `Invalid status "${status}".` }, { status: 400 });
  }

  const item = await updateItem(getItemRepository(), resolveWorkspaceId(request), id, {
    title: typeof body.title === "string" ? body.title : undefined,
    category: typeof body.category === "string" ? body.category : undefined,
    attributes:
      body.attributes && typeof body.attributes === "object"
        ? (body.attributes as Record<string, unknown>)
        : undefined,
    status,
  });

  return item
    ? NextResponse.json({ item: toPublicItem(item) })
    : NextResponse.json({ error: "Item not found." }, { status: 404 });
}

export async function DELETE(request: NextRequest, { params }: Context) {
  const { id } = await params;
  const item = await removeItem(getItemRepository(), resolveWorkspaceId(request), id);
  return item
    ? NextResponse.json({ ok: true })
    : NextResponse.json({ error: "Item not found." }, { status: 404 });
}
