import type { Item, PriceEstimate } from "@/server/items/types";

/**
 * Price estimates come from marketplace data, never from the model.
 * Providers return null when they can't produce a trustworthy range.
 */
export interface PricingProvider {
  id: string;
  estimate(item: Item): Promise<PriceEstimate | null>;
}

const MIN_SAMPLES = 5;

function quantile(sorted: number[], q: number) {
  const position = (sorted.length - 1) * q;
  const base = Math.floor(position);
  const rest = position - base;
  return sorted[base + 1] !== undefined
    ? sorted[base] + rest * (sorted[base + 1] - sorted[base])
    : sorted[base];
}

/** Interquartile range of observed prices; null if there are too few. */
export function summarisePrices(
  prices: number[],
  currency: string,
  source: string,
): PriceEstimate | null {
  const sorted = prices.filter((price) => Number.isFinite(price) && price > 0).sort((a, b) => a - b);
  if (sorted.length < MIN_SAMPLES) return null;
  return {
    low: Math.round(quantile(sorted, 0.25)),
    median: Math.round(quantile(sorted, 0.5)),
    high: Math.round(quantile(sorted, 0.75)),
    currency,
    source,
    sampleSize: sorted.length,
    fetchedAt: new Date().toISOString(),
  };
}

export function buildSearchQuery(item: Item) {
  const brand = typeof item.attributes.brand === "string" ? item.attributes.brand : "";
  const model = typeof item.attributes.model === "string" ? item.attributes.model : "";
  const title = item.title.toLowerCase().includes(brand.toLowerCase()) ? item.title : `${brand} ${item.title}`;
  return [title, model && !title.includes(model) ? model : ""].join(" ").replace(/\s+/g, " ").trim();
}

/**
 * eBay Browse API: current fixed-price listings for the item. These are
 * asking prices, not sold prices (sold data needs eBay's restricted
 * Marketplace Insights API), so the source is labelled accordingly.
 * Needs EBAY_OAUTH_TOKEN (application token); EBAY_MARKETPLACE_ID defaults
 * to EBAY_DE.
 */
export class EbayActiveListingsProvider implements PricingProvider {
  id = "ebay-active-listings";

  constructor(
    private readonly token: string,
    private readonly marketplaceId = "EBAY_DE",
  ) {}

  async estimate(item: Item) {
    const query = buildSearchQuery(item);
    if (!query) return null;

    const condition = item.attributes.condition;
    const filters = ["buyingOptions:{FIXED_PRICE}"];
    if (typeof condition === "string" && condition !== "unknown") {
      filters.push(condition === "new" ? "conditions:{NEW}" : "conditions:{USED}");
    }

    const url = new URL("https://api.ebay.com/buy/browse/v1/item_summary/search");
    url.searchParams.set("q", query);
    url.searchParams.set("limit", "50");
    url.searchParams.set("filter", filters.join(","));

    const response = await fetch(url, {
      headers: {
        authorization: `Bearer ${this.token}`,
        "x-ebay-c-marketplace-id": this.marketplaceId,
      },
    });
    if (!response.ok) {
      throw new Error(`eBay Browse API ${response.status}`);
    }

    const payload = (await response.json()) as {
      itemSummaries?: { price?: { value?: string; currency?: string } }[];
    };
    const summaries = payload.itemSummaries ?? [];
    const currency = summaries.find((entry) => entry.price?.currency)?.price?.currency;
    if (!currency) return null;

    const prices = summaries
      .filter((entry) => entry.price?.currency === currency)
      .map((entry) => Number(entry.price?.value));
    return summarisePrices(prices, currency, this.id);
  }
}

export function getPricingProvider(): PricingProvider | null {
  const token = process.env.EBAY_OAUTH_TOKEN;
  return token ? new EbayActiveListingsProvider(token, process.env.EBAY_MARKETPLACE_ID) : null;
}
