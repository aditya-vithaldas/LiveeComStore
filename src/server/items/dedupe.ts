import type { Item, NewItemInput } from "./types";

/**
 * Decides whether a new sighting is an item we already have. The camera sees
 * the same object in many frames and sessions, and the model names it a
 * little differently each time ("Sony headphones", "Sony WH-1000XM4
 * headphones"), so exact matching isn't enough.
 *
 * Embeddings win when both sides have one; otherwise titles are compared as
 * token sets, and conflicting brand or model always means "different item".
 */

const STOPWORDS = new Set(["a", "an", "the", "of", "and", "with", "set", "pair", "old", "vintage"]);

export function tokenize(title: string): Set<string> {
  return new Set(
    title
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, " ")
      .split(/[\s-]+/)
      .filter((token) => token && !STOPWORDS.has(token))
      .map((token) => (token.length > 3 && token.endsWith("s") ? token.slice(0, -1) : token)),
  );
}

/** Jaccard overlap, lifted when one title's tokens contain the other's. */
export function titleSimilarity(a: string, b: string): number {
  const left = tokenize(a);
  const right = tokenize(b);
  if (!left.size || !right.size) return 0;

  let shared = 0;
  for (const token of left) if (right.has(token)) shared += 1;

  const jaccard = shared / (left.size + right.size - shared);
  const containment = shared / Math.min(left.size, right.size);
  return containment === 1 ? Math.max(jaccard, 0.75) : jaccard;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || !a.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let index = 0; index < a.length; index += 1) {
    dot += a[index] * b[index];
    normA += a[index] ** 2;
    normB += b[index] ** 2;
  }
  return normA && normB ? dot / Math.sqrt(normA * normB) : 0;
}

function known(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "" && value !== "unknown";
}

function conflicts(a: Record<string, unknown>, b: Record<string, unknown>, key: string) {
  return known(a[key]) && known(b[key]) && a[key].toLowerCase() !== b[key].toLowerCase();
}

export const DEDUPE_THRESHOLDS = { title: 0.6, embedding: 0.9 } as const;

export function matchScore(existing: Item, input: NewItemInput): number {
  const incoming = input.attributes ?? {};
  if (conflicts(existing.attributes, incoming, "brand")) return 0;
  if (conflicts(existing.attributes, incoming, "model")) return 0;
  if (conflicts(existing.attributes, incoming, "room")) return 0;

  if (existing.embedding && input.embedding) {
    const score = cosineSimilarity(existing.embedding, input.embedding);
    return score >= DEDUPE_THRESHOLDS.embedding ? score : 0;
  }

  const sameCategory =
    existing.category === input.category.trim().toLowerCase() ||
    existing.category === "other" ||
    input.category.trim().toLowerCase() === "other";
  if (!sameCategory) return 0;

  const score = titleSimilarity(existing.title, input.title);
  return score >= DEDUPE_THRESHOLDS.title ? score : 0;
}

export function findDuplicate(candidates: Item[], input: NewItemInput): Item | null {
  let best: Item | null = null;
  let bestScore = 0;
  for (const candidate of candidates) {
    if (candidate.status === "removed") continue;
    const score = matchScore(candidate, input);
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return best;
}

/** Fold a new sighting into an existing item without losing known facts. */
export function mergeSighting(existing: Item, input: NewItemInput) {
  const attributes: Record<string, unknown> = { ...existing.attributes };
  for (const [key, value] of Object.entries(input.attributes ?? {})) {
    if (value === undefined || value === null || value === "") continue;
    if (value === "unknown" && known(attributes[key])) continue;
    attributes[key] = value;
  }

  const moreSpecific = tokenize(input.title).size > tokenize(existing.title).size;
  const title =
    moreSpecific && input.confidence >= existing.confidence * 0.9
      ? input.title.trim().slice(0, 120)
      : existing.title;

  return {
    title,
    attributes,
    confidence: Math.max(existing.confidence, input.confidence),
    sightings: existing.sightings + 1,
    photos: [...new Set([...existing.photos, ...(input.photos ?? [])])].slice(0, 5),
    embedding: existing.embedding ?? input.embedding,
  };
}
