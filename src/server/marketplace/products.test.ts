import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { STOREFRONT_CONNECTOR } from "../connectors/storefront";
import type { Item } from "../items/types";

import { itemToStoreProduct } from "./products";

function item(overrides: Partial<Item> = {}): Item {
  return {
    id: "abc",
    workspaceId: "w",
    purposeId: "sell",
    title: "Sony WH-1000XM4 headphones",
    category: "electronics",
    status: "listed",
    attributes: { brand: "Sony", condition: "good" },
    photos: ["/api/photos/00000000-0000-0000-0000-000000000001.jpg"],
    confidence: 0.9,
    sightings: 2,
    enrichment: {},
    listingPrice: { amount: 120, currency: "USD" },
    listings: { storefront: "m-abc" },
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("itemToStoreProduct", () => {
  it("maps a listed item to a one-of-one pre-loved product", () => {
    const product = itemToStoreProduct(item());
    assert.equal(product?.id, "m-abc");
    assert.equal(product?.division, "preloved");
    assert.equal(product?.brand, "Sony");
    assert.equal(product?.price, 120);
    assert.equal(product?.inventory, 1);
    assert.equal(product?.image, "/api/photos/00000000-0000-0000-0000-000000000001.jpg");
    assert.ok(product?.tags.includes("preloved"));
    assert.deepEqual(product?.attributes[0], { label: "Condition", value: "Good" });
  });

  it("skips items that aren't listed in the store or have no store price", () => {
    assert.equal(itemToStoreProduct(item({ status: "sold" })), null);
    assert.equal(itemToStoreProduct(item({ listings: {} })), null);
    assert.equal(itemToStoreProduct(item({ listingPrice: undefined })), null);
    assert.equal(itemToStoreProduct(item({ listingPrice: { amount: 5, currency: "EUR" } })), null);
  });

  it("falls back to a placeholder image and generic seller", () => {
    const product = itemToStoreProduct(item({ photos: [], attributes: {} }));
    assert.equal(product?.brand, "Private seller");
    assert.ok(product?.image.startsWith("data:image/svg+xml"));
  });
});

describe("storefront connector", () => {
  it("requires a positive asking price", async () => {
    await assert.rejects(STOREFRONT_CONNECTOR.publish(item({ listingPrice: undefined }), {}));
    await assert.rejects(STOREFRONT_CONNECTOR.publish(item(), { price: -1 }));
  });

  it("lists at the seller's price in the store currency", async () => {
    const result = await STOREFRONT_CONNECTOR.publish(item(), { price: 99.999 });
    assert.equal(result.status, "listed");
    assert.equal(result.url, "/product/m-abc");
    assert.deepEqual(result.itemPatch?.listingPrice, { amount: 100, currency: "USD" });
  });
});
