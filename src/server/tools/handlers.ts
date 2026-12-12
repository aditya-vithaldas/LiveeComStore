import { validate } from "@/engine/tools/validate";
import type { PurposeManifest } from "@/purposes";
import { scheduleEnrichment } from "@/server/jobs";
import { attachPhotoFromFrame } from "@/server/photos";
import {
  getItemRepository,
  listActiveItems,
  recordSighting,
  removeItem,
  summariseForAgent,
  updateItem,
} from "@/server/items";

export type ToolContext = {
  workspaceId: string;
  purpose: PurposeManifest;
  sessionId: string | null;
  /** The camera frame the client captured with this call, if any. */
  frame: Buffer | null;
};

export type ServerToolHandler = (
  context: ToolContext,
  args: Record<string, unknown>,
) => Promise<Record<string, unknown>>;

/**
 * Server-side tool implementations, shared by every purpose. A purpose
 * opts into a tool by listing it in its manifest; the gateway checks that
 * before calling anything here. Responses are kept small and factual
 * because they go straight back into the model's context.
 */
export const SERVER_TOOL_HANDLERS: Record<string, ServerToolHandler> = {
  async addItem({ workspaceId, purpose, frame }, args) {
    const { item, merged, identityChanged } = await recordSighting(
      getItemRepository(),
      { workspaceId, purposeId: purpose.id },
      {
        title: args.title as string,
        category: args.category as string,
        confidence: args.confidence as number,
        attributes: (args.attributes as Record<string, unknown> | undefined) ?? {},
      },
    );
    let current = identityChanged ? await scheduleEnrichment(purpose, item) : item;
    current = await attachPhotoFromFrame(current, frame, args.box);
    return { merged, item: summariseForAgent(current) };
  },

  async updateItem({ workspaceId, purpose }, args) {
    const before = await getItemRepository().get(workspaceId, args.itemId as string);
    if (args.attributes && purpose.itemAttributesSchema) {
      const problems = validate(args.attributes, purpose.itemAttributesSchema, "attributes");
      if (problems.length) return { error: `Invalid arguments: ${problems.join("; ")}` };
    }
    const item = await updateItem(getItemRepository(), workspaceId, args.itemId as string, {
      title: args.title as string | undefined,
      category: args.category as string | undefined,
      attributes: args.attributes as Record<string, unknown> | undefined,
    });
    if (!item) return { error: "No item with that itemId." };
    const current =
      before && before.title !== item.title ? await scheduleEnrichment(purpose, item) : item;
    return { item: summariseForAgent(current) };
  },

  async removeItem({ workspaceId }, args) {
    const item = await removeItem(getItemRepository(), workspaceId, args.itemId as string);
    return item ? { removed: true } : { error: "No item with that itemId." };
  },

  async listItems({ workspaceId, purpose }) {
    const items = await listActiveItems(getItemRepository(), {
      workspaceId,
      purposeId: purpose.id,
    });
    return { count: items.length, items: items.slice(0, 30).map(summariseForAgent) };
  },
};
