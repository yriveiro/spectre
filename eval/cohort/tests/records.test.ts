import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { recordsFromSqlite } from "../records";

const scratch: Array<string> = [];

afterEach(async () => {
  while (scratch.length > 0) {
    const dir = scratch.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

const makeDir = async (tag: string): Promise<string> => {
  const dir = join(
    Bun.env.TMPDIR ?? "/tmp",
    `spectre-cohort-records-${tag}-${crypto.randomUUID().slice(0, 8)}`,
  );
  await mkdir(dir, { recursive: true });
  scratch.push(dir);
  return dir;
};

const namespaceOf = (pluginID: string): string =>
  `plugin:${[...pluginID]
    .map((char) => char.charCodeAt(0).toString(16).padStart(4, "0"))
    .join("")}:`;

const makeDb = (path: string): Database => {
  const db = new Database(path, { create: true });
  db.exec(`
    CREATE TABLE IF NOT EXISTS kv (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      time_created INTEGER NOT NULL,
      time_updated INTEGER NOT NULL
    );
  `);
  return db;
};

const insert = (db: Database, key: string, value: unknown): void => {
  db.query("INSERT INTO kv (key, value, time_created, time_updated) VALUES (?1, ?2, ?3, ?4)").run(
    key,
    JSON.stringify(value),
    1,
    1,
  );
};

const PROJECT = "prj_cohort_records";

const usageRow = (session: string, overrides: Record<string, unknown> = {}) => ({
  session,
  project: PROJECT,
  lookups: 1,
  reads: 0,
  edits: 0,
  subagents: 0,
  packed: 0,
  measured: {},
  ...overrides,
});

describe("recordsFromSqlite", () => {
  test("reads the project's usage records from the plugin KV namespace and decodes optional fields", async () => {
    const dir = await makeDir("read");
    const dbPath = join(dir, "opencode.db");
    const db = makeDb(dbPath);
    const namespace = namespaceOf("yriveiro.spectre");
    insert(db, `${namespace}usage:${PROJECT}`, {
      records: [
        usageRow("ses_tagged", { reads: 1, cue: true, firstTouch: "lookup-first" }),
        usageRow("ses_legacy", { reads: 1, cue: false, firstTouch: "read-first" }),
        usageRow("ses_untagged", { reads: 0 }),
      ],
    });
    insert(db, `${namespace}usage:prj_other`, {
      records: [usageRow("ses_other_project", { project: "prj_other" })],
    });
    insert(db, `${namespaceOf("someone.else")}usage:${PROJECT}`, {
      records: [usageRow("ses_other_plugin")],
    });
    insert(db, `${namespace}usage:check:${PROJECT}`, { ids: ["check_1"] });
    db.close();

    const rows = await recordsFromSqlite(dbPath, PROJECT);
    expect(rows.map((row) => row.session)).toEqual(["ses_tagged", "ses_legacy", "ses_untagged"]);
    expect(rows[0]?.cue).toBe(true);
    expect(rows[0]?.firstTouch).toBe("lookup-first");
    expect(rows[1]?.cue).toBe(false);
    expect(rows[1]?.firstTouch).toBe("read-first");
    expect(rows[2]?.cue).toBeUndefined();
    expect(rows[2]?.firstTouch).toBeUndefined();
  });

  test("decodes legacy records without the optional cue or firstTouch keys", async () => {
    const dir = await makeDir("legacy");
    const dbPath = join(dir, "opencode.db");
    const db = makeDb(dbPath);
    insert(db, `${namespaceOf("yriveiro.spectre")}usage:${PROJECT}`, {
      records: [usageRow("ses_legacy_only")],
    });
    db.close();

    const rows = await recordsFromSqlite(dbPath, PROJECT);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.session).toBe("ses_legacy_only");
    expect(rows[0]?.cue).toBeUndefined();
    expect(rows[0]?.firstTouch).toBeUndefined();
  });
});
