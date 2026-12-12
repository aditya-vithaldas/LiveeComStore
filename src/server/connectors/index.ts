import { MANUAL_CONNECTOR } from "./manual";
import { STOREFRONT_CONNECTOR } from "./storefront";
import type { MarketplaceConnector } from "./types";

export type * from "./types";
export { PublishError } from "./types";

const CONNECTORS = new Map<string, MarketplaceConnector>(
  [MANUAL_CONNECTOR, STOREFRONT_CONNECTOR].map((connector) => [connector.id, connector]),
);

export function getConnector(id: string) {
  return CONNECTORS.get(id) ?? null;
}
