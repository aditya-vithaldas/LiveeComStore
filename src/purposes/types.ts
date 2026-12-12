import type { FunctionDeclaration } from "@google/genai";

import type { JsonSchema } from "@/engine/tools/json-schema";

/**
 * Where a tool runs.
 * - client: changes only what's on screen (navigate, open a product, stop).
 * - server: reads or writes data; goes through the /api/tools gateway.
 */
export type ToolRuntime = "client" | "server";

export type ToolSpec = {
  /** `parametersJsonSchema` should be a JsonSchema; the gateway validates against it. */
  declaration: FunctionDeclaration;
  runsOn: ToolRuntime;
};

export type EnricherId = "pricing";

export type PurposeManifest = {
  id: string;
  name: string;
  tagline: string;
  systemPrompt: string;
  tools: ToolSpec[];
  /** Stream camera frames into the live session. */
  usesCamera: boolean;
  /** Shape of `item.attributes` for items this purpose creates. */
  itemAttributesSchema?: JsonSchema;
  /** Background jobs run on every new or changed item. */
  enrichers: EnricherId[];
  /** Marketplace connectors items can be published to. */
  publishTargets: string[];
};
