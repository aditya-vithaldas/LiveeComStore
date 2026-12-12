import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Item } from "../items/types";

import { buildSearchQuery, summarisePrices } from "./pricing";

describe("summarisePrices", () => {
  it("returns the interquartile range of positive prices", () => {
    const estimate = summarisePrices([10, 20, 30, 40, 50, 0, -5], "EUR", "test");
    assert.deepEqual(
      { low: estimate?.low, median: estimate?.median, high: estimate?.high, n: estimate?.sampleSize },
      { low: 20, median: 30, high: 40, n: 5 },
    );
  });

  it("refuses to estimate from too few listings", () => {
    assert.equal(summarisePrices([10, 20, 30], "EUR", "test"), null);
  });
});

describe("buildSearchQuery", () => {
  it("adds brand and model without repeating them", () => {
    const item = {
      title: "WH-1000XM4 headphones",
      attributes: { brand: "Sony", model: "WH-1000XM4" },
    } as unknown as Item;
    assert.equal(buildSearchQuery(item), "Sony WH-1000XM4 headphones");
  });
});
