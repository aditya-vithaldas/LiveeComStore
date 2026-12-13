import type { JsonSchema } from "@/engine/tools/json-schema";

import type { ToolSpec } from "./types";

/**
 * Item tools shared by every camera purpose. They run on the server so the
 * item store, dedupe and enrichment stay in one place.
 */

export function addItemTool(attributesSchema: JsonSchema): ToolSpec {
  return {
    runsOn: "server",
    declaration: {
      name: "addItem",
      description:
        "Record an object you can clearly see. Call it again for the same object when you learn more; the server merges repeat sightings.",
      parametersJsonSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          title: {
            type: "string",
            description: "Short specific name, e.g. 'Sony WH-1000XM4 headphones'.",
            maxLength: 120,
          },
          category: {
            type: "string",
            description: "Broad category, e.g. electronics.",
            maxLength: 60,
          },
          confidence: {
            type: "number",
            minimum: 0,
            maximum: 1,
            description: "How sure you are of the identification.",
          },
          attributes: attributesSchema,
          box: {
            type: "array",
            items: { type: "integer", minimum: 0, maximum: 1000 },
            minItems: 4,
            maxItems: 4,
            description:
              "Where the object is in the latest camera frame: [ymin, xmin, ymax, xmax] scaled 0-1000. Used to crop its photo.",
          },
        },
        required: ["title", "category", "confidence"],
      },
    },
  };
}

export const UPDATE_ITEM_TOOL: ToolSpec = {
  runsOn: "server",
  declaration: {
    name: "updateItem",
    description:
      "Change an item already recorded, e.g. when the user corrects its name or condition. Use the itemId returned by addItem or listItems.",
    parametersJsonSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        itemId: { type: "string", maxLength: 64 },
        title: { type: "string", maxLength: 120 },
        category: { type: "string", maxLength: 60 },
        attributes: { type: "object" },
      },
      required: ["itemId"],
    },
  },
};

export const REMOVE_ITEM_TOOL: ToolSpec = {
  runsOn: "server",
  declaration: {
    name: "removeItem",
    description: "Drop an item when the user says to skip, ignore or remove it.",
    parametersJsonSchema: {
      type: "object",
      additionalProperties: false,
      properties: { itemId: { type: "string", maxLength: 64 } },
      required: ["itemId"],
    },
  },
};

export const LIST_ITEMS_TOOL: ToolSpec = {
  runsOn: "server",
  declaration: {
    name: "listItems",
    description:
      "Return the items recorded so far in this workspace for the current purpose, with ids, prices and status.",
    parametersJsonSchema: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
  },
};

export const STOP_SESSION_TOOL: ToolSpec = {
  runsOn: "client",
  declaration: {
    name: "stopSession",
    description: "End the live session when the user asks to stop or is done.",
    parametersJsonSchema: {
      type: "object",
      additionalProperties: false,
      properties: { reason: { type: "string", maxLength: 200 } },
    },
  },
};

export function cameraItemTools(attributesSchema: JsonSchema): ToolSpec[] {
  return [
    addItemTool(attributesSchema),
    UPDATE_ITEM_TOOL,
    REMOVE_ITEM_TOOL,
    LIST_ITEMS_TOOL,
    STOP_SESSION_TOOL,
  ];
}
