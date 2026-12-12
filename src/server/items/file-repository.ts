import { promises as fs } from "node:fs";
import path from "node:path";

import type { ItemRepository } from "./repository";
import type { Item, ItemPatch, ItemScope } from "./types";

/**
 * Development adapter: keeps items in memory and mirrors them to a JSON file.
 * Writes are serialised so concurrent tool calls can't interleave. Not for
 * production: Cloud Run's disk is per-instance and ephemeral.
 */
export class FileItemRepository implements ItemRepository {
  private items: Map<string, Item> | null = null;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(private readonly filePath: string) {}

  private async load() {
    if (this.items) return this.items;
    try {
      const raw = await fs.readFile(this.filePath, "utf8");
      const parsed = JSON.parse(raw) as Item[];
      this.items = new Map(
        parsed.map((item) => [item.id, { ...item, enrichment: item.enrichment ?? {} }]),
      );
    } catch {
      this.items = new Map();
    }
    return this.items;
  }

  private persist() {
    const snapshot = JSON.stringify([...(this.items?.values() ?? [])], null, 2);
    this.writeChain = this.writeChain
      .then(async () => {
        await fs.mkdir(path.dirname(this.filePath), { recursive: true });
        const temp = `${this.filePath}.tmp`;
        await fs.writeFile(temp, snapshot, "utf8");
        await fs.rename(temp, this.filePath);
      })
      .catch((error) => {
        console.error("[items] failed to persist", error);
      });
    return this.writeChain;
  }

  async list(scope: ItemScope) {
    const items = await this.load();
    return [...items.values()]
      .filter(
        (item) =>
          item.workspaceId === scope.workspaceId &&
          (!scope.purposeId || item.purposeId === scope.purposeId),
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async get(workspaceId: string, id: string) {
    const item = (await this.load()).get(id);
    return item && item.workspaceId === workspaceId ? item : null;
  }

  async insert(item: Item) {
    (await this.load()).set(item.id, item);
    await this.persist();
    return item;
  }

  async update(workspaceId: string, id: string, patch: ItemPatch) {
    const items = await this.load();
    const current = items.get(id);
    if (!current || current.workspaceId !== workspaceId) return null;

    const next: Item = { ...current, ...patch, updatedAt: new Date().toISOString() };
    items.set(id, next);
    await this.persist();
    return next;
  }
}
