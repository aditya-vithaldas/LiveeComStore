import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { JsonSchema } from "./json-schema";
import { validate } from "./validate";

const schema: JsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["title", "confidence"],
  properties: {
    title: { type: "string", maxLength: 10 },
    confidence: { type: "number", minimum: 0, maximum: 1 },
    quantity: { type: "integer", minimum: 1 },
    condition: { type: "string", enum: ["good", "poor"] },
    tags: { type: "array", items: { type: "string" } },
  },
};

describe("validate", () => {
  it("accepts valid arguments", () => {
    assert.deepEqual(
      validate({ title: "Lamp", confidence: 0.5, quantity: 2, condition: "good", tags: ["a"] }, schema),
      [],
    );
  });

  it("reports missing, unknown, mistyped and out-of-range fields", () => {
    const errors = validate(
      { confidence: 2, quantity: 1.5, condition: "mint", tags: [1], extra: true },
      schema,
    );
    assert.deepEqual(errors.sort(), [
      "args.condition must be one of good, poor",
      "args.confidence must be at most 1",
      "args.extra is not allowed",
      "args.quantity must be a whole number",
      "args.tags[0] must be a string",
      "args.title is required",
    ]);
  });

  it("enforces string length", () => {
    assert.deepEqual(validate({ title: "x".repeat(11), confidence: 1 }, schema), [
      "args.title must be at most 10 characters",
    ]);
  });
});
