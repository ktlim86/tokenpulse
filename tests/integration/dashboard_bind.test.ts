import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Client } from "@libsql/client";
import { afterEach, describe, expect, it } from "vitest";
import {
  DashboardBindError,
  startDashboardServer,
  type DashboardServer,
} from "../../src/dashboard/server.js";
import { openStorage } from "../../src/storage/client.js";

const tempDirs: string[] = [];
const servers: DashboardServer[] = [];

async function openTemp(): Promise<Client> {
  const dir = await mkdtemp(join(tmpdir(), "tokenpulse-bind-"));
  tempDirs.push(dir);
  return openStorage({ sqlitePath: join(dir, "metrics.db"), tursoEnabled: false });
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true })));
});

describe("dashboard bind address", () => {
  it("listens only on 127.0.0.1", async () => {
    const client = await openTemp();
    const server = await startDashboardServer({
      host: "127.0.0.1",
      port: 0,
      client,
    });
    servers.push(server);
    expect(server.host).toBe("127.0.0.1");
    const response = await fetch(
      `http://127.0.0.1:${String(server.port)}/api/snapshot`,
    );
    expect(response.status).toBe(200);
    client.close();
  });

  it("refuses to bind 0.0.0.0 before listen", async () => {
    const client = await openTemp();
    await expect(
      startDashboardServer({ host: "0.0.0.0", port: 0, client }),
    ).rejects.toBeInstanceOf(DashboardBindError);
    client.close();
  });
});
