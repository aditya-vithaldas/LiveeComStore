import { connection } from "next/server";

import { getItemRepository } from "@/server/items";
import type { StoreProduct } from "@/types/catalog";

import { itemsToStoreProducts } from "./products";

export { itemToStoreProduct } from "./products";

/**
 * Pre-loved items currently listed in the store. Reading live listings
 * makes pages that include them render per request.
 */
export async function getMarketplaceProducts(): Promise<StoreProduct[]> {
  await connection();
  try {
    return itemsToStoreProducts(await getItemRepository().listListed());
  } catch (error) {
    console.error(JSON.stringify({ kind: "marketplace", error: String(error) }));
    return [];
  }
}
