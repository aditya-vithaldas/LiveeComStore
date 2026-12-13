/**
 * The per-browser workspace cookie. Shared by proxy.ts (which mints it) and
 * the server (which hashes it into a workspace id). No Node-only imports, so
 * the proxy can use it on any runtime.
 */
export const WORKSPACE_COOKIE = "workspace_session";

/** 32 random bytes, base64url without padding. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function isWorkspaceToken(value: string | undefined | null): value is string {
  return typeof value === "string" && TOKEN_PATTERN.test(value);
}

export function mintWorkspaceToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** One year; the workspace is the only key to the items in it. */
export const WORKSPACE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
