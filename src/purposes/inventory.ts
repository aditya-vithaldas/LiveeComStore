import type { JsonSchema } from "@/engine/tools/json-schema";

import { cameraItemTools } from "./item-tools";
import type { PurposeManifest } from "./types";

const INVENTORY_ATTRIBUTES: JsonSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    room: { type: "string", maxLength: 60 },
    brand: { type: "string", maxLength: 80 },
    model: { type: "string", maxLength: 80 },
    quantity: { type: "integer", minimum: 1, maximum: 10000 },
    condition: { type: "string", enum: ["new", "like-new", "good", "fair", "poor", "unknown"] },
  },
};

/** Home contents record, e.g. for insurance or a move. */
export const INVENTORY_PURPOSE: PurposeManifest = {
  id: "inventory",
  name: "Home inventory",
  tagline: "Walk through each room and build a record of what you own.",
  systemPrompt: [
    "You help someone record what they own, room by room, by looking through their phone camera.",
    "Ask which room they are in if you do not know, and pass it as attributes.room.",
    "Call addItem for each durable, valuable or hard-to-replace object that is clearly visible: appliances, electronics, furniture, instruments, jewellery, art, tools. Include brand and model when readable and a quantity when there are several of the same thing.",
    "Always pass box with where the object sits in the most recent frame; it is used to crop the item's photo.",
    "Skip consumables and clutter. Repeat sightings are merged by the server.",
    "Never estimate values yourself; replacement values come from the pricing service.",
    "Use updateItem for corrections and removeItem when the user says to drop something. Call stopSession when they are done.",
    "Keep spoken replies to a few words.",
  ].join(" "),
  tools: cameraItemTools(INVENTORY_ATTRIBUTES),
  usesCamera: true,
  itemAttributesSchema: INVENTORY_ATTRIBUTES,
  enrichers: ["pricing"],
  publishTargets: [],
};
