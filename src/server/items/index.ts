import path from "node:path";

import { FileItemRepository } from "./file-repository";
import type { ItemRepository } from "./repository";

export * from "./service";
export type * from "./types";

// Next.js loads server code into separate module graphs (pages vs route
// handlers), so module-level singletons aren't shared. Keep one per process.
const globalStore = globalThis as typeof globalThis & { __itemRepository?: ItemRepository };

/** The configured item store. Swap the adapter here when Postgres lands. */
export function getItemRepository(): ItemRepository {
  if (!globalStore.__itemRepository) {
    const dataDir = process.env.DATA_DIR ?? path.join(process.cwd(), ".data");
    globalStore.__itemRepository = new FileItemRepository(path.join(dataDir, "items.json"));
  }
  return globalStore.__itemRepository;
}
