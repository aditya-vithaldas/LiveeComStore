import type { NextRequest } from "next/server";

import { getPhotoStore } from "@/server/photos/store";

type Context = { params: Promise<{ workspace: string; file: string }> };

/**
 * Serves item photos from the development photo store. Listing photos are
 * public once an item is listed; file names are random UUIDs.
 */
export async function GET(_request: NextRequest, { params }: Context) {
  const { workspace, file } = await params;
  const photo = await getPhotoStore().read(workspace, file);
  if (!photo) return new Response("Not found", { status: 404 });

  return new Response(new Uint8Array(photo), {
    headers: {
      "content-type": "image/jpeg",
      "cache-control": "public, max-age=31536000, immutable",
    },
  });
}
