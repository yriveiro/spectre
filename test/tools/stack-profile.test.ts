import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { AbsolutePath } from "@opencode/schema/schema";
import { Effect, Schema } from "effect";
import { Input, Output, stackProfile } from "../../tools/definitions/stack-profile";
import { toolContext } from "../tool-context";

const write = async (root: string, name: string, body: string) => {
  const path = join(root, name);
  await mkdir(dirname(path), { recursive: true });
  await Bun.write(path, body);
};

const run = async (root: string, input: typeof Input.Type) => {
  const tool = stackProfile(AbsolutePath.make(root));
  const result = await Effect.runPromise(tool.execute(input, toolContext("ses_test")));
  if (result.output === undefined) throw new Error("the tool returned no output");
  return result.output;
};

const workspace = async (files: Record<string, string> = {}) => {
  const root = await mkdtemp(join(tmpdir(), "spectre-stack-profile-"));
  for (const [name, body] of Object.entries(files)) await write(root, name, body);
  return root;
};

describe("stackProfile resolves the workspace stack", () => {
  test("an empty workspace is profiled with no rows, no unknown, and no problems", async () => {
    const root = await workspace();
    try {
      const result = await run(root, {});
      expect(result.status).toBe("profiled");
      expect(result.rows).toEqual([]);
      expect(result.unknown).toEqual([]);
      expect(result.problems).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a TypeScript and Effect workspace returns both rows with versions and skills", async () => {
    const root = await workspace({
      "package.json": JSON.stringify({
        dependencies: { effect: "^4.1.0" },
        devDependencies: { typescript: "^7.0.2" },
      }),
      "tsconfig.json": "{}",
      "node_modules/effect/package.json": JSON.stringify({ version: "4.1.0" }),
    });
    try {
      const result = await run(root, {});

      const typescript = result.rows.find(
        (row) => row.language === "TypeScript" && row.framework === undefined,
      );
      expect(typescript?.skill).toBe("typescript-best-practices");
      expect(typescript?.version.declared).toBe("^7.0.2");
      expect(typescript?.confidence).toBe("detected");
      expect(typescript?.oracle).toBe("tsconfig.json + bun run typecheck");

      const effect = result.rows.find((row) => row.framework === "Effect");
      expect(effect?.skill).toBe("effect-best-practices");
      expect(effect?.version).toEqual({ declared: "^4.1.0", installed: "4.1.0" });
      expect(effect?.principles).toContain("principle-make-states-unrepresentable");
      expect(effect?.evidence.length).toBeGreaterThan(0);
      expect(result.problems).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a .tsx path in a Solid workspace returns a Solid row and no unknown", async () => {
    const root = await workspace({
      "package.json": JSON.stringify({ dependencies: { "solid-js": "^1.9.17" } }),
      "src/App.tsx": "export const App = () => <div />;\n",
    });
    try {
      const result = await run(root, { paths: ["src/App.tsx"] });

      const solid = result.rows.find((row) => row.framework === "SolidJS");
      expect(solid?.skill).toBe("solidjs-best-practices");
      expect(solid?.confidence).toBe("detected");
      expect(solid?.version.declared).toBe("1.9.17");
      expect(result.unknown).toEqual([]);
      expect(result.problems).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a Markdown path matches no row and is reported unknown", async () => {
    const root = await workspace({ "notes.md": "# notes\n" });
    try {
      const result = await run(root, { paths: ["notes.md"] });
      expect(result.rows).toEqual([]);
      expect(result.unknown).toEqual(["notes.md"]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a missing target is a problem, not a clean profile", async () => {
    const root = await workspace();
    try {
      const result = await run(root, { paths: ["missing/file.ts"] });
      expect(result.rows).toEqual([]);
      expect(result.problems.join(" ")).toContain("Cannot read missing/file.ts");
      expect(result.unknown).toContain("missing/file.ts");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("paths outside the workspace and directories are unknown, not read", async () => {
    const root = await workspace({ "tsconfig.json": "{}" });
    await mkdir(join(root, "src"), { recursive: true });
    try {
      const result = await run(root, { paths: ["../outside.ts", "/etc/passwd", "src"] });
      expect(result.unknown).toContain("../outside.ts");
      expect(result.unknown).toContain("/etc/passwd");
      expect(result.unknown).toContain("src");
      expect(result.problems.join(" ")).toContain("Not a file: src");
      const typescript = result.rows.find(
        (row) => row.language === "TypeScript" && row.framework === undefined,
      );
      expect(typescript?.confidence).toBe("inferred");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a directory whose name ends in .ts is not a TypeScript source path", async () => {
    const root = await workspace();
    await mkdir(join(root, "src/dir.ts"), { recursive: true });
    try {
      const result = await run(root, { paths: ["src/dir.ts"] });
      expect(result.unknown).toContain("src/dir.ts");
      expect(result.problems.join(" ")).toContain("Not a file: src/dir.ts");
      expect(result.rows).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a directory at tsconfig.json is a problem, not a missing config", async () => {
    const root = await workspace();
    await mkdir(join(root, "tsconfig.json"), { recursive: true });
    try {
      const result = await run(root, {});
      expect(result.problems.join(" ")).toContain("tsconfig.json is not a file");
      expect(result.rows).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a non-string manifest version is a problem, not an output schema failure", async () => {
    const root = await workspace({
      "package.json": JSON.stringify({ dependencies: { effect: 42 } }),
      "tsconfig.json": "{}",
    });
    try {
      const result = await run(root, {});
      expect(result.problems.join(" ")).toContain("effect");
      expect(result.problems.join(" ")).toContain("not a string version");
      expect(Schema.decodeUnknownOption(Output)(result)._tag).toBe("Some");
      const effect = result.rows.find((row) => row.framework === "Effect");
      expect(effect?.version.declared).toBeUndefined();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a corrupt installed manifest is a problem, not a missing install", async () => {
    const root = await workspace({
      "package.json": JSON.stringify({ dependencies: { effect: "^4.1.0" } }),
      "node_modules/effect/package.json": "{ broken",
    });
    try {
      const result = await run(root, {});
      expect(result.problems.join(" ")).toContain("node_modules/effect/package.json");
      expect(result.problems.join(" ")).toContain("not valid JSON");
      const effect = result.rows.find((row) => row.framework === "Effect");
      expect(effect?.version.installed).toBeUndefined();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("Elysia and OpenCode manifests produce their rows", async () => {
    const root = await workspace({
      "package.json": JSON.stringify({
        dependencies: { elysia: "^1.0.0", "@opencode/plugin": "2.5.0" },
      }),
      "tsconfig.json": "{}",
    });
    try {
      const result = await run(root, {});
      expect(result.rows.find((row) => row.framework === "Elysia")?.skill).toBe(
        "elysia-best-practices",
      );
      expect(result.rows.find((row) => row.framework === "OpenCode plugin")?.skill).toBe(
        "opencode-platform",
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("an invalid manifest is a problem and does not hide the rest of the profile", async () => {
    const root = await workspace({
      "package.json": "{ not json",
      "tsconfig.json": "{}",
    });
    try {
      const result = await run(root, {});
      expect(result.problems).toContain("package.json is not valid JSON");
      expect(result.rows.some((row) => row.language === "TypeScript")).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("the input schema accepts an empty call and a path list, and refuses a bare string", () => {
    expect(Schema.decodeUnknownOption(Input)({})._tag).toBe("Some");
    expect(Schema.decodeUnknownOption(Input)({ paths: ["src/a.ts"] })._tag).toBe("Some");
    expect(Schema.decodeUnknownOption(Input)({ paths: "x" })._tag).toBe("None");
  });

  test("the declared output schema decodes the tool result", async () => {
    const root = await workspace({ "tsconfig.json": "{}" });
    try {
      const result = await run(root, {});
      expect(Schema.decodeUnknownOption(Output)(result)._tag).toBe("Some");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a Blood workspace with a toolchain pin returns a Blood row and no unknown", async () => {
    const root = await workspace({
      "workspace.blood": 'Workspace {\n    members: ["app"]\n    toolchain: "0.0.19"\n}\n',
      "app/main.blood": "fn main() -> u8 { 0 }\n",
    });
    try {
      const result = await run(root, { paths: ["app/main.blood"] });

      const blood = result.rows.find((row) => row.language === "Blood");
      expect(blood?.skill).toBe("blood-best-practices");
      expect(blood?.version.declared).toBe("0.0.19");
      expect(blood?.confidence).toBe("detected");
      expect(blood?.principles).toContain("principle-type-system-discipline");
      expect(blood?.principles).toContain("principle-verification");
      expect(blood?.evidence.map((item) => item.file)).toContain("workspace.blood");
      expect(blood?.evidence.map((item) => item.file)).toContain("app/main.blood");
      expect(result.unknown).toEqual([]);
      expect(result.problems).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a package.blood manifest proves Blood without a supplied path", async () => {
    const root = await workspace({ "package.blood": 'Package { name: "app" }\n' });
    try {
      const result = await run(root, {});

      const blood = result.rows.find((row) => row.language === "Blood");
      expect(blood?.skill).toBe("blood-best-practices");
      expect(blood?.confidence).toBe("detected");
      expect(blood?.version).toEqual({});
      expect(blood?.evidence.map((item) => item.file)).toEqual(["package.blood"]);
      expect(result.problems).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a .blood path without a manifest infers Blood", async () => {
    const root = await workspace({ "src/main.blood": "fn main() -> u8 { 0 }\n" });
    try {
      const result = await run(root, { paths: ["src/main.blood"] });

      const blood = result.rows.find((row) => row.language === "Blood");
      expect(blood?.skill).toBe("blood-best-practices");
      expect(blood?.confidence).toBe("inferred");
      expect(result.unknown).toEqual([]);
      expect(result.problems).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("a directory named package.blood is a problem, not a manifest", async () => {
    const root = await workspace();
    await mkdir(join(root, "package.blood"), { recursive: true });
    try {
      const result = await run(root, {});
      expect(result.problems).toContain("package.blood is not a file");
      expect(result.rows).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("an oversized Blood manifest is a problem and keeps the row", async () => {
    const root = await workspace({
      "package.blood": `Package { name: "app" }\n//${"a".repeat(300_000)}`,
    });
    try {
      const result = await run(root, {});
      expect(result.problems.join(" ")).toContain("package.blood");
      expect(result.problems.join(" ")).toContain("cap 262144");
      const blood = result.rows.find((row) => row.language === "Blood");
      expect(blood?.skill).toBe("blood-best-practices");
      expect(blood?.version.declared).toBeUndefined();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("optionalKey wire boundary", () => {
  test("paths: absent decodes and encodes, explicit undefined refuses both ways", () => {
    expect(Schema.decodeUnknownOption(Input)({})._tag).toBe("Some");
    expect(Schema.decodeUnknownOption(Input)({ paths: undefined })._tag).toBe("None");
    const encoded = Schema.encodeSync(Input)({}) as Record<string, unknown>;
    expect("paths" in encoded).toBe(false);
    expect(() => Schema.encodeSync(Input)({ paths: undefined } as never)).toThrow();
  });

  test("a real profiled output encodes with absent optionals absent and refuses explicit undefined", async () => {
    const root = await workspace({
      "package.json": JSON.stringify({
        dependencies: { effect: "^3.0.0" },
        devDependencies: { typescript: "^5.0.0" },
      }),
      "tsconfig.json": "{}",
      "src/a.ts": "export const a = 1;\n",
    });
    try {
      const result = await run(root, { paths: ["src/a.ts"] });
      expect(result.rows.length).toBeGreaterThan(0);
      const encoded = Schema.encodeSync(Output)(result as never) as unknown as {
        rows: Array<Record<string, unknown> & { version: Record<string, unknown> }>;
      };
      for (const row of encoded.rows) {
        expect("framework" in row).toBe(row.framework !== undefined);
        expect("skill" in row).toBe(row.skill !== undefined);
        expect("declared" in row.version).toBe(row.version.declared !== undefined);
        expect("installed" in row.version).toBe(row.version.installed !== undefined);
      }
      const first = result.rows[0];
      expect(first).toBeDefined();
      if (first !== undefined) {
        const mutations: Array<Record<string, unknown>> = [
          { ...first, framework: undefined },
          { ...first, skill: undefined },
          { ...first, version: { ...first.version, declared: undefined } },
          { ...first, version: { ...first.version, installed: undefined } },
          {
            ...first,
            evidence: [{ file: "package.json", line: undefined, detail: "probe" }],
          },
        ];
        for (const row of mutations) {
          expect(Schema.decodeUnknownOption(Output)({ ...result, rows: [row] })._tag).toBe("None");
          expect(() => Schema.encodeSync(Output)({ ...result, rows: [row] } as never)).toThrow();
        }
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("detector failure degradation", () => {
  test("an oversized Solid source degrades the SolidJS detector to a problem, other rows still profile", async () => {
    const root = await workspace({
      "package.json": JSON.stringify({ dependencies: { "solid-js": "^1.9.0" } }),
      "tsconfig.json": "{}",
      "a.ts": "export const a = 1;\n",
      "big.tsx": "export const x = 1;\n//" + "a".repeat(300_000),
    });
    try {
      const result = await run(root, {});
      expect(
        result.problems.some((problem) => problem.startsWith("SolidJS detector failed:")),
      ).toBe(true);
      expect(result.rows.map((row) => row.language)).toContain("TypeScript");
      expect(result.rows.some((row) => row.framework === "SolidJS")).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("Blood toolchain pin parsing", () => {
  test("skips a commented-out toolchain pin", async () => {
    const root = await workspace({
      "workspace.blood": 'Workspace {\n    // toolchain: "0.0.18"\n    toolchain: "0.0.19"\n}\n',
    });
    try {
      const result = await run(root, {});

      const blood = result.rows.find((row) => row.language === "Blood");
      expect(blood?.version.declared).toBe("0.0.19");
      expect(result.problems).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("does not read a toolchain value across lines", async () => {
    const root = await workspace({
      "package.blood":
        'Package {\n    name: "app"\n    toolchain: "0.0.19\n    version: "1.2.3"\n}\n',
    });
    try {
      const result = await run(root, {});

      const blood = result.rows.find((row) => row.language === "Blood");
      expect(blood?.version.declared).toBeUndefined();
      expect(result.problems).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
