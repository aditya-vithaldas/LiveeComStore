import type { JsonSchema } from "@/engine/tools/json-schema";

import { cameraItemTools } from "./item-tools";
import type { PurposeManifest } from "./types";

const DECLUTTER_ATTRIBUTES: JsonSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    room: { type: "string", maxLength: 60 },
    decision: { type: "string", enum: ["keep", "sell", "donate", "recycle", "undecided"] },
    note: { type: "string", maxLength: 300 },
  },
};

/** Keep / sell / donate / recycle triage, e.g. before a move. */
export const DECLUTTER_PURPOSE: PurposeManifest = {
  id: "declutter",
  name: "Declutter",
  tagline: "Sort what you see into keep, sell, donate or recycle.",
  systemPrompt: [
    "You help someone declutter by looking through their phone camera and sorting objects into keep, sell, donate or recycle.",
    "For each distinct object they point at, call addItem with attributes.decision set to 'undecided', then ask them in a few words what they want to do and call updateItem with their decision.",
    "Always pass box with where the object sits in the most recent frame; it is used to crop the item's photo.",
    "Only suggest a decision if they ask; never decide for them.",
    "Never state prices from memory. Use removeItem if they want something dropped and stopSession when they are done.",
  ].join(" "),
  tools: cameraItemTools(DECLUTTER_ATTRIBUTES),
  usesCamera: true,
  itemAttributesSchema: DECLUTTER_ATTRIBUTES,
  enrichers: ["pricing"],
  publishTargets: ["manual"],
};
