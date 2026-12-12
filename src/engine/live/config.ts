import {
  ActivityHandling,
  Modality,
  ThinkingLevel,
  TurnCoverage,
  type FunctionDeclaration,
  type LiveConnectConfig,
} from "@google/genai";

/**
 * Purpose-agnostic Gemini Live configuration.
 *
 * Every purpose (shop, sell, inventory, ...) supplies its own prompt and tool
 * declarations; everything else about the realtime session is shared here so
 * the browser config and the server-side token constraints never drift apart.
 */

export const DEFAULT_LIVE_MODEL = "gemini-3.1-flash-live-preview";

export type LiveAgentSpec = {
  systemPrompt: string;
  functionDeclarations: FunctionDeclaration[];
  voiceName?: string;
  temperature?: number;
  maxOutputTokens?: number;
};

export function buildBaseLiveConfig(spec: LiveAgentSpec): LiveConnectConfig {
  return {
    responseModalities: [Modality.AUDIO],
    systemInstruction: {
      role: "system",
      parts: [{ text: spec.systemPrompt }],
    },
    tools: [{ functionDeclarations: spec.functionDeclarations }],
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    realtimeInputConfig: {
      activityHandling: ActivityHandling.START_OF_ACTIVITY_INTERRUPTS,
      turnCoverage: TurnCoverage.TURN_INCLUDES_ONLY_ACTIVITY,
    },
    speechConfig: {
      voiceConfig: {
        prebuiltVoiceConfig: {
          voiceName: spec.voiceName ?? "Kore",
        },
      },
    },
    thinkingConfig: {
      thinkingLevel: ThinkingLevel.LOW,
    },
    temperature: spec.temperature ?? 0.3,
    maxOutputTokens: spec.maxOutputTokens ?? 256,
  };
}

/** Config the browser sends when it opens (or resumes) a session. */
export function buildClientLiveConfig(
  spec: LiveAgentSpec,
  resumptionHandle?: string,
): LiveConnectConfig {
  return {
    ...buildBaseLiveConfig(spec),
    sessionResumption: resumptionHandle ? { handle: resumptionHandle } : {},
    contextWindowCompression: {
      triggerTokens: "22000",
      slidingWindow: {
        targetTokens: "11000",
      },
    },
  };
}

/** Config the server bakes into an ephemeral token so it can't be repurposed. */
export function buildTokenConstraintConfig(spec: LiveAgentSpec): LiveConnectConfig {
  return {
    ...buildBaseLiveConfig(spec),
    sessionResumption: {},
  };
}
