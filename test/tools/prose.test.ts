import { describe, expect, test } from "bun:test";
import { type Plugin, Tool } from "@opencode/plugin/effect";
import { AbsolutePath } from "@opencode/schema/schema";
import { Cause, Effect, Exit, Fiber, Layer, Schema } from "effect";
import { Process } from "#tools/process";
import { Input, Output, prose, proseLayer } from "../../tools/definitions/prose";
import { countWords, lint, sentences } from "../../tools/definitions/prose/rules";
import { routingAppLayer } from "../../tools/definitions/routing";
import { Routing } from "../../tools/definitions/routing/service";
import { toolContext } from "../tool-context";

/**
 * The rules are an instrument, and an instrument nobody checked is a claim.
 * Each test names the rule it pins, so a failure says which STE rule moved.
 */

const stubRouting = Layer.succeed(Routing)({
  resolve: () => Effect.die(new Error("resolve must not run")),
  tables: () => Effect.die(new Error("tables must not run")),
  catalogue: () => Effect.die(new Error("catalogue must not run")),
  dictionaryPath: () => Effect.succeed(undefined),
});

const toolFor = (directory: string, ctx?: Plugin.Context) =>
  prose(
    Effect.runSync(
      Effect.scoped(
        Effect.gen(function* () {
          const routingLayer = ctx === undefined ? stubRouting : routingAppLayer(ctx);
          return yield* Layer.build(
            proseLayer(AbsolutePath.make(directory)).pipe(
              Layer.provideMerge(Layer.mergeAll(routingLayer, Process.layer)),
            ),
          );
        }),
      ),
    ),
  );

const PASSIVE_VOICE_BASELINE = 312;

describe("prose input schema", () => {
  const decode = (payload: unknown) => Schema.decodeUnknownOption(toolFor("/").input)(payload)._tag;

  test("refuses a negative or fractional limit and offset", () => {
    expect(decode({})).toBe("Some");
    expect(decode({ limit: 0, offset: 0 })).toBe("Some");
    expect(decode({ limit: -1 })).toBe("None");
    expect(decode({ limit: 1.5 })).toBe("None");
    expect(decode({ offset: -1 })).toBe("None");
    expect(decode({ offset: 1.5 })).toBe("None");
  });
});

const rules = (text: string) => lint(text).map((f) => f.rule);
const hard = (text: string) =>
  lint(text)
    .filter((f) => f.level === "hard")
    .map((f) => f.rule);

describe("sentence splitting", () => {
  test("splits on a full stop followed by a capital", () => {
    expect(sentences("Read the file. Then close it.")).toEqual([
      "Read the file.",
      "Then close it.",
    ]);
  });

  test("a version is not two sentences", () => {
    // `1.2.3`, never this repository's own version. The rule under test is the digit-dot-
    // digit rewrite in `sentences`, and any version-shaped token exercises it, so a fixture
    // carrying a real version number would be one more number to bump and one more chance
    // to read as a claim about the floor.
    expect(sentences("The floor is 1.2.3. Read the tag.")).toHaveLength(2);
  });

  test("an abbreviation is not a full stop", () => {
    expect(sentences("Read the manual, e.g. the torque spec.")).toHaveLength(1);
  });

  test("a filename is not two sentences", () => {
    expect(sentences("Open index.ts and edit it.")).toHaveLength(1);
  });

  test("splits a second sentence that starts with an inline code span", () => {
    const first = Array.from({ length: 14 }, (_, i) => `alpha${i}`).join(" ");
    const second = Array.from({ length: 14 }, (_, i) => `beta${i}`).join(" ");
    expect(hard(`${first}. \`code\` ${second}.`)).not.toContain("long-sentence");
    expect(sentences(`${first}. \`second\` ${second}.`)).toHaveLength(2);
  });
});

describe("word counting under STE 8.4 to 8.7", () => {
  test("an inline code span counts as one word, not as its parts", () => {
    expect(countWords("run `bun test` now")).toBe(3);
  });

  test("a hyphenated compound counts as one word", () => {
    expect(countWords("a well-known rule")).toBe(3);
  });

  test("a multi-word snippet does not trip the 25-word cap", () => {
    const snippet = `\`${Array.from({ length: 40 }, (_, i) => `token${i}`).join(" ")}\``;
    expect(hard(`Run ${snippet} now.`)).not.toContain("long-sentence");
  });
});

describe("hard rules", () => {
  test("STE 8.1 semicolon", () => {
    expect(hard("The agent deletes the file; then it logs the path.")).toContain("semicolon");
  });

  test("an em dash is not a semicolon, and STE permits every other mark", () => {
    expect(rules("The fix is one line — and it touches two files.")).not.toContain("semicolon");
  });

  test("STE 9.3 phrasal verb", () => {
    expect(hard("Spin up the job before you read the plan.")).toContain("phrasal-verb");
  });

  test("the noun in `rule out of prose` is not the phrasal verb", () => {
    // Found by the sweep: the pattern matched the noun and reported a defect where
    // there was none. A rule that cries wolf gets ignored, so this holds the line.
    expect(hard("Every structure is a way of moving one rule out of prose.")).not.toContain(
      "phrasal-verb",
    );
    expect(hard("The tests rule out the theory.")).toContain("phrasal-verb");
  });

  test("STE 3.7 nominalization", () => {
    expect(hard("It performs an analysis of the log.")).toContain("nominalization");
  });

  test("a marketing adjective is a claim with no measurement", () => {
    expect(hard("The wrapper is robust and fast.")).toContain("marketing-adjective");
  });

  test("the 25-word descriptive cap is hard", () => {
    const long = Array.from({ length: 26 }, (_, i) => `word${i}`).join(" ");
    const findings = lint(`${long}.`);
    expect(findings.map((f) => f.rule)).toContain("long-sentence");
    const longFinding = findings.find((f) => f.rule === "long-sentence");
    expect(longFinding?.text).toStartWith("26 words (word0 word1");
    expect(longFinding?.text).toMatch(/\.\.\.|…\)$/);
  });

  test("25 words exactly passes", () => {
    const exact = Array.from({ length: 25 }, (_, i) => `word${i}`).join(" ");
    expect(hard(`${exact}.`)).not.toContain("long-sentence");
  });
});

describe("advisory rules never fail a run", () => {
  test("STE 3.6 passive voice is reported", () => {
    expect(rules("queries are validated by the compiler")).toContain("passive-voice");
  });

  test("passive voice is not a hard finding", () => {
    expect(hard("queries are validated by the compiler")).not.toContain("passive-voice");
  });

  test("STE 3.2 present perfect is reported", () => {
    expect(rules("I have verified the claim at source.")).toContain("present-perfect");
  });

  test("it is still not a hard finding", () => {
    expect(hard("I have verified the claim at source.")).not.toContain("present-perfect");
  });

  test("a modal or conditional perfect is a different form", () => {
    // Four of these turned up in the sweep. No simple past carries the meaning, so
    // the rule reads past the modal instead of asking for worse prose.
    expect(rules("The diff you might have written costs minutes.")).not.toContain(
      "present-perfect",
    );
    expect(rules("That is what asking once would have given you.")).not.toContain(
      "present-perfect",
    );
    expect(rules("The shape should have made the bug impossible.")).not.toContain(
      "present-perfect",
    );
  });
});

describe("modality is content, never flagged", () => {
  test("may, might and could produce no finding of any kind", () => {
    expect(
      lint("The job may have failed and could still be running, so it might need a retry."),
    ).toEqual([]);
  });

  test("a hedge next to a real violation still reports only the violation", () => {
    expect(rules("It may be seamless; the cause is unknown.")).toEqual([
      "semicolon",
      "marketing-adjective",
    ]);
  });
});

describe("markdown structure is not prose", () => {
  test("a fenced code block is skipped", () => {
    expect(lint("```ts\nconst a = 1; // ;;; seamless spin up\n```")).toEqual([]);
  });

  test("a table row is skipped", () => {
    expect(lint("| Rule | Why |\n| --- | --- |\n| x | it is seamless; spin up |")).toEqual([]);
  });

  test("an inline code span is not scanned for prose rules", () => {
    expect(lint("Run `a; b -- c` first.")).not.toContain("semicolon");
  });

  test("a list marker alone is not a sentence", () => {
    expect(lint("- \n1. \n* ")).toEqual([]);
  });

  test("bold prose is linted, not treated as structure", () => {
    expect(rules("**This is seamless; robust.**")).toEqual([
      "semicolon",
      "marketing-adjective",
      "marketing-adjective",
    ]);
  });

  test("italic prose is linted, not treated as structure", () => {
    expect(rules("*This is seamless; robust.*")).toEqual([
      "semicolon",
      "marketing-adjective",
      "marketing-adjective",
    ]);
    expect(rules("_This is seamless; robust._")).toEqual([
      "semicolon",
      "marketing-adjective",
      "marketing-adjective",
    ]);
  });

  test("an emphasized continuation inside a list item is linted", () => {
    expect(rules("- The tool reads:\n  **This is seamless; robust.**")).toEqual([
      "semicolon",
      "marketing-adjective",
      "marketing-adjective",
    ]);
  });

  test("a real list item and a heading are still skipped", () => {
    expect(lint("- item\n* item\n+ item\n1. item")).toEqual([]);
    expect(lint("# This is seamless; robust.")).toEqual([]);
    expect(lint("###### This is seamless; robust.")).toEqual([]);
  });

  test("a code span that wraps a line break is one span", () => {
    // The semicolon is inside a TypeScript discriminant, not in prose.
    const text = ['`{ kind: "open" } | { kind: "done";', "at: Date }` cannot be built wrong."].join(
      "\n",
    );
    expect(hard(text)).not.toContain("semicolon");
  });
});

describe("the disabled set silences a rule by name", () => {
  test("disabling semicolon leaves every other rule running", () => {
    const findings = lint("It is seamless; spin up.", new Set(["semicolon"]));
    expect(findings.map((f) => f.rule).sort()).toEqual(["marketing-adjective", "phrasal-verb"]);
  });
});

describe("clean prose reports nothing", () => {
  test("the worked example from the standard's own register", () => {
    const text = [
      "The agent deletes the file.",
      "Read the configured strategy.",
      "If the strategy allows automatic resolution, the agent resolves the conflict.",
      "The agent does not resolve the conflict. It reports the conflict for review.",
    ].join("\n");
    expect(lint(text)).toEqual([]);
  });
});

describe("the tool", () => {
  const tool = toolFor(process.cwd());

  test("declares the spectre namespace, so the dotted path resolves", () => {
    expect(tool.options?.namespace).toBe("spectre");
  });

  test("omits pinned, so the inline catalog stays within budget", () => {
    expect(tool.options?.pinned).toBeUndefined();
  });

  test("asks for read permission and never a write", () => {
    expect(tool.options?.permission).toBe("read");
  });

  test("the descriptions name every extension the walk accepts", () => {
    // A reader plans a target list from this text, so an extension the walk
    // accepts but the text omits is a silent surprise.
    const field = tool.input.fields.targets as unknown as {
      ast: { annotations?: { description?: string } };
    };
    const targets = field.ast.annotations?.description ?? "";
    for (const extension of [".md", ".mdx", ".markdown"]) {
      expect(targets).toContain(extension);
      expect(tool.description).toContain(extension);
    }
  });

  test("declares no schema field the boundary rejects", () => {
    // tools/FOR_AGENTS.md measured this at 2.0.18: Int, Finite, NonEmptyString, URL,
    // Natural and Trim all typecheck and are then rejected at call time, and the last
    // two crash the host. A field name cannot prove that, so this reads what the
    // schema actually carries at runtime.
    const rejected = ["Int", "Finite", "NonEmptyString", "URL", "Natural", "Trim"];
    const seen: Array<string> = [];
    const walk = (node: unknown, depth = 0): void => {
      if (depth > 8 || node === null || typeof node !== "object") return;
      if (Array.isArray(node)) {
        node.forEach((one) => {
          walk(one, depth + 1);
        });
        return;
      }
      const record = node as Record<string, unknown>;
      const tag = record.toString ?? record._tag;
      if (typeof tag === "string" && rejected.includes(tag)) seen.push(tag);
      for (const value of Object.values(record)) walk(value, depth + 1);
    };
    walk(tool.input);
    // `output` is optional on Tool.Info, so the guard is a real one: a tool that
    // declares no output declares nothing the boundary could reject.
    if (tool.output !== undefined) walk(tool.output);
    expect(seen).toEqual([]);
  });

  test("keeps the input and the output inside the accepted subset", () => {
    // The same file: a tool that registers is not a tool that runs, and the only
    // proof is a real call. This asserts the shapes the table lists as accepted.
    for (const field of ["targets", "disable", "limit", "offset"]) {
      expect(Object.keys(tool.input.fields)).toContain(field);
    }
    if (tool.output !== undefined) expect(Object.keys(tool.output.fields)).toContain("findings");
  });

  test("rejects an unknown rule name rather than silently ignoring it", async () => {
    // A disabled rule that does not exist is a typo, and a silent no-op would let a
    // caller believe it turned something off.
    // execute takes a call context as well as the input, per Tool.Info at
    // tool.d.ts:75, and this tool never reads it, so the fields are stand-ins.
    const rejected = tool.execute(
      { targets: ["README.md"], disable: ["no-such-rule"] },
      toolContext("ses_test"),
    );
    await expect(Effect.runPromise(rejected)).rejects.toThrow(/unknown rule: no-such-rule/);
  });

  test("an unknown rule is a Tool.Error failure, not a die", async () => {
    // A plain `Error` thrown inside `Effect.promise` becomes a defect, and the
    // host cannot classify a defect as a typed refusal. The call must fail.
    const exit = await Effect.runPromiseExit(
      tool.execute({ targets: ["README.md"], disable: ["no-such-rule"] }, toolContext("ses_test")),
    );
    expect(Exit.isFailure(exit)).toBe(true);
    if (!Exit.isFailure(exit)) throw new Error("expected a failure exit");
    expect(exit.cause.reasons.some((one) => one._tag === "Die")).toBe(false);
    const failure = exit.cause.reasons.find((one) => one._tag === "Fail");
    if (failure === undefined) throw new Error("expected a Fail reason");
    expect(failure.error).toBeInstanceOf(Tool.Error);
    expect((failure.error as Tool.Error).message).toContain("unknown rule: no-such-rule");
  });
});

describe("the set's own prose", () => {
  const call = async (targets: ReadonlyArray<string>, disable?: ReadonlyArray<string>) => {
    const tool = toolFor(process.cwd());
    const result = await Effect.runPromise(
      tool.execute({ targets, disable }, toolContext("ses_test")),
    );
    // `output` is optional on Tool.Info, so a tool that declared none would arrive
    // undefined here. The guard turns that into a readable failure.
    if (result.output === undefined) throw new Error("the tool returned no output");
    return result.output;
  };

  test("the two bodies that carry the rules pass, with the ban list disabled", async () => {
    // grammar names the marketing adjectives on purpose, because the section is the
    // list of words the rule bans. Disabling that one rule is the whole exemption.
    const out = await call(
      ["skills/definitions/grammar", "skills/definitions/communication"],
      ["marketing-adjective"],
    );
    expect(out.hard).toBe(0);
  }, 30_000);

  test("the ban list holds only words the rule bans", async () => {
    // A word added there that the rule does not ban would be a rule that cannot fail.
    const out = await call(["skills/definitions/grammar"]);
    const banned = out.findings.filter((f) => f.rule === "marketing-adjective");
    expect(banned.map((f) => f.text).toSorted()).toEqual(
      [
        "blazing-fast",
        "best-in-class",
        "cutting-edge",
        "effortless",
        "game-changing",
        "robust",
        "seamless",
        "state-of-the-art",
        "world-class",
      ].toSorted(),
    );
  }, 30_000);

  test("the debt is on the books, and no line can add to it quietly", async () => {
    // The whole product surface, not a chosen list of it, so a new file cannot add
    // to the debt quietly. `.spectre/research` is excluded because it is raw
    // evidence, including quoted changelog prose, not product prose.
    //
    // The 14 semicolons, seven long sentences, three present-perfect lines and one
    // phrasal verb surfaced when `isStructural` stopped skipping emphasis-led lines.
    // They are pinned, not rewritten, because that Markdown is outside this change.
    // The nine marketing adjectives are the ban list in `grammar`, which names the
    // words the rule bans. The passive voice is this repo's house style for stating
    // what is true of the code, where the actor is the point of the sentence not its
    // subject, and the rule's own `why` says passive is correct there. The counts are
    // held so a change to any of them is a decision someone made rather than a drift
    // nobody saw.
    //
    // The rule counts per line, so rewrapping a paragraph without changing a word can
    // move this number. Read it as a count of lines, not of sentences.
    // The baseline excludes the `docs/` set: `docs.check` already gates those
    // pages against the template and the same rules, so an unrelated docs edit
    // must not move this count. This test holds the tracked surface only.
    const productDocs = [...new Bun.Glob("**/*.{md,mdx}").scanSync({ cwd: process.cwd() })].filter(
      (path) =>
        !path.startsWith(".spectre/") &&
        !path.startsWith("node_modules/") &&
        !path.startsWith("docs/"),
    );
    const out = await call(productDocs);
    const byRule: Record<string, number> = {};
    for (const f of out.findings) byRule[f.rule] = (byRule[f.rule] ?? 0) + 1;
    expect({
      semicolons: byRule.semicolon ?? 0,
      phrasalVerbs: byRule["phrasal-verb"] ?? 0,
      presentPerfect: byRule["present-perfect"] ?? 0,
      longSentences: byRule["long-sentence"] ?? 0,
      marketingAdjectives: byRule["marketing-adjective"] ?? 0,
      passiveVoice: byRule["passive-voice"] ?? 0,
      otherRules: Object.keys(byRule)
        .filter(
          (r) =>
            ![
              "semicolon",
              "phrasal-verb",
              "present-perfect",
              "long-sentence",
              "marketing-adjective",
              "passive-voice",
            ].includes(r),
        )
        .toSorted(),
    }).toEqual({
      semicolons: 14,
      phrasalVerbs: 1,
      presentPerfect: 3,
      longSentences: 7,
      marketingAdjectives: 9,
      passiveVoice: PASSIVE_VOICE_BASELINE,
      otherRules: [],
    });
  }, 120_000);
});

describe("the configured dictionary", () => {
  test("is read when the tool executes, not when it registers", async () => {
    const temp = (Bun.env.TMPDIR ?? "/tmp").replace(/\/+$/, "");
    const template = `${temp}/spectre-prose.XXXXXX`;
    const root = (await Bun.$`mktemp -d ${template}`.text()).trim();
    const path = `${root}/dictionary.json`;
    await Bun.write(
      path,
      JSON.stringify({
        meta: { issue: "9" },
        entries: [{ headword: "CHECK (n)", pos: "n", approved: true, page: "1" }],
      }),
    );
    let reads = 0;
    const stubRouting = Layer.succeed(Routing)({
      resolve: () => Effect.die(new Error("resolve must not run")),
      tables: () => Effect.die(new Error("tables must not run")),
      catalogue: () => Effect.die(new Error("catalogue must not run")),
      dictionaryPath: () => {
        reads += 1;
        return Effect.succeed(path);
      },
    });
    const tool = prose(
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            return yield* Layer.build(
              proseLayer(AbsolutePath.make(root)).pipe(
                Layer.provideMerge(Layer.mergeAll(stubRouting, Process.layer)),
              ),
            );
          }),
        ),
      ),
    );

    expect(reads).toBe(0);
    const result = await Effect.runPromise(
      tool.execute({ words: ["check"] }, toolContext("ses_test")),
    );

    expect(reads).toBe(1);
    expect(result.output?.dictionary?.path).toBe(path);
    expect(result.output?.rulings[0]?.verdict).toBe("approved");
    expect(() => Schema.encodeSync(Output)(result.output as never)).not.toThrow();
    expect(result.output?.dictionary && "problem" in result.output.dictionary).toBe(false);

    const unknown = await Effect.runPromise(
      tool.execute({ words: ["grommet"] }, toolContext("ses_test")),
    );
    expect("pos" in (unknown.output?.rulings[0] ?? {})).toBe(false);
    expect(() => Schema.encodeSync(Output)(unknown.output as never)).not.toThrow();
  });

  test("a words call takes the main worktree from the host, not git", async () => {
    const temp = (Bun.env.TMPDIR ?? "/tmp").replace(/\/+$/, "");
    const template = `${temp}/spectre-prose-host.XXXXXX`;
    const root = (await Bun.$`mktemp -d ${template}`.text()).trim();
    const mainDir = `${root}/main`;
    const linkedDir = `${root}/linked`;
    const path = `${mainDir}/dictionary.json`;
    await Bun.write(
      path,
      JSON.stringify({
        meta: { issue: "9" },
        entries: [{ headword: "CHECK (n)", pos: "n", approved: true }],
      }),
    );
    await Bun.write(`${mainDir}/spectre.json`, JSON.stringify({ dictionary: "dictionary.json" }));
    await Bun.write(`${linkedDir}/.git`, "gitdir: nowhere\n");

    const saved = Bun.env.OPENCODE_CONFIG_DIR;
    Bun.env.OPENCODE_CONFIG_DIR = `${root}/global`;
    try {
      const ctx = {
        location: {
          directory: linkedDir,
          project: { id: "proj_prose", directory: linkedDir, canonical: mainDir },
        },
        vcs: { status: () => Effect.succeed({ location: {}, data: [] }) },
      } as unknown as Plugin.Context;
      const tool = toolFor(linkedDir, ctx);
      const result = await Effect.runPromise(
        tool.execute({ words: ["check"] }, toolContext("ses_test")),
      );

      expect(result.output?.dictionary?.path).toBe(path);
      expect(result.output?.rulings[0]?.verdict).toBe("approved");
    } finally {
      if (saved === undefined) delete Bun.env.OPENCODE_CONFIG_DIR;
      else Bun.env.OPENCODE_CONFIG_DIR = saved;
    }
  });
});

describe("with no dictionary configured", () => {
  const bare = toolFor(process.cwd());

  const call = async (input: Parameters<typeof bare.execute>[0]) => {
    const result = await Effect.runPromise(bare.execute(input, toolContext("ses_test")));
    if (result.output === undefined) throw new Error("the tool returned no output");
    return result.output;
  };

  test("the structural half runs with no dictionary at all", async () => {
    // The six structural rules need no word list. A caller with no `dictionary` in
    // spectre.json still gets them, which is the whole point of splitting them.
    const out = await call({ targets: ["skills/definitions/grammar/SKILL.md"] });
    expect(out.findings.length).toBeGreaterThan(0);
    expect(out.rulings).toEqual([]);
    expect(out.dictionary).toBeUndefined();
  }, 30_000);

  test("asking about words with no dictionary is not an error and not an answer", async () => {
    // Silently returning `unknown` for every word would look like a verdict. An
    // empty `rulings` with no `dictionary` block says the question was not answerable.
    const out = await call({ words: ["check", "secure", "grommet"] });
    expect(out.rulings).toEqual([]);
    expect(out.dictionary).toBeUndefined();
    expect(out.errors).toEqual([]);
  }, 30_000);

  test("targets may be omitted, so a words-only call does not read the tree", async () => {
    const out = await call({ words: ["check"] });
    expect(out.findings).toEqual([]);
    expect(out.scanned).toBe(0);
  }, 30_000);

  test("inline text is linted in memory without writing a scratch file", async () => {
    const dirty = await call({ text: "It is seamless; spin up." });
    expect(dirty.hard).toBe(3);
    expect(dirty.findings.map((f) => f.file)).toEqual(["<text>", "<text>", "<text>"]);

    const clean = await call({ text: "The tool reads the file." });
    expect(clean.hard).toBe(0);
    expect(clean.empty).toEqual(["<text>"]);
  });

  test("output encodes through Output when no dictionary answers", async () => {
    // The host encodes every tool result through the declared output schema
    // before return. Reading `dictionary` back gives undefined for a missing
    // key and for an explicit undefined alike, so only the encode tells them apart.
    const shapes = [
      { targets: ["skills/definitions/grammar/SKILL.md"] },
      { text: "Run the bench. The gate fails on a regression." },
      { text: "Run the bench.", dictionary: "/nonexistent/dictionary.json" },
      { words: ["check"] },
    ];
    for (const input of shapes) {
      const out = await call(input);
      const encoded = Schema.encodeSync(Output)(out as never);
      expect("dictionary" in encoded).toBe(false);
    }
  }, 30_000);
});

describe("optionalKey wire boundary", () => {
  test("input optionals: absent decodes and encodes, explicit undefined refuses both ways", () => {
    expect(Schema.decodeUnknownOption(Input)({})._tag).toBe("Some");
    for (const field of ["targets", "text", "disable", "words", "dictionary", "limit", "offset"]) {
      expect(Schema.decodeUnknownOption(Input)({ [field]: undefined })._tag).toBe("None");
    }
    const encoded = Schema.encodeSync(Input)({}) as Record<string, unknown>;
    for (const field of ["targets", "text", "disable", "words", "dictionary", "limit", "offset"]) {
      expect(field in encoded).toBe(false);
    }
    expect(() => Schema.encodeSync(Input)({ limit: undefined } as never)).toThrow();
  });

  test("output optionals encode absent and refuse explicit undefined", () => {
    const out = {
      findings: [],
      errors: [],
      empty: [],
      hard: 0,
      advisory: 0,
      total: 0,
      scanned: 0,
      truncated: false,
      rulings: [],
    };
    expect(() => Schema.encodeSync(Output)(out as never)).not.toThrow();
    expect(() => Schema.encodeSync(Output)({ ...out, dictionary: undefined } as never)).toThrow();
  });
});

describe("unreadable files and nested optionals", () => {
  test("an unreadable file is a named error row and does not also read as empty", async () => {
    const dir =
      await Bun.$`mktemp -d ${(Bun.env.TMPDIR ?? "/tmp") + "/spectre-prose-unreadable-XXXXXX"}`
        .text()
        .then((s) => s.trim());
    await Bun.write(`${dir}/secret.md`, "Fix the parser; it is broken now.\n");
    await Bun.$`chmod 000 ${dir}/secret.md`.quiet();
    try {
      const res = await Effect.runPromise(
        toolFor(dir).execute({ targets: ["."] }, toolContext("ses_test")),
      );
      expect(res.output?.errors).toHaveLength(1);
      expect(res.output?.errors[0]?.target).toBe("secret.md");
      expect(res.output?.empty).toEqual([]);
    } finally {
      await Bun.$`chmod 644 ${dir}/secret.md`.quiet();
      await Bun.$`rm -rf ${dir}`.quiet();
    }
  });

  test("ruling pos and dictionary problem refuse explicit undefined on decode and encode", () => {
    const ruling = {
      word: "check",
      verdict: "approved",
      headword: "CHECK",
      approvedFor: ["n"],
      alternatives: [],
      meaning: "",
      page: "1",
      alsoNotApprovedFor: [],
    };
    const withProblem = {
      findings: [],
      errors: [],
      empty: [],
      hard: 0,
      advisory: 0,
      total: 0,
      scanned: 0,
      truncated: false,
      rulings: [ruling],
      dictionary: { path: "/d.json", issue: "9", entries: 1 },
    };
    expect(Schema.decodeUnknownOption(Output)(withProblem)._tag).toBe("Some");
    expect(
      Schema.decodeUnknownOption(Output)({
        ...withProblem,
        rulings: [{ ...ruling, pos: undefined }],
      })._tag,
    ).toBe("None");
    expect(
      Schema.decodeUnknownOption(Output)({
        ...withProblem,
        dictionary: { path: "/d.json", issue: "9", entries: 1, problem: undefined },
      })._tag,
    ).toBe("None");
    expect(() => Schema.encodeSync(Output)(withProblem as never)).not.toThrow();
    expect(() =>
      Schema.encodeSync(Output)({
        ...withProblem,
        rulings: [{ ...ruling, pos: undefined }],
      } as never),
    ).toThrow();
    expect(() =>
      Schema.encodeSync(Output)({
        ...withProblem,
        dictionary: { path: "/d.json", issue: "9", entries: 1, problem: undefined },
      } as never),
    ).toThrow();
    expect(() =>
      Schema.encodeSync(Output)({
        ...withProblem,
        rulings: [{ ...ruling, pos: "n" }],
        dictionary: { path: "/d.json", issue: "9", entries: 1, problem: "bad file" },
      } as never),
    ).not.toThrow();
  });

  test("interrupting the dictionary read surfaces as interruption", async () => {
    const stubRouting = Layer.succeed(Routing)({
      resolve: () => Effect.die(new Error("resolve must not run")),
      tables: () => Effect.die(new Error("tables must not run")),
      catalogue: () => Effect.die(new Error("catalogue must not run")),
      dictionaryPath: () => Effect.never,
    });
    const built = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          return yield* Layer.build(
            proseLayer(AbsolutePath.make(process.cwd())).pipe(
              Layer.provideMerge(Layer.mergeAll(stubRouting, Process.layer)),
            ),
          );
        }),
      ),
    );
    const fiber = await Effect.runPromise(
      Effect.forkDetach(prose(built).execute({ words: ["check"] }, toolContext("ses_test"))),
    );
    await Effect.runPromise(Fiber.interrupt(fiber));
    const exit = await Effect.runPromise(Fiber.await(fiber));
    expect(Exit.isFailure(exit) && Cause.hasInterrupts(exit.cause)).toBe(true);
  });
});
