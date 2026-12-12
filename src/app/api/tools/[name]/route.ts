import { NextResponse, type NextRequest } from "next/server";

import type { JsonSchema } from "@/engine/tools/json-schema";
import { validate } from "@/engine/tools/validate";
import { findTool, getPurpose } from "@/purposes";
import { decodeFrame } from "@/server/photos";
import { auditToolCall } from "@/server/tools/audit";
import { SERVER_TOOL_HANDLERS } from "@/server/tools/handlers";
import { resolveWorkspaceId } from "@/server/workspace";

type Context = { params: Promise<{ name: string }> };

type GatewayRequest = {
  purpose?: string;
  sessionId?: string;
  args?: Record<string, unknown>;
  /** Base64 JPEG of the camera frame at call time, for photo crops. */
  frame?: string;
};

/**
 * The single entry point for data-touching tool calls from any live session.
 * Checks the purpose allows the tool, validates arguments against the
 * declared schema, runs the handler and writes an audit line. Errors are
 * returned as `{ error }` with 200 for model-recoverable problems (bad
 * arguments) so the model can correct itself, and 4xx for caller mistakes.
 */
export async function POST(request: NextRequest, { params }: Context) {
  const { name } = await params;
  const body = (await request.json().catch(() => null)) as GatewayRequest | null;
  const purpose = getPurpose(body?.purpose);

  if (!body || !purpose) {
    return NextResponse.json({ error: "Unknown or missing purpose." }, { status: 400 });
  }

  const tool = findTool(purpose, name);
  const handler = SERVER_TOOL_HANDLERS[name];
  if (!tool || tool.runsOn !== "server" || !handler) {
    return NextResponse.json(
      { error: `Tool "${name}" is not available to the ${purpose.id} purpose.` },
      { status: 403 },
    );
  }

  const workspaceId = resolveWorkspaceId(request);
  const sessionId = typeof body.sessionId === "string" ? body.sessionId : null;
  const args = body.args ?? {};
  const startedAt = Date.now();

  const problems = validate(args, (tool.declaration.parametersJsonSchema ?? {}) as JsonSchema);
  if (problems.length) {
    const error = `Invalid arguments: ${problems.join("; ")}`;
    await auditToolCall({
      at: new Date().toISOString(),
      workspaceId,
      purposeId: purpose.id,
      sessionId,
      tool: name,
      ok: false,
      durationMs: Date.now() - startedAt,
      error,
      args,
    });
    return NextResponse.json({ result: { error } });
  }

  try {
    const frame = decodeFrame(body.frame);
    const result = await handler({ workspaceId, purpose, sessionId, frame }, args);
    await auditToolCall({
      at: new Date().toISOString(),
      workspaceId,
      purposeId: purpose.id,
      sessionId,
      tool: name,
      ok: !("error" in result),
      durationMs: Date.now() - startedAt,
      error: typeof result.error === "string" ? result.error : undefined,
      args,
    });
    return NextResponse.json({ result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Tool failed.";
    await auditToolCall({
      at: new Date().toISOString(),
      workspaceId,
      purposeId: purpose.id,
      sessionId,
      tool: name,
      ok: false,
      durationMs: Date.now() - startedAt,
      error: message,
      args,
    });
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
