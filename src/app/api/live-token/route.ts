import { GoogleGenAI } from "@google/genai";
import { NextResponse, type NextRequest } from "next/server";

import { DEFAULT_LIVE_MODEL, buildTokenConstraintConfig } from "@/engine/live/config";
import { getPurpose, toAgentSpec } from "@/purposes";
import { RATE_LIMITS, checkRateLimit, checkSameOrigin, internalError } from "@/server/security";

/**
 * Mints a single-use ephemeral token for one purpose. The token is locked to
 * that purpose's prompt and tools, so a browser can't reuse it for anything
 * else. `?purpose=` defaults to the storefront. Only this site's pages may
 * ask, and rate limits cap how fast tokens (and so Gemini spend) go out.
 */
export async function GET(request: NextRequest) {
  const blocked = checkSameOrigin(request) ?? checkRateLimit(request, RATE_LIMITS.liveToken);
  if (blocked) return blocked;

  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    console.error(JSON.stringify({ kind: "error", context: "live-token", error: "GEMINI_API_KEY is missing" }));
    return NextResponse.json(
      { error: "Live sessions aren't configured on this server." },
      { status: 503 },
    );
  }

  const purposeId = request.nextUrl.searchParams.get("purpose");
  const purpose = getPurpose(purposeId);

  if (!purpose) {
    return NextResponse.json({ error: "Unknown purpose." }, { status: 400 });
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { apiVersion: "v1alpha" },
  });

  const now = Date.now();
  let token;
  try {
    token = await ai.authTokens.create({
    config: {
      uses: 1,
      newSessionExpireTime: new Date(now + 5 * 60 * 1000).toISOString(),
      expireTime: new Date(now + 30 * 60 * 1000).toISOString(),
      liveConnectConstraints: {
        model: DEFAULT_LIVE_MODEL,
        config: buildTokenConstraintConfig(toAgentSpec(purpose)),
      },
    },
    });
  } catch (error) {
    return internalError("live-token", error, "Couldn't start a live session. Try again.", 502);
  }

  return NextResponse.json({
    token: token.name,
    model: DEFAULT_LIVE_MODEL,
    purpose: purpose.id,
  });
}
