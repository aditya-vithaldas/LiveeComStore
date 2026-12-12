import type { Item, ItemPatch } from "@/server/items/types";

export type ListingDraft = {
  title: string;
  description: string;
  price: { amount: number; currency: string } | null;
};

export type PublishInput = {
  /** Asking price in the marketplace's currency, set by the seller. */
  price?: number;
};

export type PublishResult = {
  listingId: string;
  url?: string;
  draft: ListingDraft;
  /** Status the item moves to once published. */
  status: "ready" | "listed";
  /** Extra fields to store on the item, e.g. the asking price. */
  itemPatch?: ItemPatch;
};

export class PublishError extends Error {}

/**
 * One adapter per marketplace. Publishing is always a user action from the
 * UI, never a model tool, because it creates something public.
 */
export interface MarketplaceConnector {
  id: string;
  name: string;
  publish(item: Item, input: PublishInput): Promise<PublishResult>;
  unpublish?(item: Item): Promise<void>;
}
