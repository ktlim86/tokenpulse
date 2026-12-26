#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Client } from "@libsql/client";
import { claudeCodeAdapter } from "../adapters/claude_code.js";
import { grokBuildAdapter } from "../adapters/grok_build.js";
import { createRegistry, UnknownAdapterError } from "../adapters/registry.js";
import type { AdapterId, AgentAdapter, NormalizedEvent } from "../adapters/types.js";
import { loadConfig, type RuntimeConfig } from "../config/load.js";
import { applyEvents } from "../ingest/apply.js";
import { ingestDedupedHooks, sightingFromHook } from "../ingest/dedup.js";
import { formatFailureLog, ingestJsonl } from "../ingest/failures.js";
import {
  UNAVAILABLE_STATUS_LINE,
  parseStatusLineStdin,
  readStatusLineMetrics,
  renderStatusLine,
  statusLineDatabaseExists,
} from "../statusline/render.js";
import { openCliClient, runMcp, runServe } from "./runtime.js";

export type CliIo = {
  stdin: string;
  stdout: { write(chunk: string): void };
  stderr: { write(chunk: string): void };
};

export type CliOptions = {
  cwd?: string;
  homeDir?: string;
  env?: NodeJS.ProcessEnv;
  holdOpen?: boolean;
  io: CliIo;
};

const HELP = `tokenpulse ingest --adapter <id>
tokenpulse status [--session <id>]
tokenpulse status-line
tokenpulse statusLine
tokenpulse serve
tokenpulse mcp
tokenpulse hook --adapter <id>
`;

const registry = createRegistry([grokBuildAdapter, claudeCodeAdapter]);
const stdinCommands = new Set(["ingest", "hook", "status-line", "statusLine"]);

/** Return whether this CLI command consumes process stdin before dispatch. */
export function commandReadsStdin(argv: string[]): boolean {
  const command = argv[0] ?? "--help";
  return stdinCommands.has(command);
}

/** Return whether argv[1] is this module, including an npm bin symlink. */
export function isProcessEntry(entry: string): boolean {
  if (import.meta.url === pathToFileURL(entry).href) {
    return true;
  }
  try {
    return import.meta.url === pathToFileURL(realpathSync(entry)).href;
  } catch {
    return false;
  }
}

/** Run one TokenPulse CLI command and return a process exit code. */
export async function runCli(argv: string[], options: CliOptions): Promise<number> {
  const command = argv[0] ?? "--help";
  if (command === "--help" || command === "help") {
    options.io.stdout.write(HELP);
    return 0;
  }
  try {
    return await dispatch(command, argv.slice(1), options);
  } catch (error) {
    return fail(options.io, error, command === "hook");
  }
}

async function dispatch(
  command: string,
  args: string[],
  options: CliOptions,
): Promise<number> {
  if (command === "serve") {
    return runServe(options);
  }
  if (command === "mcp") {
    return runMcp(options);
  }
  if (command === "status-line" || command === "statusLine") {
    return writeStatusLine(options);
  }
  const opened = await openCliClient(options);
  try {
    return await runStorageCommand(
      command,
      args,
      options,
      opened.config,
      opened.client,
    );
  } finally {
    opened.client.close();
  }
}

async function runStorageCommand(
  command: string,
  args: string[],
  options: CliOptions,
  config: RuntimeConfig,
  client: Client,
): Promise<number> {
  if (command === "status") {
    return writeStatus(client, options.io);
  }
  if (command === "ingest" || command === "hook") {
    return runIngest(command, args, options, config, client);
  }
  options.io.stderr.write("unknown_command\n");
  return 2;
}

async function runIngest(
  command: string,
  args: string[],
  options: CliOptions,
  config: RuntimeConfig,
  client: Client,
): Promise<number> {
  const adapter = registry.getAdapter(readFlag(args, "--adapter") ?? "");
  const counts = await ingestStdin(client, adapter, options.io.stdin, config);
  if (command === "hook") {
    return 0;
  }
  options.io.stdout.write(`${JSON.stringify(counts)}\n`);
  return counts.error === undefined ? 0 : 2;
}

async function ingestStdin(
  client: Client,
  adapter: AgentAdapter,
  stdin: string,
  config: RuntimeConfig,
): Promise<{ accepted: number; deduped: number; rejected: number; error?: string }> {
  const trimmed = stdin.trim();
  if (trimmed.length === 0) {
    return { accepted: 0, deduped: 0, rejected: 1 };
  }
  const hookCounts = await tryHookDedup(client, adapter.id, trimmed, config);
  if (hookCounts !== undefined) {
    return hookCounts;
  }
  if (trimmed.includes("\n")) {
    const result = await ingestJsonl(
      client,
      adapter,
      trimmed,
      config.ingest.jsonl_max_line_bytes,
    );
    return { accepted: result.accepted, deduped: 0, rejected: result.rejected };
  }
  return ingestOnePayload(client, adapter, trimmed);
}

async function tryHookDedup(
  client: Client,
  adapterId: AdapterId,
  stdin: string,
  config: RuntimeConfig,
): Promise<
  { accepted: number; deduped: number; rejected: number; error?: string } | undefined
> {
  const payload = parseObject(stdin);
  if (payload === undefined || !isToolHook(payload)) {
    return undefined;
  }
  const result = await ingestDedupedHooks(
    client,
    [sightingFromHook(adapterId, payload)],
    config.ingest.dedup_window_ms,
  );
  return {
    accepted: result.accepted,
    deduped: result.deduped,
    rejected: result.rejected,
    ...(result.error === undefined ? {} : { error: result.error }),
  };
}

async function ingestOnePayload(
  client: Client,
  adapter: AgentAdapter,
  stdin: string,
): Promise<{ accepted: number; deduped: number; rejected: number; error?: string }> {
  const payload = parseJson(stdin);
  if (payload === undefined) {
    return { accepted: 0, deduped: 0, rejected: 1 };
  }
  const events = collectEvents(adapter, payload, stdin);
  if (events.length === 0) {
    return { accepted: 0, deduped: 0, rejected: 1 };
  }
  const applied = await applyEvents(client, events);
  return {
    accepted: applied.accepted,
    deduped: 0,
    rejected: applied.rejected,
    ...(applied.error === undefined ? {} : { error: applied.error }),
  };
}

function collectEvents(
  adapter: AgentAdapter,
  payload: unknown,
  line: string,
): NormalizedEvent[] {
  const otel = adapter.parseOtel(payload);
  if (otel.length > 0) {
    return otel;
  }
  const hook = adapter.parseHook(payload);
  return hook.length > 0 ? hook : adapter.parseTranscriptLine(line);
}

async function writeStatus(client: Client, io: CliIo): Promise<number> {
  io.stdout.write(`${renderStatusLine(await readStatusLineMetrics(client))}\n`);
  return 0;
}

async function writeStatusLine(options: CliOptions): Promise<number> {
  parseStatusLineStdin(options.io.stdin);
  try {
    options.io.stdout.write(`${await readStoredStatusLine(options)}\n`);
    return 0;
  } catch {
    options.io.stdout.write(`${UNAVAILABLE_STATUS_LINE}\n`);
    return 0;
  }
}

async function readStoredStatusLine(options: CliOptions): Promise<string> {
  const config = await loadCliConfig(options);
  const homeDir = options.homeDir ?? homedir();
  const sqlitePath = expandHome(config.storage.sqlite_path, homeDir);
  if (!(await statusLineDatabaseExists(sqlitePath))) {
    return UNAVAILABLE_STATUS_LINE;
  }
  const opened = await openCliClient({ ...options, homeDir });
  try {
    return renderStatusLine(await readStatusLineMetrics(opened.client));
  } finally {
    opened.client.close();
  }
}

async function loadCliConfig(options: CliOptions): Promise<RuntimeConfig> {
  return loadConfig({
    cwd: options.cwd ?? process.cwd(),
    homeDir: options.homeDir ?? homedir(),
    env: options.env ?? process.env,
  });
}

function fail(io: CliIo, error: unknown, hookMode: boolean): number {
  const message =
    error instanceof UnknownAdapterError
      ? error.message
      : error instanceof Error
        ? error.message
        : "cli_error";
  io.stderr.write(
    `${formatFailureLog({ code: message.split(":")[0] ?? "cli_error" })}\n`,
  );
  if (hookMode) {
    return 0;
  }
  return 2;
}

function readFlag(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index < 0) {
    return undefined;
  }
  return args[index + 1];
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function parseObject(text: string): Record<string, unknown> | undefined {
  const value = parseJson(text);
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

function isToolHook(payload: Record<string, unknown>): boolean {
  const name = payload["hook_event_name"] ?? payload["hookEventName"];
  return name === "PostToolUse" || name === "post_tool_use";
}

function stdinChunk(chunk: unknown): Buffer {
  if (typeof chunk === "string") {
    return Buffer.from(chunk);
  }
  if (chunk instanceof Uint8Array) {
    return Buffer.from(chunk);
  }
  return Buffer.alloc(0);
}

function expandHome(sqlitePath: string, homeDir: string): string {
  if (sqlitePath.startsWith("~/")) {
    return join(homeDir, sqlitePath.slice(2));
  }
  return sqlitePath;
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(stdinChunk(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

const entry = process.argv[1];
if (entry !== undefined && isProcessEntry(entry)) {
  const argv = process.argv.slice(2);
  const stdin = commandReadsStdin(argv) ? await readStdin() : "";
  const code = await runCli(argv, {
    io: { stdin, stdout: process.stdout, stderr: process.stderr },
  });
  process.exit(code);
}
