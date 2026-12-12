/**
 * One item model for every purpose. Fixed columns cover what all purposes
 * need; purpose-specific fields live in `attributes`, validated against the
 * purpose's `itemAttributesSchema`.
 */

export type ItemStatus = "draft" | "ready" | "listed" | "sold" | "removed";

export type PriceEstimate = {
  low: number;
  high: number;
  median: number;
  currency: string;
  /** e.g. "ebay-active-listings". Never the model's own guess. */
  source: string;
  sampleSize: number;
  fetchedAt: string;
};

export type EnrichmentState = "pending" | "done" | "unavailable" | "failed";

export type Item = {
  id: string;
  workspaceId: string;
  purposeId: string;
  title: string;
  category: string;
  status: ItemStatus;
  attributes: Record<string, unknown>;
  /** Storage keys or URLs of photos/crops. */
  photos: string[];
  /** Image or text embedding used for dedupe; pgvector in production. */
  embedding?: number[];
  confidence: number;
  /** How many times the item has been seen (frames, sessions). */
  sightings: number;
  price?: PriceEstimate;
  /** Asking price set by the seller when listing in the storefront. */
  listingPrice?: { amount: number; currency: string };
  /** Progress of each background enricher, e.g. { pricing: "done" }. */
  enrichment: Record<string, EnrichmentState>;
  /** Marketplace listing ids by connector id. */
  listings: Record<string, string>;
  createdAt: string;
  updatedAt: string;
};

export type ItemScope = {
  workspaceId: string;
  purposeId?: string;
};

export type NewItemInput = {
  title: string;
  category: string;
  confidence: number;
  attributes?: Record<string, unknown>;
  photos?: string[];
  embedding?: number[];
};

export type ItemPatch = Partial<
  Pick<Item, "title" | "category" | "status" | "attributes" | "photos" | "price" | "listingPrice" | "listings" | "enrichment" | "confidence" | "embedding" | "sightings">
>;
