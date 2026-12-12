import type { PurposeManifest } from "@/purposes";
import { getPricingProvider } from "@/server/enrichers/pricing";
import { getItemRepository } from "@/server/items";
import type { Item } from "@/server/items/types";

import { InProcessJobQueue, type JobQueue } from "./queue";

// One queue per process, shared across Next.js module graphs.
const globalQueue = globalThis as typeof globalThis & { __jobQueue?: JobQueue };

function getQueue(): JobQueue {
  if (globalQueue.__jobQueue) return globalQueue.__jobQueue;
  const created = new InProcessJobQueue();

  created.register("enrich:pricing", async (payload) => {
    const workspaceId = payload.workspaceId as string;
    const itemId = payload.itemId as string;
    const repository = getItemRepository();
    const item = await repository.get(workspaceId, itemId);
    if (!item || item.status === "removed") return;

    const provider = getPricingProvider();
    if (!provider) {
      await repository.update(workspaceId, itemId, {
        enrichment: { ...item.enrichment, pricing: "unavailable" },
      });
      return;
    }

    try {
      const price = await provider.estimate(item);
      await repository.update(workspaceId, itemId, {
        price: price ?? item.price,
        enrichment: { ...item.enrichment, pricing: price ? "done" : "unavailable" },
      });
    } catch (error) {
      await repository.update(workspaceId, itemId, {
        enrichment: { ...item.enrichment, pricing: "failed" },
      });
      throw error;
    }
  });

  globalQueue.__jobQueue = created;
  return created;
}

/**
 * Called whenever an item is created or its identity changes, so every
 * enricher the purpose declares re-runs on the latest version.
 */
export async function scheduleEnrichment(purpose: PurposeManifest, item: Item): Promise<Item> {
  if (!purpose.enrichers.length) return item;
  const repository = getItemRepository();
  const enrichment = { ...item.enrichment };
  for (const enricher of purpose.enrichers) enrichment[enricher] = "pending";
  const updated = (await repository.update(item.workspaceId, item.id, { enrichment })) ?? item;

  for (const enricher of purpose.enrichers) {
    getQueue().enqueue({
      type: `enrich:${enricher}`,
      key: `${enricher}:${item.id}:${item.title}`,
      payload: { workspaceId: item.workspaceId, itemId: item.id },
    });
  }
  return updated;
}
