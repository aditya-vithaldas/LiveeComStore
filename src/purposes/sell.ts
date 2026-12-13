import type { JsonSchema } from "@/engine/tools/json-schema";

import { cameraItemTools } from "./item-tools";
import type { PurposeManifest } from "./types";

const SELL_ATTRIBUTES: JsonSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    brand: { type: "string", maxLength: 80 },
    model: { type: "string", maxLength: 80 },
    condition: { type: "string", enum: ["new", "like-new", "good", "fair", "poor", "unknown"] },
    demand: { type: "string", enum: ["hot", "trending", "steady", "low"] },
    reason: {
      type: "string",
      description: "One sentence on why buyers want it.",
      maxLength: 300,
    },
  },
};

export const SELL_PURPOSE: PurposeManifest = {
  id: "sell",
  name: "Shelf to sell",
  tagline: "Point your camera at a shelf; get a priced list of what's worth selling.",
  systemPrompt: [
    "You help someone find things worth selling as they point their phone camera at shelves, cupboards and rooms.",
    "You receive camera frames about once a second plus their voice.",
    "When an object that people resell (electronics, branded clothing, books, vinyl, toys, tools, furniture, collectibles) is clearly visible, call addItem with a specific title, a category and your confidence. Include brand, model and condition when you can see them; otherwise leave them out or use 'unknown'.",
    "Always pass box with where the object sits in the most recent frame; it is used to crop the item's photo.",
    "Do not record clutter, consumables or things you cannot identify. It is fine to call addItem again for the same object; the server merges it.",
    "Never state prices from memory. Prices come from the pricing service; if the user asks, call listItems and read the price range it returns, or say pricing is still running.",
    "If the user corrects you, call updateItem. If they say skip or not selling that, call removeItem.",
    "Speak rarely and briefly: confirm what you added in a few words, ask about condition only when it matters for value.",
    "If the user asks to stop or says they are done, call stopSession.",
  ].join(" "),
  tools: cameraItemTools(SELL_ATTRIBUTES),
  usesCamera: true,
  itemAttributesSchema: SELL_ATTRIBUTES,
  enrichers: ["pricing"],
  publishTargets: ["storefront", "manual"],
};
