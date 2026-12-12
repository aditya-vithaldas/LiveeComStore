import type { Item } from "@/server/items/types";

import type { ListingDraft, MarketplaceConnector } from "./types";

const CONDITION_TEXT: Record<string, string> = {
  new: "New, unused.",
  "like-new": "Like new, barely used.",
  good: "Good condition with light signs of use.",
  fair: "Fair condition, visible wear; fully working unless stated.",
  poor: "Well used; see photos.",
};

export function buildListingDraft(
  item: Item,
  price?: { amount: number; currency: string } | null,
): ListingDraft {
  const condition =
    typeof item.attributes.condition === "string" ? CONDITION_TEXT[item.attributes.condition] : undefined;
  const lines = [
    item.title,
    condition,
    typeof item.attributes.brand === "string" ? `Brand: ${item.attributes.brand}` : undefined,
    typeof item.attributes.model === "string" ? `Model: ${item.attributes.model}` : undefined,
    "Pickup in person or shipping at buyer's cost.",
  ].filter(Boolean);

  return {
    title: item.title.slice(0, 80),
    description: lines.join("\n"),
    price:
      price ?? (item.price ? { amount: item.price.median, currency: item.price.currency } : null),
  };
}

/**
 * Produces a ready-to-paste listing for marketplaces without a usable API.
 * Marketplace adapters with APIs (eBay Inventory API first) implement the
 * same interface and actually create the listing.
 */
export const MANUAL_CONNECTOR: MarketplaceConnector = {
  id: "manual",
  name: "Copy-paste listing",
  async publish(item, input) {
    const price =
      input.price && item.price ? { amount: input.price, currency: item.price.currency } : null;
    return {
      listingId: `manual:${item.id}`,
      draft: buildListingDraft(item, price),
      status: "ready",
    };
  },
};
