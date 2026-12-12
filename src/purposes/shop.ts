import { PRODUCT_TOOL_DECLARATIONS, SHOP_SYSTEM_PROMPT } from "@/lib/live-tools";

import type { PurposeManifest } from "./types";

/** Buyer side: the original voice storefront. All its tools drive the UI. */
export const SHOP_PURPOSE: PurposeManifest = {
  id: "shop",
  name: "Shop",
  tagline: "Browse and buy by voice.",
  systemPrompt: SHOP_SYSTEM_PROMPT,
  tools: PRODUCT_TOOL_DECLARATIONS.map((declaration) => ({
    declaration,
    runsOn: "client" as const,
  })),
  usesCamera: false,
  enrichers: [],
  publishTargets: [],
};
