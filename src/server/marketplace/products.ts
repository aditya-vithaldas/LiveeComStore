import type { Item } from "@/server/items/types";
import type { StoreProduct } from "@/types/catalog";

import { STORE_CURRENCY, storefrontProductId } from "../connectors/storefront";

const CONDITION_LABEL: Record<string, string> = {
  new: "New",
  "like-new": "Like new",
  good: "Good",
  fair: "Fair",
  poor: "Well used",
};

const PLACEHOLDER_IMAGE =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect width="400" height="400" fill="#efe9e1"/><text x="200" y="210" font-family="sans-serif" font-size="22" fill="#8a8178" text-anchor="middle">Photo coming soon</text></svg>',
  );

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "other";
}

function titleCase(value: string) {
  return value.replace(/\b\w/g, (letter) => letter.toUpperCase());
}

/**
 * A listed item, shaped like a catalogue product so search, voice tools,
 * product pages and the bag all work on it unchanged. Returns null for
 * items that can't be sold in the store (not listed, no store price).
 */
export function itemToStoreProduct(item: Item): StoreProduct | null {
  if (item.status !== "listed" || !item.listings.storefront) return null;
  if (!item.listingPrice || item.listingPrice.currency !== STORE_CURRENCY) return null;

  const brand =
    typeof item.attributes.brand === "string" && item.attributes.brand.trim()
      ? item.attributes.brand.trim()
      : "Private seller";
  const conditionKey = typeof item.attributes.condition === "string" ? item.attributes.condition : "";
  const condition = CONDITION_LABEL[conditionKey];
  const model = typeof item.attributes.model === "string" ? item.attributes.model : null;
  const reason = typeof item.attributes.reason === "string" ? item.attributes.reason : null;

  const attributes = [
    { label: "Condition", value: condition ?? "Not stated" },
    ...(model ? [{ label: "Model", value: model }] : []),
    { label: "Sold by", value: "Local seller" },
  ];

  return {
    id: storefrontProductId(item.id),
    sourceId: item.id,
    name: item.title,
    brand,
    division: "preloved",
    category: titleCase(item.category),
    categorySlug: `preloved-${slugify(item.category)}`,
    price: item.listingPrice.amount,
    inventory: 1,
    rating: 0,
    description: [
      `Pre-loved ${item.title}${condition ? `, ${condition.toLowerCase()} condition` : ""}, listed by a local seller.`,
      reason,
      "One of one: sold as seen.",
    ]
      .filter(Boolean)
      .join(" "),
    image: item.photos[0] ?? PLACEHOLDER_IMAGE,
    images: item.photos.length ? item.photos : [PLACEHOLDER_IMAGE],
    sizes: [],
    tags: ["preloved", "used", "second-hand", ...(condition ? [condition.toLowerCase()] : [])],
    attributes,
    availability: "1 available",
    shipping: "Ships from the seller in 2–4 days, or pick up locally.",
    warranty: "Private sale; no warranty.",
    featured: false,
  };
}

export function itemsToStoreProducts(items: Item[]): StoreProduct[] {
  return items.map(itemToStoreProduct).filter((product): product is StoreProduct => product !== null);
}
