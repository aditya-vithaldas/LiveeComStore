import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { findDuplicate, mergeSighting, titleSimilarity, tokenize } from "./dedupe";
import type { Item } from "./types";

function item(overrides: Partial<Item>): Item {
  return {
    id: "1",
    workspaceId: "w",
    purposeId: "sell",
    title: "Sony headphones",
    category: "electronics",
    status: "draft",
    attributes: {},
    photos: [],
    confidence: 0.7,
    sightings: 1,
    enrichment: {},
    listings: {},
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("tokenize", () => {
  it("drops stopwords, punctuation and simple plurals", () => {
    assert.deepEqual([...tokenize("A pair of Sony Headphones!")], ["sony", "headphone"]);
  });
});

describe("titleSimilarity", () => {
  it("treats a more specific title as the same thing", () => {
    assert.ok(titleSimilarity("Sony headphones", "Sony WH-1000XM4 headphones") >= 0.6);
  });

  it("keeps unrelated objects apart", () => {
    assert.ok(titleSimilarity("Sony headphones", "Canon camera") < 0.2);
  });
});

describe("findDuplicate", () => {
  const existing = [item({ id: "a" }), item({ id: "b", title: "Cast iron skillet", category: "kitchen" })];

  it("matches a renamed sighting of the same object", () => {
    const match = findDuplicate(existing, {
      title: "Sony WH-1000XM4 headphones",
      category: "Electronics",
      confidence: 0.9,
    });
    assert.equal(match?.id, "a");
  });

  it("never merges across a brand conflict", () => {
    const branded = [item({ id: "a", attributes: { brand: "Sony" } })];
    const match = findDuplicate(branded, {
      title: "Sony headphones",
      category: "electronics",
      confidence: 0.9,
      attributes: { brand: "Bose" },
    });
    assert.equal(match, null);
  });

  it("ignores removed items", () => {
    const match = findDuplicate([item({ status: "removed" })], {
      title: "Sony headphones",
      category: "electronics",
      confidence: 0.9,
    });
    assert.equal(match, null);
  });

  it("uses embeddings when both sides have them", () => {
    const withEmbedding = [item({ id: "e", title: "Thing", embedding: [1, 0, 0] })];
    const match = findDuplicate(withEmbedding, {
      title: "Completely different words",
      category: "electronics",
      confidence: 0.5,
      embedding: [0.99, 0.05, 0],
    });
    assert.equal(match?.id, "e");
  });
});

describe("mergeSighting", () => {
  it("keeps known facts, adopts a more specific title and counts the sighting", () => {
    const merged = mergeSighting(item({ attributes: { condition: "good" } }), {
      title: "Sony WH-1000XM4 headphones",
      category: "electronics",
      confidence: 0.9,
      attributes: { condition: "unknown", brand: "Sony" },
    });
    assert.equal(merged.title, "Sony WH-1000XM4 headphones");
    assert.deepEqual(merged.attributes, { condition: "good", brand: "Sony" });
    assert.equal(merged.sightings, 2);
    assert.equal(merged.confidence, 0.9);
  });
});
