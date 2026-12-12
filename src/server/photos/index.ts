import { getItemRepository } from "@/server/items";
import type { Item } from "@/server/items/types";

import { cropFrame, isBox2d } from "./crop";
import { getPhotoStore } from "./store";

export { isBox2d } from "./crop";

/** Photos kept per item; later sightings stop adding once this is reached. */
export const MAX_PHOTOS_PER_ITEM = 3;

/** Largest camera frame accepted, in bytes. */
export const MAX_FRAME_BYTES = 2 * 1024 * 1024;

export function decodeFrame(base64: unknown): Buffer | null {
  if (typeof base64 !== "string" || !base64) return null;
  if ((base64.length * 3) / 4 > MAX_FRAME_BYTES) return null;
  const buffer = Buffer.from(base64, "base64");
  // JPEG files start with FF D8.
  return buffer.length > 2 && buffer[0] === 0xff && buffer[1] === 0xd8 ? buffer : null;
}

/**
 * Crop the object out of the frame it was seen in and attach it to the item,
 * unless the item already has enough photos. Never throws: a failed crop
 * must not fail the tool call that recorded the item.
 */
export async function attachPhotoFromFrame(
  item: Item,
  frame: Buffer | null,
  box: unknown,
): Promise<Item> {
  if (!frame || item.photos.length >= MAX_PHOTOS_PER_ITEM) return item;
  try {
    const crop = await cropFrame(frame, isBox2d(box) ? box : null);
    const url = await getPhotoStore().save(item.workspaceId, crop);
    return (
      (await getItemRepository().update(item.workspaceId, item.id, {
        photos: [...item.photos, url],
      })) ?? item
    );
  } catch (error) {
    console.error(JSON.stringify({ kind: "photo", itemId: item.id, error: String(error) }));
    return item;
  }
}
