"use client";

import type { FunctionCall } from "@google/genai";

import type { PurposeManifest } from "@/purposes/types";

export type ClientToolHandlers = Record<
  string,
  (args: Record<string, unknown>) => Record<string, unknown> | Promise<Record<string, unknown>>
>;

/**
 * Routes each tool call from a live session: UI tools run in the browser,
 * data tools go to the /api/tools gateway. The result is what the model sees.
 */
export function createToolDispatcher(
  purpose: PurposeManifest,
  clientHandlers: ClientToolHandlers,
  options: {
    sessionId?: string;
    onServerResult?: (name: string, result: Record<string, unknown>) => void;
    /** Return a base64 JPEG to send with a server tool call (e.g. for photo crops). */
    attachFrame?: (toolName: string) => string | null;
  } = {},
) {
  return async (call: FunctionCall): Promise<Record<string, unknown>> => {
    const name = call.name ?? "";
    const args = (call.args ?? {}) as Record<string, unknown>;
    const tool = purpose.tools.find((spec) => spec.declaration.name === name);

    if (!tool) return { error: `Unknown tool "${name}".` };

    if (tool.runsOn === "client") {
      const handler = clientHandlers[name];
      return handler ? handler(args) : { error: `No client handler for "${name}".` };
    }

    const response = await fetch(`/api/tools/${encodeURIComponent(name)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        purpose: purpose.id,
        sessionId: options.sessionId,
        args,
        frame: options.attachFrame?.(name) ?? undefined,
      }),
    });
    const payload = (await response.json().catch(() => ({}))) as {
      result?: Record<string, unknown>;
      error?: string;
    };
    const result = payload.result ?? { error: payload.error ?? `Tool failed (${response.status}).` };
    options.onServerResult?.(name, result);
    return result;
  };
}
