import { Database } from "bun:sqlite";
import type { Plugin } from "@opencode/plugin/effect";
import { Effect, type Schema } from "effect";
import { recordsOf, type UsageRecord } from "../../tools/definitions/search/measure";

const PLUGIN_ID = "yriveiro.spectre";
const USAGE_PREFIX = "usage:";

const namespaceOf = (pluginID: string): string =>
  `plugin:${[...pluginID]
    .map((char) => char.charCodeAt(0).toString(16).padStart(4, "0"))
    .join("")}:`;

export const usagePrefix = (): string => `${namespaceOf(PLUGIN_ID)}${USAGE_PREFIX}`;

const storageOf = (value: Schema.Json | undefined): Plugin.Context["storage"] => ({
  get: () => Effect.succeed(value),
  set: () => Effect.void,
  remove: () => Effect.void,
  scan: () => Effect.succeed({ entries: [] }),
});

const payloadOf = (raw: string): string => {
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === "string" ? parsed : raw;
  } catch {
    return raw;
  }
};

const decodeRow = async (raw: string, project: string): Promise<ReadonlyArray<UsageRecord>> =>
  Effect.runPromise(recordsOf(storageOf(payloadOf(raw)), project));

export const recordsFromSqlite = async (
  dbPath: string,
  project: string,
): Promise<ReadonlyArray<UsageRecord>> => {
  const db = new Database(dbPath, { readonly: true });
  try {
    const row = db
      .query<{ value: string }, string>("SELECT value FROM kv WHERE key = ?1")
      .get(`${usagePrefix()}${project}`);
    if (row === null) return [];
    return await decodeRow(row.value, project);
  } finally {
    db.close();
  }
};

export const allRecordsFromSqlite = async (dbPath: string): Promise<ReadonlyArray<UsageRecord>> => {
  const db = new Database(dbPath, { readonly: true });
  try {
    const prefix = usagePrefix();
    const rows = db
      .query<{ key: string; value: string }, string>(
        "SELECT key, value FROM kv WHERE key LIKE ?1 ORDER BY key",
      )
      .all(`${prefix}%`);
    const out: Array<UsageRecord> = [];
    for (const row of rows) {
      const project = row.key.slice(prefix.length);
      if (project.startsWith("check:")) continue;
      out.push(...(await decodeRow(row.value, project)));
    }
    return out;
  } finally {
    db.close();
  }
};
