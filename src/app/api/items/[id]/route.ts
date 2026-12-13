import { NextResponse, type NextRequest } from "next/server";

import { validate } from "@/engine/tools/validate";
import { getPurpose } from "@/purposes";
import {
  ITEM_LIMITS,
  getItemRepository,
  removeItem,
  toPublicItem,
  updateItem,
  type ItemStatus,
} from "@/server/items";
import {
  BODY_LIMITS,
  RATE_LIMITS,
  checkRateLimit,
  checkSameOrigin,
  readJsonObject,
} from "@/server/security";
import { requireWorkspace } from "@/server/workspace";

type Context = { params: Promise<{ id: string }> };

/**
 * Statuses a seller may set directly. "listed" and "sold" only change through
 * the publish and order flows, so a sold item can't be put back on sale.
 */
const EDITABLE_STATUSES: ItemStatus[] = ["draft", "ready"];

function badRequest(error: string) {
  return NextResponse.json({ error }, { status: 400 });
}

export async function PATCH(request: NextRequest, { params }: Context) {
  const blocked = checkSameOrigin(request) ?? checkRateLimit(request, RATE_LIMITS.write);
  if (blocked) return blocked;
  const workspace = requireWorkspace(request);
  if (!workspace.ok) return workspace.response;

  const { id } = await params;
  const parsed = await readJsonObject(request, BODY_LIMITS.small);
  if (!parsed.ok) return parsed.response;
  const body = parsed.value;

  const repository = getItemRepository();
  const current = await repository.get(workspace.value, id);
  if (!current || current.status === "removed") {
    return NextResponse.json({ error: "Item not found." }, { status: 404 });
  }

  const { status, title, category, attributes } = body;
  if (status !== undefined) {
    if (!EDITABLE_STATUSES.includes(status as ItemStatus)) {
      return badRequest(`Status can only be set to ${EDITABLE_STATUSES.join(" or ")}.`);
    }
    if (current.status === "listed" || current.status === "sold") {
      return badRequest("Take the item off sale before changing its status.");
    }
  }
  if (
    title !== undefined &&
    (typeof title !== "string" || !title.trim() || title.length > ITEM_LIMITS.title)
  ) {
    return badRequest(`Title must be 1–${ITEM_LIMITS.title} characters.`);
  }
  if (
    category !== undefined &&
    (typeof category !== "string" || !category.trim() || category.length > ITEM_LIMITS.category)
  ) {
    return badRequest(`Category must be 1–${ITEM_LIMITS.category} characters.`);
  }
  if (attributes !== undefined) {
    const schema = getPurpose(current.purposeId)?.itemAttributesSchema;
    const problems = schema
      ? validate(attributes, schema, "attributes")
      : ["attributes can't be edited for this item"];
    if (problems.length) return badRequest(`Invalid attributes: ${problems.join("; ")}`);
  }

  const item = await updateItem(repository, workspace.value, id, {
    title: typeof title === "string" ? title.trim() : undefined,
    category: typeof category === "string" ? category.trim().toLowerCase() : undefined,
    attributes: attributes as Record<string, unknown> | undefined,
    status: status as ItemStatus | undefined,
  });

  return item
    ? NextResponse.json({ item: toPublicItem(item) })
    : NextResponse.json({ error: "Item not found." }, { status: 404 });
}

export async function DELETE(request: NextRequest, { params }: Context) {
  const blocked = checkSameOrigin(request) ?? checkRateLimit(request, RATE_LIMITS.write);
  if (blocked) return blocked;
  const workspace = requireWorkspace(request);
  if (!workspace.ok) return workspace.response;

  const { id } = await params;
  const item = await removeItem(getItemRepository(), workspace.value, id);
  return item
    ? NextResponse.json({ ok: true })
    : NextResponse.json({ error: "Item not found." }, { status: 404 });
}
