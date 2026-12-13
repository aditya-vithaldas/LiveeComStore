import { GoogleGenAI } from "@google/genai";

import type { PurposeManifest } from "@/purposes";

/**
 * One-shot frame analysis (no voice): the server sends a single camera frame
 * to a Gemini vision model and gets structured items back. This is the
 * LiveSelling flow moved server-side, so the API key never reaches the
 * browser, with a response schema instead of regex-parsing free text.
 */

export type ExtractedItem = {
  title: string;
  category: string;
  confidence: number;
  attributes: Record<string, unknown>;
  /** [ymin, xmin, ymax, xmax] scaled 0–1000. */
  box_2d?: number[];
};

const DEFAULT_SCAN_MODEL = "gemini-2.5-flash";

export async function extractItemsFromFrame(
  purpose: PurposeManifest,
  jpegBase64: string,
): Promise<ExtractedItem[]> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is missing.");

  const ai = new GoogleGenAI({ apiKey });
  const response = await ai.models.generateContent({
    model: process.env.SCAN_MODEL ?? DEFAULT_SCAN_MODEL,
    contents: [
      {
        role: "user",
        parts: [
          { inlineData: { mimeType: "image/jpeg", data: jpegBase64 } },
          {
            text: "List the objects in this photo that matter for your task, most valuable first, at most 10. Skip anything you cannot identify.",
          },
        ],
      },
    ],
    config: {
      systemInstruction: purpose.systemPrompt,
      responseMimeType: "application/json",
      responseJsonSchema: {
        type: "object",
        properties: {
          items: {
            type: "array",
            maxItems: 10,
            items: {
              type: "object",
              properties: {
                title: { type: "string", maxLength: 120 },
                category: { type: "string", maxLength: 60 },
                confidence: { type: "number", minimum: 0, maximum: 1 },
                attributes: purpose.itemAttributesSchema ?? { type: "object" },
                box_2d: {
                  type: "array",
                  items: { type: "integer" },
                  description: "Bounding box [ymin, xmin, ymax, xmax] scaled 0-1000.",
                },
              },
              required: ["title", "category", "confidence"],
            },
          },
        },
        required: ["items"],
      },
      temperature: 0.2,
      maxOutputTokens: 2048,
    },
  });

  const parsed = JSON.parse(response.text ?? '{"items":[]}') as { items?: unknown };
  const items = Array.isArray(parsed.items) ? (parsed.items as ExtractedItem[]) : [];
  return items
    .filter(
      (item) =>
        item &&
        typeof item === "object" &&
        typeof item.title === "string" &&
        item.title.trim() !== "" &&
        typeof item.category === "string" &&
        item.category.trim() !== "",
    )
    .slice(0, 10);
}
