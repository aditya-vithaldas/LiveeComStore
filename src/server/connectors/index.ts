import { MANUAL_CONNECTOR } from "./manual";
import type { MarketplaceConnector } from "./types";

export type * from "./types";

const CONNECTORS = new Map<string, MarketplaceConnector>([[MANUAL_CONNECTOR.id, MANUAL_CONNECTOR]]);

export function getConnector(id: string) {
  return CONNECTORS.get(id) ?? null;
}
