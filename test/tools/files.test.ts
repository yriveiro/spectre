import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { files } from "../../tools/definitions/files";

/**
 * `files` is the only Spectre tool that turns a path list into text for a Code
 * Mode script, so the budget and the boundary are the contract. A scratch tree
 * is the only fixture that can pin both: the repository's own files change size
 * as the project moves.
 */

const scratch = async (): Promise<string> => {
  const base = `${(process.env.TMPDIR ?? "/tmp").replace(/\/+$/, "")}/opencode`;
  const dir = `${base}/files-test-${Math.random().toString(36).slice(2)}`;
  await Bun.$`mkdir -p ${dir}/nested ${dir}/node_modules/pkg ${dir}/src`.quiet();
  await Bun.write(`${dir}/state.json`, `{"count":3}`);
  await Bun.write(`${dir}/nested/deep.json`, `{"deep":true}`);
  await Bun.write(`${dir}/node_modules/pkg/data.json`, `{"ignored":true}`);
  await Bun.write(`${dir}/notes.md`, "0123456789abcdef");
  await Bun.write(`${dir}/src/code.ts`, "export const value = 1;\n");
  return dir;
};

const call = async (dir: string, input: Parameters<ReturnType<typeof files>["execute"]>[0]) => {
  const tool = files(dir as never);
  const result = await Effect.runPromise(
    tool.execute(input, {
      sessionID: "ses_test" as never,
      agent: "build" as never,
      messageID: "msg_test" as never,
      id: "call_test" as never,
      progress: () => Effect.void,
    } as never),
  );
  if (result.output === undefined) throw new Error("the tool returned no output");
  return result.output;
};

describe("reading", () => {
  test("returns the text of a named file and its byte count", async () => {
    const dir = await scratch();
    const out = await call(dir, { paths: ["state.json"] });
    if (out.status !== "ok") throw new Error(`refused: ${out.problems}`);
    expect(out.files).toHaveLength(1);
    expect(out.files[0]?.path).toBe("state.json");
    expect(out.files[0]?.text).toBe(`{"count":3}`);
    expect(out.files[0]?.bytes).toBe(11);
    expect(out.files[0]?.truncated).toBe(false);
    expect(out.bytes).toBe(11);
  });

  test("expands a glob, sorts the matches, and never walks node_modules", async () => {
    const dir = await scratch();
    const out = await call(dir, { paths: ["**/*.json"] });
    if (out.status !== "ok") throw new Error(`refused: ${out.problems}`);
    expect(out.files.map((file) => file.path)).toEqual(["nested/deep.json", "state.json"]);
  });

  test("reads a dot directory a glob names explicitly", async () => {
    const dir = await scratch();
    await Bun.$`mkdir -p ${dir}/.spectre/research`.quiet();
    await Bun.write(`${dir}/.spectre/research/run.json`, `{"run":1}`);
    const out = await call(dir, { paths: [".spectre/**/*.json"] });
    if (out.status !== "ok") throw new Error(`refused: ${out.problems}`);
    expect(out.files.map((file) => file.path)).toEqual([".spectre/research/run.json"]);
  });
});

describe("the byte budget", () => {
  test("clips a file that is larger than the budget", async () => {
    const dir = await scratch();
    const out = await call(dir, { paths: ["notes.md"], maxBytes: 5 });
    if (out.status !== "ok") throw new Error(`refused: ${out.problems}`);
    expect(out.files[0]?.text).toBe("01234");
    expect(out.files[0]?.truncated).toBe(true);
    expect(out.truncated).toBe(true);
  });

  test("spends the budget once across the call and skips the rest", async () => {
    const dir = await scratch();
    const out = await call(dir, { paths: ["notes.md", "state.json"], maxBytes: 16 });
    if (out.status !== "ok") throw new Error(`refused: ${out.problems}`);
    expect(out.files.map((file) => file.path)).toEqual(["notes.md"]);
    expect(out.skipped).toEqual([{ path: "state.json", reason: "budget" }]);
  });
});

describe("the boundary", () => {
  test("skips a code file, because the read tool owns code", async () => {
    const dir = await scratch();
    const out = await call(dir, { paths: ["src/code.ts"] });
    if (out.status !== "ok") throw new Error(`refused: ${out.problems}`);
    expect(out.files).toHaveLength(0);
    expect(out.skipped).toEqual([{ path: "src/code.ts", reason: "extension" }]);
  });

  test("skips a path outside the project", async () => {
    const dir = await scratch();
    await Bun.write(`${dir}/../escape.json`, `{"escape":true}`);
    const out = await call(dir, { paths: ["../escape.json"] });
    if (out.status !== "ok") throw new Error(`refused: ${out.problems}`);
    expect(out.skipped).toEqual([{ path: "../escape.json", reason: "outside-project" }]);
  });

  test("skips a glob that climbs out of the project", async () => {
    const dir = await scratch();
    const out = await call(dir, { paths: ["../**/*.json"] });
    if (out.status !== "ok") throw new Error(`refused: ${out.problems}`);
    expect(out.skipped).toEqual([{ path: "../**/*.json", reason: "outside-project" }]);
  });

  test("reports a missing file and a directory as separate reasons", async () => {
    const dir = await scratch();
    const out = await call(dir, { paths: ["gone.json", "nested"] });
    if (out.status !== "ok") throw new Error(`refused: ${out.problems}`);
    expect(out.skipped).toEqual([
      { path: "gone.json", reason: "missing" },
      { path: "nested", reason: "directory" },
    ]);
  });

  test("refuses an empty list and a list over the entry cap", async () => {
    const dir = await scratch();
    const empty = await call(dir, { paths: [] });
    expect(empty.status).toBe("refused");
    const many = await call(dir, { paths: Array.from({ length: 21 }, () => "state.json") });
    expect(many.status).toBe("refused");
  });
});
