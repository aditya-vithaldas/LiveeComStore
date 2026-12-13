import { createHash } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import { WORKSPACE_COOKIE, isWorkspaceToken } from "@/lib/workspace-cookie";

/**
 * Resolves the workspace a request acts on. Every item query is scoped by it.
 *
 * Until real sign-in lands, each browser gets its own private workspace:
 * proxy.ts sets an HttpOnly cookie holding 256 random bits, and the workspace
 * id is a hash of it. Only the hash is stored or logged, so data files, logs
 * and photo paths never reveal the token. There is no shared fallback: a
 * request without a valid cookie gets no workspace. With auth, derive the id
 * from the verified session instead.
 */
export function workspaceIdFromToken(token: string) {
  return `w_${createHash("sha256").update(token).digest("hex").slice(0, 40)}`;
}

export function resolveWorkspaceId(request: NextRequest): string | null {
  const token = request.cookies.get(WORKSPACE_COOKIE)?.value;
  return isWorkspaceToken(token) ? workspaceIdFromToken(token) : null;
}

/** Workspace id, or a 401 response telling the browser to reload. */
export function requireWorkspace(
  request: NextRequest,
): { ok: true; value: string } | { ok: false; response: NextResponse } {
  const workspaceId = resolveWorkspaceId(request);
  return workspaceId
    ? { ok: true, value: workspaceId }
    : {
        ok: false,
        response: NextResponse.json(
          { error: "No workspace session. Reload the page and try again." },
          { status: 401 },
        ),
      };
}
