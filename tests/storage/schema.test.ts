import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { afterEach, describe, expect, it } from "vitest";
import {
  FORBIDDEN_SCHEMA_TOKENS,
  INIT_MIGRATION_SQL,
  REQUIRED_INDEXES,
  REQUIRED_TABLE_COLUMNS,
  applyInitMigration,
  listSchemaSql,
  listTableColumns,
} from "../../src/storage/schema.js";

const tempDirs: string[] = [];

async function openTempClient() {
  const dir = await mkdtemp(join(tmpdir(), "tokenpulse-schema-"));
  tempDirs.push(dir);
  return createClient({ url: `file:${join(dir, "metrics.db")}` });
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true })));
});

describe("applyInitMigration", () => {
  it("creates the locked tables, columns, and indexes", async () => {
    const client = await openTempClient();
    await applyInitMigration(client);
    for (const [table, columns] of Object.entries(REQUIRED_TABLE_COLUMNS)) {
      expect(await listTableColumns(client, table)).toEqual(columns);
    }
    const schemaSql = await listSchemaSql(client);
    for (const indexName of REQUIRED_INDEXES) {
      expect(schemaSql).toContain(indexName);
    }
    client.close();
  });

  it("keeps prompt, code, cookie, and credential columns out of the schema", async () => {
    const client = await openTempClient();
    await applyInitMigration(client);
    const schemaSql = (await listSchemaSql(client)).toLowerCase();
    for (const token of FORBIDDEN_SCHEMA_TOKENS) {
      expect(schemaSql).not.toContain(token);
    }
    client.close();
  });

  it("leaves the previous schema intact when a later migration fails", async () => {
    const client = await openTempClient();
    await applyInitMigration(client);
    const before = await listTableColumns(client, "sessions");
    await expect(
      applyInitMigration(client, "CREATE TABLE broken (;"),
    ).rejects.toThrow();
    expect(await listTableColumns(client, "sessions")).toEqual(before);
    expect(await listTableColumns(client, "broken")).toEqual([]);
    client.close();
  });

  it("loads the init SQL from the locked migration file", () => {
    expect(INIT_MIGRATION_SQL).toContain("CREATE TABLE IF NOT EXISTS sessions");
    expect(INIT_MIGRATION_SQL).toContain("CREATE TABLE IF NOT EXISTS skill_usages");
  });
});
