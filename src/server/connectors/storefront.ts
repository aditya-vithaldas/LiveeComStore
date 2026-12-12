import { buildListingDraft } from "./manual";
import { PublishError, type MarketplaceConnector } from "./types";

/** The demo storefront prices everything in US dollars. */
export const STORE_CURRENCY = "USD";

export const MAX_LISTING_PRICE = 100_000;

export function storefrontProductId(itemId: string) {
  return `m-${itemId}`;
}

/**
 * Lists an item in our own voice storefront, next to the catalogue, so
 * buyers can find it by voice. This is what makes the platform two-sided:
 * sellers scan, buyers shop, one item store.
 */
export const STOREFRONT_CONNECTOR: MarketplaceConnector = {
  id: "storefront",
  name: "Maison Aural store",
  async publish(item, input) {
    const amount = input.price ?? item.listingPrice?.amount;
    if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
      throw new PublishError("Set an asking price before listing.");
    }
    if (amount > MAX_LISTING_PRICE) {
      throw new PublishError(`Asking price must be under ${MAX_LISTING_PRICE}.`);
    }

    const listingPrice = { amount: Math.round(amount * 100) / 100, currency: STORE_CURRENCY };
    const id = storefrontProductId(item.id);
    return {
      listingId: id,
      url: `/product/${id}`,
      draft: buildListingDraft(item, listingPrice),
      status: "listed",
      itemPatch: { listingPrice },
    };
  },
  async unpublish() {},
};
