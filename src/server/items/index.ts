import path from "node:path";

import { FileItemRepository } from "./file-repository";
import type { ItemRepository } from "./repository";

export * from "./service";
export type * from "./types";

let repository: ItemRepository | null = null;

/** The configured item store. Swap the adapter here when Postgres lands. */
export function getItemRepository(): ItemRepository {
  if (!repository) {
    const dataDir = process.env.DATA_DIR ?? path.join(process.cwd(), ".data");
    repository = new FileItemRepository(path.join(dataDir, "items.json"));
  }
  return repository;
}
