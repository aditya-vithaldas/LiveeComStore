import type { NextRequest } from "next/server";

/**
 * Resolves the workspace a request acts on. Every item query is scoped by
 * it. Until auth lands this trusts an `x-workspace-id` header or a
 * `workspace` cookie and falls back to a shared demo workspace; with auth it
 * must come from the verified session instead.
 */
export const DEMO_WORKSPACE_ID = "demo";

const WORKSPACE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

export function resolveWorkspaceId(request: NextRequest): string {
  const candidate =
    request.headers.get("x-workspace-id") ?? request.cookies.get("workspace")?.value;
  return candidate && WORKSPACE_ID_PATTERN.test(candidate) ? candidate : DEMO_WORKSPACE_ID;
}
