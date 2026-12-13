import { NextResponse, type NextRequest } from "next/server";

import {
  WORKSPACE_COOKIE,
  WORKSPACE_COOKIE_MAX_AGE,
  isWorkspaceToken,
  mintWorkspaceToken,
} from "@/lib/workspace-cookie";

/** Largest request body accepted anywhere (a camera frame plus JSON). */
const MAX_BODY_BYTES = 4 * 1024 * 1024;

/**
 * Gives every browser its own private workspace cookie and turns away
 * oversized bodies early. Security checks that matter also run inside each
 * route handler, so nothing depends on this proxy alone.
 */
export function proxy(request: NextRequest) {
  const declared = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "Request body is too large." }, { status: 413 });
  }

  if (isWorkspaceToken(request.cookies.get(WORKSPACE_COOKIE)?.value)) {
    return NextResponse.next();
  }

  const token = mintWorkspaceToken();
  // Forward the new cookie to this request's handler as well as the browser.
  request.cookies.set(WORKSPACE_COOKIE, token);
  const response = NextResponse.next({ request: { headers: request.headers } });
  const secure =
    request.nextUrl.protocol === "https:" ||
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() === "https";
  response.cookies.set(WORKSPACE_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: WORKSPACE_COOKIE_MAX_AGE,
  });
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
