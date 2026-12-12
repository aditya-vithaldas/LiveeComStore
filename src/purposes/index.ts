import type { LiveAgentSpec } from "@/engine/live/config";

import { DECLUTTER_PURPOSE } from "./declutter";
import { INVENTORY_PURPOSE } from "./inventory";
import { SELL_PURPOSE } from "./sell";
import { SHOP_PURPOSE } from "./shop";
import type { PurposeManifest, ToolSpec } from "./types";

export type { PurposeManifest, ToolSpec } from "./types";

/**
 * Every purpose the platform runs. Adding a new one (retail shelf audit,
 * stock count, collection catalogue, ...) means adding a manifest here; the
 * engine, gateway, item store and workers are shared.
 */
const PURPOSES: readonly PurposeManifest[] = [
  SHOP_PURPOSE,
  SELL_PURPOSE,
  INVENTORY_PURPOSE,
  DECLUTTER_PURPOSE,
];

const BY_ID = new Map(PURPOSES.map((purpose) => [purpose.id, purpose]));

export const DEFAULT_PURPOSE_ID = SHOP_PURPOSE.id;

export function listPurposes(): readonly PurposeManifest[] {
  return PURPOSES;
}

export function getPurpose(id: string | null | undefined): PurposeManifest | null {
  return BY_ID.get(id ?? DEFAULT_PURPOSE_ID) ?? null;
}

export function findTool(purpose: PurposeManifest, name: string): ToolSpec | null {
  return purpose.tools.find((tool) => tool.declaration.name === name) ?? null;
}

export function toAgentSpec(purpose: PurposeManifest): LiveAgentSpec {
  return {
    systemPrompt: purpose.systemPrompt,
    functionDeclarations: purpose.tools.map((tool) => tool.declaration),
  };
}
