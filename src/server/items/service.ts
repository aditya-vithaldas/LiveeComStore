import { randomUUID } from "node:crypto";

import { findDuplicate, mergeSighting } from "./dedupe";
import type { ItemRepository } from "./repository";
import type { Item, ItemPatch, ItemScope, NewItemInput } from "./types";

/**
 * Item use cases shared by the tool gateway, the REST routes and workers.
 */

/** Length caps for item text, whoever supplies it (model, scan or user). */
export const ITEM_LIMITS = { title: 120, category: 60 } as const;

function clampText(value: string, max: number) {
  return value.trim().slice(0, max);
}

export type SightingResult = {
  item: Item;
  merged: boolean;
  /** True when the item is new or its title changed (re-run enrichers). */
  identityChanged: boolean;
};

/**
 * Record that an object was seen. If the same item already exists it is
 * updated instead of duplicated.
 */
export async function recordSighting(
  repository: ItemRepository,
  scope: Required<ItemScope>,
  input: NewItemInput,
): Promise<SightingResult> {
  const existing = findDuplicate(await repository.list(scope), input);

  if (existing) {
    const updated = await repository.update(
      scope.workspaceId,
      existing.id,
      mergeSighting(existing, input),
    );
    const item = updated ?? existing;
    return { item, merged: true, identityChanged: item.title !== existing.title };
  }

  const now = new Date().toISOString();
  const item: Item = {
    id: randomUUID(),
    workspaceId: scope.workspaceId,
    purposeId: scope.purposeId,
    title: clampText(input.title, ITEM_LIMITS.title),
    category: clampText(input.category, ITEM_LIMITS.category).toLowerCase(),
    status: "draft",
    attributes: input.attributes ?? {},
    photos: input.photos ?? [],
    embedding: input.embedding,
    confidence: input.confidence,
    sightings: 1,
    enrichment: {},
    listings: {},
    createdAt: now,
    updatedAt: now,
  };
  return { item: await repository.insert(item), merged: false, identityChanged: true };
}

export async function updateItem(
  repository: ItemRepository,
  workspaceId: string,
  id: string,
  patch: ItemPatch,
) {
  const current = await repository.get(workspaceId, id);
  if (!current) return null;
  const defined = Object.fromEntries(
    Object.entries(patch).filter(([, value]) => value !== undefined),
  ) as ItemPatch;
  return repository.update(workspaceId, id, {
    ...defined,
    attributes: patch.attributes
      ? { ...current.attributes, ...patch.attributes }
      : current.attributes,
  });
}

/** Soft delete so history and dedupe still know the item existed. */
export function removeItem(repository: ItemRepository, workspaceId: string, id: string) {
  return repository.update(workspaceId, id, { status: "removed" });
}

export async function listActiveItems(repository: ItemRepository, scope: ItemScope) {
  return (await repository.list(scope)).filter((item) => item.status !== "removed");
}

/** Compact view for the model: no embeddings or internal fields. */
export function summariseForAgent(item: Item) {
  return {
    itemId: item.id,
    title: item.title,
    category: item.category,
    status: item.status,
    attributes: item.attributes,
    sightings: item.sightings,
    price: item.price
      ? {
          low: item.price.low,
          high: item.price.high,
          currency: item.price.currency,
          source: item.price.source,
        }
      : item.enrichment.pricing === "pending"
        ? "pending"
        : "not available",
  };
}

/** Public JSON shape for REST responses (drops the embedding). */
export function toPublicItem(item: Item) {
  const copy: Partial<Item> = { ...item };
  delete copy.embedding;
  return copy;
}
