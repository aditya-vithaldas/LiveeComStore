import { NextResponse, type NextRequest } from "next/server";

import { validate } from "@/engine/tools/validate";
import { getPurpose } from "@/purposes";
import { getItemRepository, recordSighting, summariseForAgent } from "@/server/items";
import { scheduleEnrichment } from "@/server/jobs";
import { attachPhotoFromFrame, decodeFrame } from "@/server/photos";
import {
  BODY_LIMITS,
  RATE_LIMITS,
  checkRateLimit,
  checkSameOrigin,
  internalError,
  readJsonObject,
} from "@/server/security";
import { extractItemsFromFrame } from "@/server/vision/extract-items";
import { requireWorkspace } from "@/server/workspace";

/**
 * POST { purpose, image: base64 JPEG } → items recorded from one frame, in
 * the caller's own workspace. Each call is a paid Gemini request, so only
 * this site's pages may call it and calls are rate limited.
 */
export async function POST(request: NextRequest) {
  const blocked = checkSameOrigin(request) ?? checkRateLimit(request, RATE_LIMITS.scan);
  if (blocked) return blocked;
  const workspace = requireWorkspace(request);
  if (!workspace.ok) return workspace.response;
  const workspaceId = workspace.value;

  const parsed = await readJsonObject(request, BODY_LIMITS.withFrame);
  if (!parsed.ok) return parsed.response;
  const body = parsed.value;

  const purpose = getPurpose(typeof body.purpose === "string" ? body.purpose : null);
  if (!purpose?.usesCamera) {
    return NextResponse.json({ error: "Unknown or non-camera purpose." }, { status: 400 });
  }
  const image = typeof body.image === "string" ? body.image : "";
  const frame = decodeFrame(image);
  if (!frame) {
    return NextResponse.json(
      { error: "Missing or invalid image (JPEG, max 2 MB)." },
      { status: 400 },
    );
  }

  try {
    const extracted = await extractItemsFromFrame(purpose, frame.toString("base64"));
    const repository = getItemRepository();
    const results = [];
    for (const entry of extracted) {
      // The model's output is untrusted (text in the photo can steer it):
      // keep only attributes that match the purpose's schema.
      const attributes =
        purpose.itemAttributesSchema &&
        validate(entry.attributes ?? {}, purpose.itemAttributesSchema).length === 0
          ? entry.attributes
          : {};
      const { item, merged, identityChanged } = await recordSighting(
        repository,
        { workspaceId, purposeId: purpose.id },
        {
          title: entry.title,
          category: entry.category,
          confidence: Number.isFinite(entry.confidence)
            ? Math.min(1, Math.max(0, entry.confidence))
            : 0,
          attributes: attributes ?? {},
        },
      );
      let current = identityChanged ? await scheduleEnrichment(purpose, item) : item;
      current = await attachPhotoFromFrame(current, frame, entry.box_2d);
      results.push({ merged, item: summariseForAgent(current) });
    }
    return NextResponse.json({ found: results.length, results });
  } catch (error) {
    return internalError("scan", error, "Scan failed. Try again.", 502);
  }
}
