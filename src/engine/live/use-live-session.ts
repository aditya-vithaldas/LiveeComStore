"use client";

import {
  GoogleGenAI,
  type FunctionCall,
  type LiveConnectConfig,
  type LiveServerMessage,
  type Session,
} from "@google/genai";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  INPUT_SAMPLE_RATE,
  OUTPUT_SAMPLE_RATE,
  decodePcmBase64,
  encodeFloat32ToPcmBase64,
} from "@/lib/audio-utils";
import { createMicCaptureNode } from "@/lib/audio-worklet";
import {
  formatLiveSessionCloseReason,
  isLiveSessionSocketOpen,
} from "@/lib/live-session";

/**
 * Purpose-agnostic Gemini Live session.
 *
 * Owns only transport: ephemeral token, mic capture, optional camera frames,
 * audio playback and tool-call plumbing. What the agent says and does comes
 * from the purpose (prompt + tools) passed in by the caller.
 */

export type LiveSessionStatus =
  | "idle"
  | "connecting"
  | "listening"
  | "thinking"
  | "speaking"
  | "error";

export type LiveToolCallHandler = (
  call: FunctionCall,
) => Promise<Record<string, unknown>> | Record<string, unknown>;

export type LiveSessionEvent = {
  at: number;
  type: string;
  detail?: unknown;
};

export type UseLiveSessionOptions = {
  /** Purpose id, forwarded to the token route so the token is scoped to it. */
  purposeId: string;
  /** Builds the connect config for this purpose (optionally resuming). */
  buildConfig: (resumptionHandle?: string) => LiveConnectConfig;
  /** Executes a tool call and returns the JSON response for the model. */
  onToolCall: LiveToolCallHandler;
  /** Camera frames per second when video is attached. Defaults to 1. */
  videoFps?: number;
  /** Longest edge of each frame sent to the model, in px. Defaults to 768. */
  videoMaxEdge?: number;
  onEvent?: (event: LiveSessionEvent) => void;
};

type TokenResponse = { token?: string; model?: string; error?: string };

export function useLiveSession(options: UseLiveSessionOptions) {
  const optionsRef = useRef(options);
  useEffect(() => {
    optionsRef.current = options;
  });

  const [status, setStatus] = useState<LiveSessionStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [userCaption, setUserCaption] = useState("");
  const [agentCaption, setAgentCaption] = useState("");

  const sessionRef = useRef<Session | null>(null);
  const writableRef = useRef(false);
  const stoppingRef = useRef(false);
  const resumptionHandleRef = useRef<string | undefined>(undefined);

  const micStreamRef = useRef<MediaStream | null>(null);
  const inputContextRef = useRef<AudioContext | null>(null);
  const outputContextRef = useRef<AudioContext | null>(null);
  const micNodesRef = useRef<{ disconnect: () => void } | null>(null);
  const playbackCursorRef = useRef(0);
  const playbackSourcesRef = useRef(new Set<AudioBufferSourceNode>());

  const videoTimerRef = useRef<number | null>(null);
  const frameCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const emit = useCallback((type: string, detail?: unknown) => {
    optionsRef.current.onEvent?.({ at: Date.now(), type, detail });
  }, []);

  const canSend = () =>
    Boolean(sessionRef.current) &&
    writableRef.current &&
    isLiveSessionSocketOpen(sessionRef.current);

  const stopPlayback = () => {
    for (const source of playbackSourcesRef.current) {
      try {
        source.stop();
      } catch {}
    }
    playbackSourcesRef.current.clear();
    playbackCursorRef.current = outputContextRef.current?.currentTime ?? 0;
  };

  const playAudioChunk = (base64: string) => {
    const context = outputContextRef.current;
    if (!context) return;

    const samples = decodePcmBase64(base64);
    const buffer = context.createBuffer(1, samples.length, OUTPUT_SAMPLE_RATE);
    buffer.copyToChannel(samples, 0);

    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);

    const startAt = Math.max(playbackCursorRef.current, context.currentTime + 0.03);
    source.start(startAt);
    playbackCursorRef.current = startAt + buffer.duration;
    playbackSourcesRef.current.add(source);
    source.onended = () => playbackSourcesRef.current.delete(source);
  };

  const detachVideo = useCallback(() => {
    if (videoTimerRef.current) {
      window.clearInterval(videoTimerRef.current);
      videoTimerRef.current = null;
    }
  }, []);

  const stop = useCallback(
    async (reason?: string, nextStatus: LiveSessionStatus = "idle") => {
      stoppingRef.current = true;
      writableRef.current = false;
      detachVideo();
      stopPlayback();

      micNodesRef.current?.disconnect();
      micNodesRef.current = null;
      micStreamRef.current?.getTracks().forEach((track) => track.stop());
      micStreamRef.current = null;

      await inputContextRef.current?.close().catch(() => undefined);
      inputContextRef.current = null;
      await outputContextRef.current?.close().catch(() => undefined);
      outputContextRef.current = null;

      try {
        sessionRef.current?.close();
      } catch {}
      sessionRef.current = null;

      setStatus(nextStatus);
      if (reason && nextStatus === "error") setError(reason);
      emit("session.stopped", reason);
      window.setTimeout(() => {
        stoppingRef.current = false;
      }, 200);
    },
    [detachVideo, emit],
  );

  const handleMessage = async (message: LiveServerMessage) => {
    if (message.sessionResumptionUpdate?.newHandle) {
      resumptionHandleRef.current = message.sessionResumptionUpdate.newHandle;
    }

    if (message.setupComplete) {
      setStatus("listening");
      emit("session.ready");
    }

    const calls = message.toolCall?.functionCalls ?? [];
    if (calls.length) {
      setStatus("thinking");
      emit("tool.call", calls.map((call) => call.name));

      const functionResponses = await Promise.all(
        calls.map(async (call) => {
          let response: Record<string, unknown>;
          try {
            response = await optionsRef.current.onToolCall(call);
          } catch (toolError) {
            response = {
              error:
                toolError instanceof Error ? toolError.message : "Tool failed.",
            };
          }
          return { id: call.id, name: call.name, response };
        }),
      );

      if (canSend()) {
        try {
          sessionRef.current?.sendToolResponse({ functionResponses });
          emit("tool.response", functionResponses.map((r) => r.name));
        } catch {}
      }
    }

    const content = message.serverContent;
    if (!content) return;

    if (content.inputTranscription?.text) {
      setUserCaption(content.inputTranscription.text);
      setStatus("listening");
    }
    if (content.outputTranscription?.text) {
      setAgentCaption((previous) => previous + content.outputTranscription!.text);
      setStatus("speaking");
    }
    if (content.interrupted) {
      stopPlayback();
      setStatus("listening");
    }
    for (const part of content.modelTurn?.parts ?? []) {
      if (part.inlineData?.data) playAudioChunk(part.inlineData.data);
    }
    if (content.turnComplete || content.waitingForInput) {
      setAgentCaption("");
      setStatus((current) => (current === "error" ? current : "listening"));
    }
  };

  const handleMessageRef = useRef(handleMessage);
  useEffect(() => {
    handleMessageRef.current = handleMessage;
  });

  const start = useCallback(async () => {
    if (sessionRef.current) return;

    setError(null);
    setStatus("connecting");
    emit("session.start");

    try {
      const { purposeId, buildConfig } = optionsRef.current;
      const tokenResponse = await fetch(
        `/api/live-token?purpose=${encodeURIComponent(purposeId)}`,
      );
      const token = (await tokenResponse.json()) as TokenResponse;
      if (!tokenResponse.ok || !token.token || !token.model) {
        throw new Error(token.error ?? "Unable to mint an ephemeral token.");
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          window.isSecureContext
            ? "Microphone access is not available in this browser."
            : "Microphone access requires https or localhost.",
        );
      }

      const micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      micStreamRef.current = micStream;

      outputContextRef.current = new AudioContext();
      await outputContextRef.current.resume();
      const inputContext = new AudioContext();
      inputContextRef.current = inputContext;
      await inputContext.resume();

      const ai = new GoogleGenAI({
        apiKey: token.token,
        httpOptions: { apiVersion: "v1alpha" },
      });

      const session = await ai.live.connect({
        model: token.model,
        config: buildConfig(resumptionHandleRef.current),
        callbacks: {
          onopen: () => {
            writableRef.current = true;
          },
          onmessage: (message) => {
            void handleMessageRef.current(message);
          },
          onerror: (event) => {
            const text =
              "message" in event && typeof event.message === "string"
                ? event.message
                : "Realtime session error.";
            void stop(text, "error");
          },
          onclose: (event) => {
            if (stoppingRef.current) return;
            void stop(formatLiveSessionCloseReason(event), "error");
          },
        },
      });

      sessionRef.current = session;
      writableRef.current = isLiveSessionSocketOpen(session);

      const { source, processor, silentGain } = await createMicCaptureNode(
        inputContext,
        micStream,
        (chunk) => {
          if (!canSend()) return;
          try {
            sessionRef.current?.sendRealtimeInput({
              audio: {
                data: encodeFloat32ToPcmBase64(
                  chunk,
                  inputContext.sampleRate || INPUT_SAMPLE_RATE,
                ),
                mimeType: `audio/pcm;rate=${INPUT_SAMPLE_RATE}`,
              },
            });
          } catch {}
        },
      );

      micNodesRef.current = {
        disconnect: () => {
          processor.port.onmessage = null;
          processor.disconnect();
          source.disconnect();
          silentGain.disconnect();
        },
      };
    } catch (startError) {
      const text =
        startError instanceof Error ? startError.message : "Failed to start session.";
      await stop(text, "error");
    }
  }, [emit, stop]);

  /** Capture a JPEG frame from a <video>, scaled so its longest edge fits. */
  const captureFrame = useCallback((video: HTMLVideoElement, maxEdgeOverride?: number) => {
    if (!video.videoWidth || !video.videoHeight) return null;
    const maxEdge = maxEdgeOverride ?? optionsRef.current.videoMaxEdge ?? 768;
    const scale = Math.min(1, maxEdge / Math.max(video.videoWidth, video.videoHeight));

    const canvas = frameCanvasRef.current ?? document.createElement("canvas");
    frameCanvasRef.current = canvas;
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);

    const dataUrl = canvas.toDataURL("image/jpeg", 0.8);
    return dataUrl.slice(dataUrl.indexOf(",") + 1);
  }, []);

  /** Stream frames from a camera <video> into the session. */
  const attachVideo = useCallback(
    (video: HTMLVideoElement) => {
      detachVideo();
      const fps = optionsRef.current.videoFps ?? 1;
      videoTimerRef.current = window.setInterval(() => {
        if (!canSend()) return;
        const data = captureFrame(video);
        if (!data) return;
        try {
          sessionRef.current?.sendRealtimeInput({
            video: { data, mimeType: "image/jpeg" },
          });
        } catch {}
      }, Math.max(250, Math.round(1000 / fps)));
    },
    [captureFrame, detachVideo],
  );

  /** Send a typed message into the session (e.g. a nudge from a button). */
  const sendText = useCallback((text: string) => {
    if (!canSend()) return;
    try {
      sessionRef.current?.sendRealtimeInput({ text });
    } catch {}
  }, []);

  useEffect(() => {
    return () => {
      void stop();
    };
  }, [stop]);

  return {
    status,
    error,
    userCaption,
    agentCaption,
    isActive: status !== "idle" && status !== "error",
    start,
    stop,
    attachVideo,
    detachVideo,
    captureFrame,
    sendText,
  };
}
