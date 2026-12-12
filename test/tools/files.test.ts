import { describe, expect, test } from "bun:test";
import { type Plugin, Tool } from "@opencode/plugin/effect";
import { Effect, Schema } from "effect";
import { files, Input } from "../../tools/definitions/files";
import { allowPermission } from "../permission";
import { toolContext } from "../tool-context";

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

const ctxFor = (
  dir: string,
  permission: Plugin.Context["permission"] = allowPermission(),
): Plugin.Context =>
  ({
    location: { directory: dir },
    permission,
  }) as unknown as Plugin.Context;

const call = async (
  dir: string,
  input: Parameters<ReturnType<typeof files>["execute"]>[0],
  permission: Plugin.Context["permission"] = allowPermission(),
) => {
  const tool = files(ctxFor(dir, permission));
  const result = await Effect.runPromise(tool.execute(input, toolContext("ses_test")));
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

describe("the read gate", () => {
  test("asks the host for read on the resolved targets and fails when denied", async () => {
    const dir = await scratch();
    const calls: Array<{ action: string; resources: ReadonlyArray<string> }> = [];
    const deny = {
      assert: (input: { action: string; resources: ReadonlyArray<string> }) => {
        calls.push({ action: input.action, resources: input.resources });
        return Effect.fail(new Tool.Error({ message: "denied by policy" }));
      },
    } as unknown as Plugin.Context["permission"];

    const exit = await Effect.runPromiseExit(
      files(ctxFor(dir, deny)).execute({ paths: ["a.json"] }, toolContext("ses_test")),
    );

    expect(exit._tag).toBe("Failure");
    expect(calls).toEqual([{ action: "read", resources: [`${dir}/a.json`] }]);
  });
});

describe("the real path", () => {
  test("skips a symlink that leaves the project and returns none of its text", async () => {
    const dir = await scratch();
    const outside = `${dir}-outside`;
    await Bun.$`mkdir -p ${outside}`.quiet();
    await Bun.write(`${outside}/credentials.json`, `{"token":"secret"}`);
    await Bun.$`ln -s ${outside}/credentials.json ${dir}/link.json`.quiet();

    const out = await call(dir, { paths: ["link.json"] });
    if (out.status !== "ok") throw new Error(`refused: ${out.problems}`);
    expect(out.files).toEqual([]);
    expect(out.skipped).toEqual([{ path: "link.json", reason: "outside-project" }]);
    expect(JSON.stringify(out)).not.toContain("secret");
  });

  test("reads an absolute path that is inside the project", async () => {
    const dir = await scratch();
    const out = await call(dir, { paths: [`${dir}/state.json`] });
    if (out.status !== "ok") throw new Error(`refused: ${out.problems}`);
    expect(out.files.map((file) => file.path)).toEqual(["state.json"]);
    expect(out.files[0]?.text).toBe(`{"count":3}`);
    expect(out.skipped).toEqual([]);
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

describe("optionalKey wire boundary", () => {
  test("maxBytes: absent decodes and encodes, explicit undefined refuses both ways", () => {
    expect(Schema.decodeUnknownOption(Input)({ paths: ["a.json"] })._tag).toBe("Some");
    expect(Schema.decodeUnknownOption(Input)({ paths: ["a.json"], maxBytes: undefined })._tag).toBe(
      "None",
    );
    const encoded = Schema.encodeSync(Input)({ paths: ["a.json"] }) as Record<string, unknown>;
    expect("maxBytes" in encoded).toBe(false);
    expect(() =>
      Schema.encodeSync(Input)({ paths: ["a.json"], maxBytes: undefined } as never),
    ).toThrow();
  });
});

describe("io failure reasons", () => {
  const scratch = async (files: Record<string, string>) => {
    const root = await Bun.$`mktemp -d ${(Bun.env.TMPDIR ?? "/tmp") + "/spectre-files-io-XXXXXX"}`
      .text()
      .then((s) => s.trim());
    for (const [name, content] of Object.entries(files)) {
      const at = `${root}/${name}`;
      await Bun.$`mkdir -p ${at.slice(0, at.lastIndexOf("/"))}`.quiet();
      await Bun.write(at, content);
    }
    return root;
  };

  test("a denied subdirectory inside a glob scan reads unreadable, sibling entries still return", async () => {
    const root = await scratch({ "ok.json": "{}\n", "denied/secret.json": "{}\n" });
    await Bun.$`chmod 000 ${root}/denied`.quiet();
    try {
      const tool = files(ctxFor(root));
      const result = await Effect.runPromise(
        tool.execute({ paths: ["**/*.json", "ok.json"] }, toolContext("ses_test")),
      );
      if (result.output?.status !== "ok") throw new Error("expected ok output");
      expect(result.output.skipped).toContainEqual({ path: "**/*.json", reason: "unreadable" });
      expect(result.output.files.map((one) => one.path)).toEqual(["ok.json"]);
    } finally {
      await Bun.$`chmod 755 ${root}/denied`.quiet();
      await Bun.$`rm -rf ${root}`.quiet();
    }
  });

  test("a stat-denied file reads unreadable, not missing", async () => {
    const root = await scratch({ "denied/inside.json": "{}\n" });
    await Bun.$`chmod 000 ${root}/denied`.quiet();
    try {
      const tool = files(ctxFor(root));
      const result = await Effect.runPromise(
        tool.execute({ paths: ["denied/inside.json"] }, toolContext("ses_test")),
      );
      if (result.output?.status !== "ok") throw new Error("expected ok output");
      expect(result.output.skipped).toEqual([{ path: "denied/inside.json", reason: "unreadable" }]);
    } finally {
      await Bun.$`chmod 755 ${root}/denied`.quiet();
      await Bun.$`rm -rf ${root}`.quiet();
    }
  });

  test("a chmod-000 file is unreadable at read time", async () => {
    const root = await scratch({ "secret.json": "{}\n" });
    await Bun.$`chmod 000 ${root}/secret.json`.quiet();
    try {
      const tool = files(ctxFor(root));
      const result = await Effect.runPromise(
        tool.execute({ paths: ["secret.json"] }, toolContext("ses_test")),
      );
      if (result.output?.status !== "ok") throw new Error("expected ok output");
      expect(result.output.skipped).toEqual([{ path: "secret.json", reason: "unreadable" }]);
    } finally {
      await Bun.$`chmod 644 ${root}/secret.json`.quiet();
      await Bun.$`rm -rf ${root}`.quiet();
    }
  });
});
