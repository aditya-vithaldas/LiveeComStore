import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

/**
 * Photo storage port. Items keep photo URLs; the bytes live here. The file
 * adapter serves photos through /api/photos for development; production uses
 * a Cloud Storage bucket behind the same interface (and serves from it).
 *
 * URLs carry only a random file name, never the workspace, so a public
 * listing photo reveals nothing about its owner. /api/photos decides who
 * may see a photo (its owner, or anyone once the item is on sale).
 */
export interface PhotoStore {
  save(workspaceId: string, jpeg: Buffer): Promise<string>;
  read(workspaceId: string, file: string): Promise<Buffer | null>;
}

const FILE_PATTERN = /^[a-f0-9-]{36}\.jpg$/;

export function photoUrl(file: string) {
  return `/api/photos/${file}`;
}

export function isPhotoFileName(file: string) {
  return FILE_PATTERN.test(file);
}
const WORKSPACE_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

export class FilePhotoStore implements PhotoStore {
  constructor(private readonly root: string) {}

  async save(workspaceId: string, jpeg: Buffer) {
    if (!WORKSPACE_PATTERN.test(workspaceId)) throw new Error("Invalid workspace id.");
    const file = `${randomUUID()}.jpg`;
    const directory = path.join(this.root, workspaceId);
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(path.join(directory, file), jpeg);
    return photoUrl(file);
  }

  async read(workspaceId: string, file: string) {
    if (!WORKSPACE_PATTERN.test(workspaceId) || !FILE_PATTERN.test(file)) return null;
    try {
      return await fs.readFile(path.join(this.root, workspaceId, file));
    } catch {
      return null;
    }
  }
}

const globalStore = globalThis as typeof globalThis & { __photoStore?: PhotoStore };

export function getPhotoStore(): PhotoStore {
  if (!globalStore.__photoStore) {
    const dataDir = process.env.DATA_DIR ?? path.join(process.cwd(), ".data");
    globalStore.__photoStore = new FilePhotoStore(path.join(dataDir, "photos"));
  }
  return globalStore.__photoStore;
}
