import { afterAll, describe, expect, test } from "bun:test";
import { type Plugin, Tool } from "@opencode/plugin/effect";
import { Effect, Schema } from "effect";
import { comments, Input } from "../../tools/definitions/comments";
import { allowPermission } from "../permission";
import { toolContext } from "../tool-context";

type Hit = { file: string; line: number; kind: string; text: string };
type Page = {
  hits: Array<Hit>;
  errors: Array<{ target: string; reason: string }>;
  empty: Array<string>;
  unsupported: Array<string>;
  total: number;
  suppressions: number;
  scanned: number;
  truncated: boolean;
};

const TMP = (Bun.env.TMPDIR ?? "/tmp").replace(/\/+$/, "");
const roots: Array<string> = [];
let seq = 0;

const context = toolContext("ses_test");

const ctxFor = (
  dir: string,
  permission: Plugin.Context["permission"] = allowPermission(),
): Plugin.Context =>
  ({
    location: { directory: dir },
    permission,
  }) as unknown as Plugin.Context;

describe("comments input schema", () => {
  const decode = (payload: unknown) =>
    Schema.decodeUnknownOption(comments(ctxFor("/")).input)(payload)._tag;

  test("refuses a negative or fractional limit and offset", () => {
    expect(decode({ targets: ["a.ts"] })).toBe("Some");
    expect(decode({ targets: ["a.ts"], limit: 0, offset: 0 })).toBe("Some");
    expect(decode({ targets: ["a.ts"], limit: -1 })).toBe("None");
    expect(decode({ targets: ["a.ts"], limit: 1.5 })).toBe("None");
    expect(decode({ targets: ["a.ts"], offset: -1 })).toBe("None");
    expect(decode({ targets: ["a.ts"], offset: 1.5 })).toBe("None");
  });
});

const execute = async (
  root: string,
  targets: ReadonlyArray<string>,
  options: { limit?: number; offset?: number } = {},
  permission: Plugin.Context["permission"] = allowPermission(),
) => {
  const result = await Effect.runPromise(
    comments(ctxFor(root, permission)).execute({ targets: [...targets], ...options }, context),
  );
  return result.output as Page;
};

const run = async (
  files: Record<string, string>,
  options: { limit?: number; offset?: number } = {},
) => {
  const root = `${TMP}/spectre-comments-${process.pid}-${seq++}`;
  roots.push(root);
  for (const [name, body] of Object.entries(files)) await Bun.write(`${root}/${name}`, body);
  return execute(root, Object.keys(files), options);
};

const scratchRoot = async (): Promise<string> => {
  const root = `${TMP}/spectre-comments-${process.pid}-${seq++}`;
  roots.push(root);
  return root;
};

const scan = async (files: Record<string, string>, options?: { limit?: number; offset?: number }) =>
  (await run(files, options)).hits.map((hit) => `${hit.file}:${hit.line} ${hit.kind} ${hit.text}`);

afterAll(async () => {
  for (const root of roots) await Bun.$`rm -rf ${root}`.quiet();
});

describe("the read gate", () => {
  test("fails before scanning when the host denies read", async () => {
    const root = await scratchRoot();
    await Bun.write(`${root}/a.ts`, "// note\n");
    const calls: Array<{ action: string; resources: ReadonlyArray<string> }> = [];
    const deny = {
      assert: (input: { action: string; resources: ReadonlyArray<string> }) => {
        calls.push({ action: input.action, resources: input.resources });
        return Effect.fail(new Tool.Error({ message: "denied by policy" }));
      },
    } as unknown as Plugin.Context["permission"];

    const exit = await Effect.runPromiseExit(
      comments(ctxFor(root, deny)).execute({ targets: ["a.ts"] }, context),
    );

    expect(exit._tag).toBe("Failure");
    expect(calls).toEqual([{ action: "read", resources: [`${root}/a.ts`] }]);
  });
});

describe("the boundary", () => {
  test("refuses an absolute target outside the project without returning its text", async () => {
    const root = await scratchRoot();
    const outside = `${root}-outside`;
    roots.push(outside);
    await Bun.write(`${outside}/credentials.ts`, "// top-secret-body\n");

    const page = await execute(root, [`${outside}/credentials.ts`]);

    expect(page.errors).toEqual([
      { target: `${outside}/credentials.ts`, reason: "outside-project" },
    ]);
    expect(page.hits).toEqual([]);
    expect(JSON.stringify(page)).not.toContain("top-secret-body");
  });

  test("refuses a relative target that climbs out of the project", async () => {
    const base = await scratchRoot();
    const root = `${base}/project`;
    const outside = `${base}/outside`;
    await Bun.write(`${outside}/leak.ts`, "// top-secret-body\n");
    await Bun.write(`${root}/a.ts`, "// one\n");

    const page = await execute(root, ["../outside"]);

    expect(page.errors).toEqual([{ target: "../outside", reason: "outside-project" }]);
    expect(page.hits).toEqual([]);
    expect(JSON.stringify(page)).not.toContain("top-secret-body");
  });

  test("scans an absolute target inside the project", async () => {
    const root = await scratchRoot();
    await Bun.write(`${root}/a.ts`, "// one\n");

    const page = await execute(root, [`${root}/a.ts`]);

    expect(page.hits.map((hit) => hit.file)).toEqual(["a.ts"]);
    expect(page.errors).toEqual([]);
  });
});

describe("c style", () => {
  test("finds a comment that trails code on its line", async () => {
    expect(await scan({ "a.ts": "const a = 1 // note\n" })).toEqual([
      "a.ts:1 comment const a = 1 // note",
    ]);
  });

  test("finds a block comment that trails code on its line", async () => {
    expect(await scan({ "a.ts": "const a = 1; /* note */\n" })).toEqual([
      "a.ts:1 comment const a = 1; /* note */",
    ]);
  });

  test("a marker inside a string is not a comment", async () => {
    expect(
      await scan({
        "a.ts": [
          'const url = "https://example.com"',
          "const q = '/* not a comment */'",
          "const t = `",
          "// not a comment",
          "`",
          "",
        ].join("\n"),
      }),
    ).toEqual([]);
  });

  test("a regex literal holding a slash or a quote does not derail the file", async () => {
    expect(
      await scan({
        "a.ts": [
          "if (/Firefox\\//.test(ua)) {}",
          'const r = s.replace(/["\']/g, "") // real',
          "",
        ].join("\n"),
      }),
    ).toEqual(['a.ts:2 comment const r = s.replace(/["\']/g, "") // real']);
  });

  test("a division on a line with a trailing comment keeps the comment", async () => {
    expect(await scan({ "a.ts": "const x = BUCKET / 4 // 8\n" })).toEqual([
      "a.ts:1 comment const x = BUCKET / 4 // 8",
    ]);
  });

  test("a private class field is not a hash comment", async () => {
    expect(
      await scan({
        "a.ts": [
          "class A {",
          "  static #protocols = { a: 1 };",
          "  #cache = new Map();",
          "  get #size() {",
          "    return this.#cache.size;",
          "  }",
          "}",
          "",
        ].join("\n"),
      }),
    ).toEqual([]);
  });

  test("one hit per line for a block, doc kind when the block is a doc block", async () => {
    expect(
      await scan({
        "a.ts": ["/**", " * doc", " * lines", " */", "/* plain", " * still plain", " */", ""].join(
          "\n",
        ),
      }),
    ).toEqual([
      "a.ts:1 doc /**",
      "a.ts:2 doc * doc",
      "a.ts:3 doc * lines",
      "a.ts:4 doc */",
      "a.ts:5 comment /* plain",
      "a.ts:6 doc * still plain",
      "a.ts:7 doc */",
    ]);
  });

  test("two comments on one line are one hit", async () => {
    expect(await scan({ "a.ts": "/* a */ /* b */\n" })).toEqual(["a.ts:1 comment /* a */ /* b */"]);
  });

  test("an unterminated block still reports what it has", async () => {
    expect(await scan({ "a.ts": "/* open\n * still open\n" })).toEqual([
      "a.ts:1 comment /* open",
      "a.ts:2 doc * still open",
    ]);
  });

  test("a blank line inside a block reports no hit", async () => {
    expect(await scan({ "a.ts": "/* one\n\n * two\n */\n" })).toEqual([
      "a.ts:1 comment /* one",
      "a.ts:3 doc * two",
      "a.ts:4 doc */",
    ]);
  });

  test("line numbers survive a multi line template before the comment", async () => {
    expect(
      await scan({
        "a.ts": ["const t = `", "  body", "`;", "const a = 1 // note", ""].join("\n"),
      }),
    ).toEqual(["a.ts:4 comment const a = 1 // note"]);
  });

  test("a file with no trailing newline still reports its last line", async () => {
    expect(await scan({ "a.ts": "const a = 1 // note" })).toEqual([
      "a.ts:1 comment const a = 1 // note",
    ]);
  });
});

describe("hash style", () => {
  test("finds a trailing comment and skips the shebang", async () => {
    expect(
      await scan({
        "a.sh": ["#!/bin/sh", "# leading", 'echo "a#b" # trailing', ""].join("\n"),
      }),
    ).toEqual(["a.sh:2 comment # leading", 'a.sh:3 comment echo "a#b" # trailing']);
  });

  test("a hash inside a quoted value is not a comment", async () => {
    expect(
      await scan({
        "a.yml": ["# real", "url: http://example.com#frag", "key: value # trailing", ""].join("\n"),
      }),
    ).toEqual(["a.yml:1 comment # real", "a.yml:3 comment key: value # trailing"]);
  });

  test("a hash inside a triple quoted string is not a comment", async () => {
    expect(
      await scan({
        "a.py": ["#!/usr/bin/env python3", 'r = """', "# not a comment", '"""', "# real", ""].join(
          "\n",
        ),
      }),
    ).toEqual(["a.py:5 comment # real"]);
  });

  test("a hash glued to a value is not a comment", async () => {
    expect(await scan({ "a.py": "x = 1#glued\n# real\n" })).toEqual(["a.py:2 comment # real"]);
  });
});

describe("c and c++", () => {
  test("inventories // and /* */ comments in C and C++ files", async () => {
    expect(
      await scan({
        "main.cpp": "// entry point\nint main() { return 0; }\n",
        "grid.hpp": "/** boundary */\n#pragma once\n",
        "legacy.c": "/* old */\nint x;\n",
        "legacy.h": "// header\n",
      }),
    ).toEqual([
      "main.cpp:1 comment // entry point",
      "grid.hpp:1 doc /** boundary */",
      "legacy.c:1 comment /* old */",
      "legacy.h:1 comment // header",
    ]);
  });

  test("a directory scan includes C and C++ sources", async () => {
    const root = await scratchRoot();
    await Bun.write(`${root}/src/main.cpp`, "// cpp note\n");
    await Bun.write(`${root}/src/head.hpp`, "// hpp note\n");
    await Bun.write(`${root}/run.sh`, "# shell note\n");

    const page = await execute(root, ["."]);

    expect(page.hits.map((hit) => hit.file)).toEqual(["run.sh", "src/head.hpp", "src/main.cpp"]);
    expect(page.empty).toEqual([]);
    expect(page.unsupported).toEqual([]);
  });

  test("reads slash-comment languages beyond TypeScript", async () => {
    expect(
      await scan({
        "main.go": "// launcher entry\npackage main\n",
        "lib.rs": "/// crate doc\npub fn run() {}\n",
      }),
    ).toEqual(["main.go:1 comment // launcher entry", "lib.rs:1 doc /// crate doc"]);
  });

  test("a both-style file keeps hash, slash, and block hits", async () => {
    expect(
      await scan({
        "main.hcl": [
          "# hash note",
          "// slash note",
          "/* block note */",
          'resource "x" {}',
          "",
        ].join("\n"),
      }),
    ).toEqual([
      "main.hcl:1 comment # hash note",
      "main.hcl:2 comment // slash note",
      "main.hcl:3 comment /* block note */",
    ]);
  });

  test("inventories line and doc comments in Blood sources", async () => {
    expect(
      await scan({
        "main.blood": "// entry\n/// doc\nfn main() -> u8 { 0 }\n",
      }),
    ).toEqual(["main.blood:1 comment // entry", "main.blood:2 doc /// doc"]);
  });
});

describe("python docstrings", () => {
  test("inventories module and function docstrings as doc hits", async () => {
    expect(
      await scan({
        "parser.py": [
          '"""Parse namelists.',
          "",
          "Second line.",
          '"""',
          "def run():",
          '    """Run the parser."""',
          "    pass",
          "",
        ].join("\n"),
      }),
    ).toEqual([
      'parser.py:1 doc """Parse namelists.',
      "parser.py:3 doc Second line.",
      'parser.py:4 doc """',
      'parser.py:6 doc """Run the parser."""',
    ]);
  });

  test("a raw-prefixed docstring is a doc hit", async () => {
    expect(await scan({ "a.py": 'r"""raw doc"""\n' })).toEqual(['a.py:1 doc r"""raw doc"""']);
  });
});

describe("well-known extensionless files", () => {
  test("scans Dockerfile, Makefile, and CMakeLists.txt comments", async () => {
    expect(
      await scan({
        Dockerfile: "# syntax=docker/dockerfile:1\nFROM scratch\n",
        "Containerfile.dev": "# dev stage\nFROM base\n",
        Makefile: "# build target\nall:\n\techo ok\n",
        "CMakeLists.txt": "# project\nproject(demo)\n",
      }),
    ).toEqual([
      "Dockerfile:1 comment # syntax=docker/dockerfile:1",
      "Containerfile.dev:1 comment # dev stage",
      "Makefile:1 comment # build target",
      "CMakeLists.txt:1 comment # project",
    ]);
  });

  test("a directory scan finds Dockerfile and Containerfile variants", async () => {
    const root = await scratchRoot();
    await Bun.write(`${root}/docker/Dockerfile`, "# base\nFROM scratch\n");
    await Bun.write(`${root}/docker/Dockerfile.dev`, "# dev stage\nFROM base\n");
    await Bun.write(`${root}/docker/Containerfile`, "# base\nFROM scratch\n");
    await Bun.write(`${root}/docker/Containerfile.dev`, "# dev stage\nFROM base\n");

    const page = await execute(root, ["."]);

    expect(page.hits.map((hit) => `${hit.file}:${hit.line}`)).toEqual([
      "docker/Containerfile:1",
      "docker/Containerfile.dev:1",
      "docker/Dockerfile:1",
      "docker/Dockerfile.dev:1",
    ]);
  });
});

describe("unsupported targets", () => {
  test("names an unsupported direct file in unsupported instead of empty", async () => {
    const page = await run({ "a.md": "# not a target\n", "b.json": '{ "a": 1 }\n' });

    expect(page.hits).toEqual([]);
    expect(page.empty).toEqual([]);
    expect(page.unsupported).toEqual(["a.md", "b.json"]);
    expect(page.scanned).toBe(0);
  });

  test("emptiness of a supported file stays distinct from unsupported", async () => {
    const page = await run({ "a.ts": "const a = 1\n", "b.md": "# prose\n" });

    expect(page.empty).toEqual(["a.ts"]);
    expect(page.unsupported).toEqual(["b.md"]);
  });
});

describe("suppressions", () => {
  test("classifies every rule the description names", async () => {
    expect(
      await scan({
        "a.ts": [
          "// eslint-disable-next-line no-explicit-any",
          "// @ts-expect-error",
          "// @ts-nocheck",
          "const a = 1 // @ts-ignore",
          "const b = 2 /* prettier-ignore */",
          "const c = 3 // biome-ignore lint/style/useConst: x",
          "const d = 4 // TODO: not a suppression",
          "",
        ].join("\n"),
      }),
    ).toEqual([
      "a.ts:1 suppression // eslint-disable-next-line no-explicit-any",
      "a.ts:2 suppression // @ts-expect-error",
      "a.ts:3 suppression // @ts-nocheck",
      "a.ts:4 suppression const a = 1 // @ts-ignore",
      "a.ts:5 suppression const b = 2 /* prettier-ignore */",
      "a.ts:6 suppression const c = 3 // biome-ignore lint/style/useConst: x",
      "a.ts:7 comment const d = 4 // TODO: not a suppression",
    ]);
  });

  test("classifies the rules of every language it reads", async () => {
    expect(
      await scan({
        "a.py": [
          "x = 1  # noqa: E501",
          "y = 2  # ruff: noqa: PLC0415",
          "z = 3  # pylint: bare-except",
          "w = 4  # ruff: E501",
          "",
        ].join("\n"),
        "b.sh": ["x=1 # shellcheck disable=SC2086", "y=2 # shellcheck disable", ""].join("\n"),
        "c.rb": ["x = 1 # rubocop:disable Style/Foo", "y = 2 # rubocop:enable Style/Foo", ""].join(
          "\n",
        ),
      }),
    ).toEqual([
      "a.py:1 suppression x = 1  # noqa: E501",
      "a.py:2 suppression y = 2  # ruff: noqa: PLC0415",
      "a.py:3 suppression z = 3  # pylint: bare-except",
      "a.py:4 suppression w = 4  # ruff: E501",
      "b.sh:1 suppression x=1 # shellcheck disable=SC2086",
      "b.sh:2 suppression y=2 # shellcheck disable",
      "c.rb:1 suppression x = 1 # rubocop:disable Style/Foo",
      "c.rb:2 suppression y = 2 # rubocop:enable Style/Foo",
    ]);
  });

  test("a prose mention of a linter is not a suppression", async () => {
    expect(
      await scan({
        "a.sh": ["# shellcheck is happy with this", ""].join("\n"),
        "b.rb": ["# rubocop config lives in .rubocop.yml", ""].join("\n"),
        "c.py": ["# noqa is spelled that way", ""].join("\n"),
      }),
    ).toEqual([
      "a.sh:1 comment # shellcheck is happy with this",
      "b.rb:1 comment # rubocop config lives in .rubocop.yml",
      "c.py:1 suppression # noqa is spelled that way",
    ]);
  });
});

describe("page", () => {
  test("totals count the scope, hits count the page", async () => {
    const page = await run({ "a.ts": "// one\n// two\n// three\n" });
    expect(page.total).toBe(3);
    expect(page.suppressions).toBe(0);
    expect(page.scanned).toBe(1);
    expect(page.truncated).toBe(false);
  });

  test("limit and offset page the hits and set truncated", async () => {
    const page = await run({ "a.ts": "// one\n// two\n// three\n" }, { limit: 1, offset: 1 });
    expect(page.hits.map((hit) => hit.line)).toEqual([2]);
    expect(page.total).toBe(3);
    expect(page.truncated).toBe(true);
  });

  test("scanned counts only files that produced a hit", async () => {
    const page = await run({ "a.ts": "// one\n", "b.ts": "const a = 1\n" });
    expect(page.scanned).toBe(1);
    expect(page.empty).toEqual(["b.ts"]);
  });

  const unreadable = process.getuid?.() === 0 ? test.skip : test;

  unreadable("a bad target lands in errors and the call still succeeds", async () => {
    // The `errors` branch needs a target the scan cannot read. An unreadable
    // file fails the read, and an unreadable directory fails the walk.
    const root = await scratchRoot();
    await Bun.write(`${root}/a.ts`, "// one\n");
    await Bun.write(`${root}/secret.ts`, "// hidden\n");
    await Bun.write(`${root}/denied/inside.ts`, "// hidden\n");
    await Bun.$`chmod 000 ${root}/secret.ts ${root}/denied`.quiet();
    try {
      const page = await execute(root, ["a.ts", "secret.ts", "denied"]);
      expect(page.errors.map((one) => one.target)).toEqual(["secret.ts", "denied"]);
      expect(page.errors[0]?.reason).toContain("EACCES");
      expect(page.errors[1]?.reason).toContain("EACCES");
      expect(page.hits.map((hit) => hit.file)).toEqual(["a.ts"]);
      expect(page.total).toBe(1);
    } finally {
      await Bun.$`chmod 700 ${root}/secret.ts ${root}/denied`.quiet();
    }
  });

  test("file paths are relative to the project directory", async () => {
    const page = await run({ "a.ts": "// one\n" });
    expect(page.hits.map((hit) => hit.file)).toEqual(["a.ts"]);
  });

  test("an unsupported extension produces no hits", async () => {
    expect(await scan({ "a.md": "# not a target\n", "b.json": '{ "a": 1 }\n' })).toEqual([]);
  });

  test("scanning the same input twice gives the same page", async () => {
    const files = { "a.ts": "const a = 1 // note\nconst b = `x` /* two */\n" };
    expect(await scan(files)).toEqual(await scan(files));
  });
});

describe("robustness", () => {
  test("an unterminated string does not throw", async () => {
    expect(await scan({ "a.ts": "const a = 'open\nconst b = 1 // note\n" })).toEqual([
      "a.ts:2 comment const b = 1 // note",
    ]);
  });

  test("a broken file still reports its comments", async () => {
    expect(await scan({ "a.ts": "const a = {\n// note\n" })).toEqual(["a.ts:2 comment // note"]);
  });

  test("empty and marker free input produces no hits", async () => {
    expect(await scan({ "a.ts": "", "b.py": "\n\n\n" })).toEqual([]);
  });
});

describe("this repository", () => {
  test("scanning every source file finds no hit that is not a comment", async () => {
    // The repo root, not this directory. Every source folder is listed here, so a
    // new one has to be added or the check goes quiet. `eval` is in the list
    // because it is in-repo TypeScript a maintainer reads, not because it ships:
    // package.json's `files` keeps it out of the tarball, which npm pack confirms.
    const root = `${import.meta.dir}/../..`;
    const sources = ["agents", "commands", "eval", "skills", "tools"].map((f) => `${root}/${f}`);
    const files: Record<string, string> = {};
    for (const folder of sources) {
      for await (const entry of new Bun.Glob("**/*.{ts,py,sh,yml,yaml,toml}").scan({
        cwd: folder,
      })) {
        if (entry.split("/").some((part) => part === "node_modules")) continue;
        const name = `${folder.split("/").at(-1)}/${entry}`;
        files[name] = await Bun.file(`${folder}/${entry}`).text();
      }
    }
    expect(Object.keys(files).length).toBeGreaterThan(10);

    const page = await run(files, { limit: 10_000 });
    expect(page.errors).toEqual([]);

    const perFile = new Map<string, Array<number>>();
    for (const hit of page.hits) {
      const lines = perFile.get(hit.file) ?? [];
      const previous = lines.at(-1);
      expect(previous === undefined || previous < hit.line).toBe(true);
      expect(hit.text.length).toBeGreaterThan(0);
      lines.push(hit.line);
      perFile.set(hit.file, lines);
    }

    for (const hit of page.hits) {
      if (hit.kind === "doc") continue;
      expect(hit.text).toMatch(/(^|\s)(\/\/|\/\*|\*\/|\*|#)/);
    }

    expect(page.total).toBe(page.hits.length);
    expect(page.truncated).toBe(false);
  });
});

describe("optionalKey wire boundary", () => {
  test("input optionals: absent decodes and encodes, explicit undefined refuses both ways", () => {
    expect(Schema.decodeUnknownOption(Input)({ targets: [] })._tag).toBe("Some");
    for (const field of ["limit", "offset"]) {
      expect(Schema.decodeUnknownOption(Input)({ targets: [], [field]: undefined })._tag).toBe(
        "None",
      );
    }
    const encoded = Schema.encodeSync(Input)({ targets: [] }) as Record<string, unknown>;
    expect("limit" in encoded).toBe(false);
    expect("offset" in encoded).toBe(false);
    expect(() => Schema.encodeSync(Input)({ targets: [], limit: undefined } as never)).toThrow();
    expect(() => Schema.encodeSync(Input)({ targets: [], offset: undefined } as never)).toThrow();
  });
});

describe("stat failure reasons", () => {
  test("a missing target keeps the plain ENOENT reason", async () => {
    const root = await scratchRoot();
    const page = await execute(root, ["nope.ts"]);
    expect(page.errors).toEqual([{ target: "nope.ts", reason: "no such file or directory" }]);
  });

  test("a target under a denied directory keeps the real cause", async () => {
    const root = await scratchRoot();
    await Bun.write(`${root}/denied/inside.ts`, "// hidden\n");
    await Bun.$`chmod 000 ${root}/denied`.quiet();
    try {
      const page = await execute(root, ["denied/inside.ts"]);
      expect(page.errors[0]?.reason).toContain("EACCES");
    } finally {
      await Bun.$`chmod 700 ${root}/denied`.quiet();
    }
  });

  test("a path through a file keeps the real ENOTDIR cause", async () => {
    const root = await scratchRoot();
    await Bun.write(`${root}/a.ts`, "// one\n");
    const page = await execute(root, ["a.ts/child"]);
    expect(page.errors[0]?.reason).toContain("ENOTDIR");
  });
});
