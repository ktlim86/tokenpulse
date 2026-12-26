import { homedir } from "node:os";
import { join } from "node:path";
import type { Client } from "@libsql/client";
import { loadConfig, type RuntimeConfig } from "../config/load.js";
import { DashboardBindError, startDashboardServer } from "../dashboard/server.js";
import { startMcpStdio } from "../mcp/server.js";
import { openStorage } from "../storage/client.js";

export type RuntimeCliOptions = {
  cwd?: string;
  homeDir?: string;
  env?: NodeJS.ProcessEnv;
  holdOpen?: boolean;
  io: {
    stdout: { write(chunk: string): void };
    stderr: { write(chunk: string): void };
  };
};

/** Open configured SQLite or Turso storage for a CLI surface. */
export async function openCliClient(
  options: RuntimeCliOptions,
): Promise<{ config: RuntimeConfig; client: Client }> {
  const config = await loadConfig({
    cwd: options.cwd ?? process.cwd(),
    homeDir: options.homeDir ?? homedir(),
    env: options.env ?? process.env,
  });
  const homeDir = options.homeDir ?? homedir();
  const client = await openStorage({
    sqlitePath: expandHome(config.storage.sqlite_path, homeDir),
    tursoEnabled: config.storage.turso_enabled,
    ...(config.storage.db_url === undefined ? {} : { dbUrl: config.storage.db_url }),
    ...(config.storage.db_auth_token === undefined
      ? {}
      : { authToken: config.storage.db_auth_token }),
  });
  return { config, client };
}

/** Start the loopback dashboard or return a bind or address error. */
export async function runServe(options: RuntimeCliOptions): Promise<number> {
  const opened = await openCliClient(options);
  try {
    const server = await startDashboardServer({
      host: opened.config.dashboard.host,
      port: opened.config.dashboard.port,
      client: opened.client,
    });
    options.io.stdout.write(`http://${server.host}:${String(server.port)}\n`);
    await maybeHold(options);
    await server.close();
    opened.client.close();
    return 0;
  } catch (error) {
    opened.client.close();
    return serveError(options, error);
  }
}

/** Start the metrics-only MCP server on stdio. */
export async function runMcp(options: RuntimeCliOptions): Promise<number> {
  const opened = await openCliClient(options);
  if (options.holdOpen === false) {
    opened.client.close();
    return 0;
  }
  await startMcpStdio(opened.client);
  await holdUntilStdinEnds();
  opened.client.close();
  return 0;
}

async function maybeHold(options: RuntimeCliOptions): Promise<void> {
  if (options.holdOpen === false) {
    return;
  }
  await holdUntilSignal();
}

function serveError(options: RuntimeCliOptions, error: unknown): number {
  if (error instanceof DashboardBindError) {
    options.io.stderr.write("invalid_bind_host\n");
    return 2;
  }
  if (isAddrInUse(error)) {
    options.io.stderr.write("address_in_use\n");
    return 2;
  }
  throw error;
}

function isAddrInUse(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "EADDRINUSE"
  );
}

function holdUntilSignal(): Promise<void> {
  return new Promise((resolve) => {
    const stop = (): void => {
      resolve();
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  });
}

function holdUntilStdinEnds(): Promise<void> {
  return new Promise((resolve) => {
    process.stdin.once("end", resolve);
    process.stdin.once("close", resolve);
  });
}

function expandHome(sqlitePath: string, homeDir: string): string {
  if (sqlitePath.startsWith("~/")) {
    return join(homeDir, sqlitePath.slice(2));
  }
  return sqlitePath;
}
