import type { Item } from "@/server/items/types";

export type ListingDraft = {
  title: string;
  description: string;
  price: { amount: number; currency: string } | null;
};

export type PublishResult = {
  listingId: string;
  url?: string;
  draft: ListingDraft;
};

/**
 * One adapter per marketplace. Publishing is always a user action from the
 * UI, never a model tool, because it creates something public.
 */
export interface MarketplaceConnector {
  id: string;
  name: string;
  publish(item: Item): Promise<PublishResult>;
  markSold?(item: Item, listingId: string): Promise<void>;
}
