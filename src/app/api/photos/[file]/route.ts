import type { NextRequest } from "next/server";

import { getItemRepository } from "@/server/items";
import { getPhotoStore, isPhotoFileName, photoUrl } from "@/server/photos/store";
import { resolveWorkspaceId } from "@/server/workspace";

type Context = { params: Promise<{ file: string }> };

/** Items whose photos anyone may see: they are (or were) on sale. */
const PUBLIC_STATUSES = new Set(["listed", "sold"]);

function notFound() {
  return new Response("Not found", { status: 404 });
}

/**
 * Serves item photos from the development photo store. A photo is visible to
 * the workspace that took it, and to everyone once its item is listed.
 * Photos of unlisted items (home inventory, drafts) stay private even if the
 * URL leaks.
 */
export async function GET(request: NextRequest, { params }: Context) {
  const { file } = await params;
  if (!isPhotoFileName(file)) return notFound();

  const item = await getItemRepository().findByPhoto(photoUrl(file));
  if (!item || item.status === "removed") return notFound();

  const isOwner = resolveWorkspaceId(request) === item.workspaceId;
  const isPublic = PUBLIC_STATUSES.has(item.status);
  if (!isOwner && !isPublic) return notFound();

  const photo = await getPhotoStore().read(item.workspaceId, file);
  if (!photo) return notFound();

  return new Response(new Uint8Array(photo), {
    headers: {
      "content-type": "image/jpeg",
      "x-content-type-options": "nosniff",
      "cache-control": isPublic ? "public, max-age=3600" : "private, no-store",
    },
  });
}
