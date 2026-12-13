import { NextResponse, type NextRequest } from "next/server";

import type { JsonSchema } from "@/engine/tools/json-schema";
import { validate } from "@/engine/tools/validate";
import { findTool, getPurpose } from "@/purposes";
import { decodeFrame } from "@/server/photos";
import {
  BODY_LIMITS,
  RATE_LIMITS,
  checkRateLimit,
  checkSameOrigin,
  internalError,
  readJsonObject,
} from "@/server/security";
import { auditToolCall } from "@/server/tools/audit";
import { SERVER_TOOL_HANDLERS } from "@/server/tools/handlers";
import { requireWorkspace } from "@/server/workspace";

type Context = { params: Promise<{ name: string }> };

/**
 * The single entry point for data-touching tool calls from any live session.
 * Body: { purpose, sessionId?, args?, frame? } where frame is the base64 JPEG
 * of the camera at call time, for photo crops.
 *
 * Checks the caller is this site, the purpose allows the tool and the
 * arguments match the declared schema, then runs the handler in the caller's
 * own workspace and writes an audit line. Errors are returned as `{ error }`
 * with 200 for model-recoverable problems (bad arguments) so the model can
 * correct itself, and 4xx for caller mistakes.
 */
export async function POST(request: NextRequest, { params }: Context) {
  const blocked = checkSameOrigin(request) ?? checkRateLimit(request, RATE_LIMITS.tools);
  if (blocked) return blocked;

  const workspace = requireWorkspace(request);
  if (!workspace.ok) return workspace.response;
  const workspaceId = workspace.value;

  const { name } = await params;
  const parsed = await readJsonObject(request, BODY_LIMITS.withFrame);
  if (!parsed.ok) return parsed.response;
  const body = parsed.value;

  const purpose = getPurpose(typeof body.purpose === "string" ? body.purpose : null);
  if (!purpose) {
    return NextResponse.json({ error: "Unknown or missing purpose." }, { status: 400 });
  }

  const tool = findTool(purpose, name);
  const handler = Object.hasOwn(SERVER_TOOL_HANDLERS, name) ? SERVER_TOOL_HANDLERS[name] : null;
  if (!tool || tool.runsOn !== "server" || !handler) {
    return NextResponse.json(
      { error: "That tool isn't available to this purpose." },
      { status: 403 },
    );
  }

  const sessionId =
    typeof body.sessionId === "string" ? body.sessionId.slice(0, 100) : null;
  const args =
    body.args && typeof body.args === "object" && !Array.isArray(body.args)
      ? (body.args as Record<string, unknown>)
      : {};
  const startedAt = Date.now();
  const audit = (ok: boolean, error?: string) =>
    auditToolCall({
      at: new Date().toISOString(),
      workspaceId,
      purposeId: purpose.id,
      sessionId,
      tool: name,
      ok,
      durationMs: Date.now() - startedAt,
      error,
      args,
    });

  const problems = validate(args, (tool.declaration.parametersJsonSchema ?? {}) as JsonSchema);
  if (problems.length) {
    const error = `Invalid arguments: ${problems.slice(0, 10).join("; ")}`;
    await audit(false, error);
    return NextResponse.json({ result: { error } });
  }

  try {
    const frame = decodeFrame(body.frame);
    const result = await handler({ workspaceId, purpose, sessionId, frame }, args);
    await audit(!("error" in result), typeof result.error === "string" ? result.error : undefined);
    return NextResponse.json({ result });
  } catch (error) {
    await audit(false, error instanceof Error ? error.message : "Tool failed.");
    return internalError(`tool:${name}`, error, "Tool failed.");
  }
}
