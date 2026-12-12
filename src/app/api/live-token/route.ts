import { GoogleGenAI } from "@google/genai";
import { NextResponse, type NextRequest } from "next/server";

import { DEFAULT_LIVE_MODEL, buildTokenConstraintConfig } from "@/engine/live/config";
import { getPurpose, toAgentSpec } from "@/purposes";

/**
 * Mints a single-use ephemeral token for one purpose. The token is locked to
 * that purpose's prompt and tools, so a browser can't reuse it for anything
 * else. `?purpose=` defaults to the storefront.
 */
export async function GET(request: NextRequest) {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          "GEMINI_API_KEY is missing. Set it in your environment before starting the session.",
      },
      { status: 500 },
    );
  }

  const purposeId = request.nextUrl.searchParams.get("purpose");
  const purpose = getPurpose(purposeId);

  if (!purpose) {
    return NextResponse.json({ error: `Unknown purpose "${purposeId}".` }, { status: 400 });
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { apiVersion: "v1alpha" },
  });

  const now = Date.now();
  const token = await ai.authTokens.create({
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

  return NextResponse.json({
    token: token.name,
    model: DEFAULT_LIVE_MODEL,
    purpose: purpose.id,
  });
}
