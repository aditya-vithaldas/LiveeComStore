import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { SERVER_TOOL_HANDLERS } from "../server/tools/handlers";

import { getPurpose, listPurposes } from "./index";

describe("purpose registry", () => {
  it("has unique purpose ids", () => {
    const ids = listPurposes().map((purpose) => purpose.id);
    assert.equal(new Set(ids).size, ids.length);
  });

  for (const purpose of listPurposes()) {
    describe(purpose.id, () => {
      it("has unique tool names", () => {
        const names = purpose.tools.map((tool) => tool.declaration.name);
        assert.equal(new Set(names).size, names.length);
      });

      it("has a server handler for every server tool", () => {
        for (const tool of purpose.tools.filter((spec) => spec.runsOn === "server")) {
          assert.ok(
            SERVER_TOOL_HANDLERS[tool.declaration.name ?? ""],
            `${purpose.id}.${tool.declaration.name} has no handler`,
          );
        }
      });

      it("declares an item schema if it records items", () => {
        const recordsItems = purpose.tools.some((tool) => tool.declaration.name === "addItem");
        assert.equal(Boolean(purpose.itemAttributesSchema), recordsItems);
      });
    });
  }

  it("defaults to the storefront and rejects unknown ids", () => {
    assert.equal(getPurpose(null)?.id, "shop");
    assert.equal(getPurpose("nope"), null);
  });
});
