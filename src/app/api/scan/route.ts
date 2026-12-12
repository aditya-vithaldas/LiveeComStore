import { NextResponse, type NextRequest } from "next/server";

import { getPurpose } from "@/purposes";
import { getItemRepository, recordSighting, summariseForAgent } from "@/server/items";
import { scheduleEnrichment } from "@/server/jobs";
import { extractItemsFromFrame } from "@/server/vision/extract-items";
import { resolveWorkspaceId } from "@/server/workspace";

const MAX_FRAME_BYTES = 2 * 1024 * 1024;

/** POST { purpose, image: base64 JPEG } → items recorded from one frame. */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as {
    purpose?: string;
    image?: string;
  } | null;
  const purpose = getPurpose(body?.purpose);

  if (!purpose?.usesCamera) {
    return NextResponse.json({ error: "Unknown or non-camera purpose." }, { status: 400 });
  }
  if (typeof body?.image !== "string" || !body.image) {
    return NextResponse.json({ error: "Missing image." }, { status: 400 });
  }
  if ((body.image.length * 3) / 4 > MAX_FRAME_BYTES) {
    return NextResponse.json({ error: "Frame too large (max 2 MB)." }, { status: 413 });
  }

  const workspaceId = resolveWorkspaceId(request);

  try {
    const extracted = await extractItemsFromFrame(purpose, body.image);
    const repository = getItemRepository();
    const results = [];
    for (const entry of extracted) {
      const { item, merged, identityChanged } = await recordSighting(
        repository,
        { workspaceId, purposeId: purpose.id },
        {
          title: entry.title,
          category: entry.category,
          confidence: Math.min(1, Math.max(0, entry.confidence)),
          attributes: entry.attributes ?? {},
        },
      );
      const current = identityChanged ? await scheduleEnrichment(purpose, item) : item;
      results.push({ merged, item: summariseForAgent(current) });
    }
    return NextResponse.json({ found: results.length, results });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Scan failed.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
