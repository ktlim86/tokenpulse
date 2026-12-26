import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Client } from "@libsql/client";
import { readMetricsSnapshot, type MetricsSnapshot } from "./snapshot.js";

export const LOOPBACK_HOST = "127.0.0.1";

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
  const path = request.url ?? "/";
  if (request.method !== "GET") {
    writeJson(response, 405, { error: "method_not_allowed" });
    return;
  }
  if (path === "/api/snapshot") {
    await writeSnapshot(response, readSnapshot);
    return;
  }
  if (path === "/api/events") {
    await writeEvents(response, readSnapshot);
    return;
  }
  writeJson(response, 404, { error: "not_found" });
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
  response: ServerResponse,
  readSnapshot: SnapshotReader,
): Promise<void> {
  response.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  try {
    const snapshot = await readSnapshot();
    response.write(`event: metrics\ndata: ${JSON.stringify(snapshot)}\n\n`);
  } catch {
    response.write(
      `event: error\ndata: ${JSON.stringify({ error: "snapshot_failed" })}\n\n`,
    );
    response.end();
  }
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
