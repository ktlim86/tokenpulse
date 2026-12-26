import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createClient, type Client } from "@libsql/client";
import { applyInitMigration } from "./schema.js";

const BUSY_TIMEOUT_MS = 5000;

/** Named storage startup error with a stable machine-readable code. */
export class StorageConfigError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "StorageConfigError";
    this.code = code;
  }
}

export type StorageOpenOptions = {
  sqlitePath: string;
  tursoEnabled: boolean;
  dbUrl?: string;
  authToken?: string;
};

/** Open SQLite or Turso, apply WAL and foreign keys, then run the init migration. */
export async function openStorage(options: StorageOpenOptions): Promise<Client> {
  const url = resolveDatabaseUrl(options);
  ensureLocalDirectory(url, options.sqlitePath);
  const client = createClient({
    url,
    timeout: BUSY_TIMEOUT_MS,
    ...(options.authToken === undefined ? {} : { authToken: options.authToken }),
  });
  await client.execute("PRAGMA foreign_keys = ON");
  await client.execute("PRAGMA busy_timeout = 5000");
  if (url.startsWith("file:")) {
    await client.execute("PRAGMA journal_mode = WAL");
  }
  await applyInitMigration(client);
  return client;
}

function resolveDatabaseUrl(options: StorageOpenOptions): string {
  if (!options.tursoEnabled) {
    return `file:${options.sqlitePath}`;
  }
  if (options.dbUrl === undefined || options.dbUrl.length === 0) {
    throw new StorageConfigError(
      "turso_url_required",
      "Turso is enabled but TOKENPULSE_DB_URL is missing.",
    );
  }
  if (isRemoteUrl(options.dbUrl) && !options.authToken) {
    throw new StorageConfigError(
      "turso_auth_token_required",
      "Remote Turso URL requires TOKENPULSE_DB_AUTH_TOKEN.",
    );
  }
  return options.dbUrl;
}

function isRemoteUrl(url: string): boolean {
  return /^(libsql|https|http|wss|ws):/i.test(url);
}

function ensureLocalDirectory(url: string, sqlitePath: string): void {
  if (url.startsWith("file:")) {
    mkdirSync(dirname(sqlitePath), { recursive: true });
  }
}
