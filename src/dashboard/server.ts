import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Client } from "@libsql/client";
import { readMetricsSnapshot, type MetricsSnapshot } from "./snapshot.js";
import { renderDashboardPage } from "./ui/page.js";

export const LOOPBACK_HOST = "127.0.0.1";

const ASSET_ROOT = fileURLToPath(new URL("./ui/assets", import.meta.url));
const EVENT_REFRESH_MS = 1000;
const DASHBOARD_ASSETS: Record<string, { file: string; type: string }> = {
  "/assets/dashboard.css": {
    file: "dashboard.css",
    type: "text/css; charset=utf-8",
  },
  "/assets/dashboard.js": {
    file: "dashboard.js",
    type: "text/javascript; charset=utf-8",
  },
};

export class DashboardBindError extends Error {
  readonly code = "invalid_bind_host";

  constructor(host: string) {
    super(`dashboard host must be ${LOOPBACK_HOST}, got ${host}`);
    this.name = "DashboardBindError";
  }
}

export type SnapshotReader = () => Promise<MetricsSnapshot>;

export type DashboardServerOptions = {
  host: string;
  port: number;
  client: Client;
  now?: () => string;
  readSnapshot?: SnapshotReader;
};

export type DashboardServer = {
  host: string;
  port: number;
  close: () => Promise<void>;
};

/** Reject any dashboard bind host other than IPv4 loopback. */
export function assertLoopbackHost(host: string): void {
  if (host !== LOOPBACK_HOST) {
    throw new DashboardBindError(host);
  }
}

/** Start the metrics-only dashboard HTTP and SSE server on loopback. */
export async function startDashboardServer(
  options: DashboardServerOptions,
): Promise<DashboardServer> {
  assertLoopbackHost(options.host);
  const readSnapshot = options.readSnapshot ?? defaultReader(options);
  const server = createServer((request, response) => {
    void handleRequest(request, response, readSnapshot);
  });
  await listenLoopback(server, options.port);
  const address = server.address() as AddressInfo;
  return {
    host: LOOPBACK_HOST,
    port: address.port,
    close: () => closeServer(server),
  };
}

function defaultReader(options: DashboardServerOptions): SnapshotReader {
  const now = options.now ?? (() => new Date().toISOString());
  return () => readMetricsSnapshot(options.client, now());
}

async function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
  readSnapshot: SnapshotReader,
): Promise<void> {
  if (request.method !== "GET") {
    writeJson(response, 405, { error: "method_not_allowed" });
    return;
  }
  await routeGet(request, response, readSnapshot);
}

async function routeGet(
  request: IncomingMessage,
  response: ServerResponse,
  readSnapshot: SnapshotReader,
): Promise<void> {
  const path = requestPath(request);
  if (path === "/") {
    await writeDashboardPage(response, readSnapshot);
    return;
  }
  if (path === "/favicon.ico") {
    response.writeHead(204);
    response.end();
    return;
  }
  if (path === "/api/snapshot") {
    await writeSnapshot(response, readSnapshot);
    return;
  }
  if (path === "/api/events") {
    await writeEvents(request, response, readSnapshot);
    return;
  }
  if (await writeDashboardAsset(path, response)) {
    return;
  }
  writeJson(response, 404, { error: "not_found" });
}

function requestPath(request: IncomingMessage): string {
  const raw = request.url ?? "/";
  const query = raw.indexOf("?");
  return query === -1 ? raw : raw.slice(0, query);
}

async function writeDashboardPage(
  response: ServerResponse,
  readSnapshot: SnapshotReader,
): Promise<void> {
  try {
    await readSnapshot();
    writeHtml(response, renderDashboardPage());
  } catch {
    writeJson(response, 500, { error: "snapshot_failed" });
  }
}

async function writeDashboardAsset(
  path: string,
  response: ServerResponse,
): Promise<boolean> {
  const asset = DASHBOARD_ASSETS[path];
  if (asset === undefined) {
    return false;
  }
  const body = await readFile(join(ASSET_ROOT, asset.file));
  response.writeHead(200, {
    "Content-Type": asset.type,
    "Content-Length": body.byteLength,
    "Cache-Control": "no-store",
  });
  response.end(body);
  return true;
}

async function writeSnapshot(
  response: ServerResponse,
  readSnapshot: SnapshotReader,
): Promise<void> {
  try {
    writeJson(response, 200, await readSnapshot());
  } catch {
    writeJson(response, 500, { error: "snapshot_failed" });
  }
}

async function writeEvents(
  request: IncomingMessage,
  response: ServerResponse,
  readSnapshot: SnapshotReader,
): Promise<void> {
  response.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  const sent = await pushMetricsEvent(response, readSnapshot);
  if (!sent) {
    return;
  }
  scheduleMetricsRefresh(request, response, readSnapshot);
}

async function pushMetricsEvent(
  response: ServerResponse,
  readSnapshot: SnapshotReader,
): Promise<boolean> {
  try {
    const snapshot = await readSnapshot();
    response.write(`event: metrics\ndata: ${JSON.stringify(snapshot)}\n\n`);
    return true;
  } catch {
    response.write(
      `event: error\ndata: ${JSON.stringify({ error: "snapshot_failed" })}\n\n`,
    );
    response.end();
    return false;
  }
}

function scheduleMetricsRefresh(
  request: IncomingMessage,
  response: ServerResponse,
  readSnapshot: SnapshotReader,
): void {
  const timer = setInterval(() => {
    void pushMetricsEvent(response, readSnapshot);
  }, EVENT_REFRESH_MS);
  request.on("close", () => {
    clearInterval(timer);
  });
}

function writeHtml(response: ServerResponse, html: string): void {
  response.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Length": Buffer.byteLength(html),
    "Content-Security-Policy": "default-src 'self'",
    "Cache-Control": "no-store",
  });
  response.end(html);
}

function writeJson(response: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(payload),
  });
  response.end(payload);
}

function listenLoopback(
  server: ReturnType<typeof createServer>,
  port: number,
): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, LOOPBACK_HOST, () => {
      server.off("error", reject);
      resolve();
    });
  });
}

function closeServer(server: ReturnType<typeof createServer>): Promise<void> {
  server.closeAllConnections();
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error !== undefined) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}
