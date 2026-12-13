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
  private loadedMtimeMs = 0;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(private readonly filePath: string) {}

  /** Reload when another process (or a manual edit) changed the file. */
  private async load() {
    if (this.items) {
      const mtimeMs = await fs
        .stat(this.filePath)
        .then((stat) => stat.mtimeMs)
        .catch(() => 0);
      if (mtimeMs <= this.loadedMtimeMs) return this.items;
      await this.writeChain;
    }
    try {
      this.loadedMtimeMs = (await fs.stat(this.filePath)).mtimeMs;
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
        this.loadedMtimeMs = (await fs.stat(this.filePath)).mtimeMs;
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

  async listListed() {
    const items = await this.load();
    return [...items.values()]
      .filter((item) => item.status === "listed")
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async findByPhoto(url: string) {
    for (const item of (await this.load()).values()) {
      if (item.photos.includes(url)) return item;
    }
    return null;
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
