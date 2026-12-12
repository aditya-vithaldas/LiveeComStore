import { promises as fs } from "node:fs";
import path from "node:path";

export type ToolAuditRecord = {
  at: string;
  workspaceId: string;
  purposeId: string;
  sessionId: string | null;
  tool: string;
  ok: boolean;
  durationMs: number;
  error?: string;
  args: unknown;
};

/**
 * One structured line per tool call. Stdout JSON is picked up by Cloud
 * Logging in production; locally it is also appended to .data/tool-calls.jsonl
 * so sessions can be replayed when tuning prompts.
 */
export async function auditToolCall(record: ToolAuditRecord) {
  console.log(JSON.stringify({ kind: "tool-call", ...record }));

  if (process.env.NODE_ENV === "production") return;
  try {
    const dataDir = process.env.DATA_DIR ?? path.join(process.cwd(), ".data");
    await fs.mkdir(dataDir, { recursive: true });
    await fs.appendFile(path.join(dataDir, "tool-calls.jsonl"), `${JSON.stringify(record)}\n`);
  } catch {}
}
