import type { Item, ItemPatch, ItemScope } from "./types";

/**
 * Storage port for items. The file-backed adapter is for local development;
 * production uses Postgres + pgvector (see db/schema.sql) behind the same
 * interface. Every call is scoped to a workspace.
 */
export interface ItemRepository {
  list(scope: ItemScope): Promise<Item[]>;
  get(workspaceId: string, id: string): Promise<Item | null>;
  insert(item: Item): Promise<Item>;
  update(workspaceId: string, id: string, patch: ItemPatch): Promise<Item | null>;
  /** Items listed for sale, across all workspaces (the public catalogue). */
  listListed(): Promise<Item[]>;
  /** The item a photo URL belongs to, in any workspace. For access checks only. */
  findByPhoto(url: string): Promise<Item | null>;
}
