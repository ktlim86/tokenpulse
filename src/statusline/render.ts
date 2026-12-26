import { access } from "node:fs/promises";
import type { Client } from "@libsql/client";
import { liveSubagentCount } from "../runs/subagents.js";

export type StatusLineMetrics = {
  input: number;
  output: number;
  reasoning: number;
  live_subagents: number;
};

export type StatusLineStdin = {
  malformed: boolean;
};

/** Short marker printed when the metrics database cannot be read. */
export const UNAVAILABLE_STATUS_LINE = "tokenpulse unavailable";

/** Render one metrics-only status line for Grok Build and Claude Code. */
export function renderStatusLine(metrics: StatusLineMetrics): string {
  return [
    `input=${String(metrics.input)}`,
    `output=${String(metrics.output)}`,
    `reasoning=${String(metrics.reasoning)}`,
    `live_subagents=${String(metrics.live_subagents)}`,
  ].join(" ");
}

/** Return true when the SQLite metrics file already exists. */
export async function statusLineDatabaseExists(sqlitePath: string): Promise<boolean> {
  try {
    await access(sqlitePath);
    return true;
  } catch {
    return false;
  }
}

/** Read stored status-line totals after ingest has already written them. */
export async function readStatusLineMetrics(
  client: Client,
): Promise<StatusLineMetrics> {
  const result = await client.execute(
    `SELECT COALESCE(SUM(input_tokens), 0) AS input_tokens,
            COALESCE(SUM(output_tokens), 0) AS output_tokens,
            COALESCE(SUM(reasoning_tokens), 0) AS reasoning_tokens
     FROM token_usage`,
  );
  return {
    input: asCount(result.rows[0]?.["input_tokens"]),
    output: asCount(result.rows[0]?.["output_tokens"]),
    reasoning: asCount(result.rows[0]?.["reasoning_tokens"]),
    live_subagents: await liveSubagentCount(client),
  };
}

function asCount(value: unknown): number {
  return typeof value === "number" ? value : Number(value ?? 0);
}

/** Parse status-line stdin without keeping prompt or message fields. */
export function parseStatusLineStdin(stdin: string): StatusLineStdin {
  const trimmed = stdin.trim();
  if (trimmed.length === 0) {
    return { malformed: false };
  }
  try {
    JSON.parse(trimmed);
    return { malformed: false };
  } catch {
    return { malformed: true };
  }
}
