import { describe, expect, test } from "bun:test";
import { Effect, Schema } from "effect";
import { pr } from "../../tools/definitions/pr";
import { DESCRIPTION, type Fields, Input, Output } from "../../tools/definitions/pr/fields";
import { lint } from "../../tools/definitions/pr/lint";
import { compose, composeCommit } from "../../tools/definitions/pr/render";

const fields = (over: Partial<Fields> = {}): Fields => ({
  type: "feat",
  scope: "spectre",
  subject: "compose the pull request title from fields",
  summary: "Agents wrote pull requests by hand, so the shape of one was whatever the run produced.",
  review: "Is the lint fail-closed, or does it only warn?",
  scopeItems: ["tools/definitions/pr/render.ts"],
  validation: [
    { check: "bun test test/pr", result: "38 pass, 0 fail" },
    { check: "ripwire . --quality-delta", result: "regressions=0 gating=0" },
    { check: "ripwire . --affected=tools/definitions/pr", result: "tests=30 reached=168" },
  ],
  risk: "Adds a tool. Reverting the folder removes it.",
  ...over,
});

describe("the composition is the literal bytes", () => {
  test("the title is type, scope and subject with no trailing period", () => {
    expect(compose(fields()).title).toBe(
      "feat(spectre): compose the pull request title from fields",
    );
  });

  test("a breaking field puts `!` before the colon", () => {
    const draft = compose(
      fields({ breaking: "The input field `body` is gone. Pass `fields` instead." }),
    );
    expect(draft.title).toBe("feat(spectre)!: compose the pull request title from fields");
    expect(draft.body).toContain(
      "## Breaking Changes\n\nThe input field `body` is gone. Pass `fields` instead.",
    );
  });

  test("an absent optional leaves its heading out rather than filling it", () => {
    expect(compose(fields()).body).not.toContain("## Tradeoffs");
    expect(
      compose(
        fields({
          tradeoffs: "A field beats a free-text body, because the shape is then the tool's.",
        }),
      ).body,
    ).toContain("## Tradeoffs");
  });

  test("the merge gate is unticked, so no run can report an approval it did not read", () => {
    const { body } = compose(fields());
    expect(body).toContain("## Merge Gate\n\n- [ ] Explicit direct user approval is recorded.");
    expect(body).not.toContain("- [x]");
  });

  test("a validation entry renders as a check and what it returned", () => {
    expect(compose(fields()).body).toContain(
      "## Validation\n\n- bun test test/pr → 38 pass, 0 fail",
    );
  });

  test("each measurement gets its own validation row, with the output quoted", () => {
    const { body } = compose(
      fields({
        validation: [
          { check: "bun test test/pr", result: "38 pass, 0 fail" },
          { check: "ripwire . --quality-delta", result: "regressions=0 gating=0" },
          { check: "ripwire . --affected=tools/definitions/pr", result: "tests=30 reached=168" },
        ],
      }),
    );
    expect(body).toContain("- bun test test/pr → 38 pass, 0 fail");
    expect(body).toContain("- ripwire . --quality-delta → regressions=0 gating=0");
    expect(body).toContain("- ripwire . --affected=tools/definitions/pr → tests=30 reached=168");
  });

  test("the tool's own example names both measurements, so a caller sees them", () => {
    expect(DESCRIPTION).toContain("ripwire . --quality-delta");
    expect(DESCRIPTION).toContain("ripwire . --affected=");
    expect(DESCRIPTION).toContain("A branch that changed no code file");
  });

  test("the same fields compose to the same bytes twice", () => {
    expect(compose(fields())).toEqual(compose(fields()));
  });

  test("a closes field renders the keyword under its own heading before the merge gate", () => {
    const { body } = compose(fields({ closes: [255] }));
    expect(body).toContain("## Closes\n\nFixes #255\n\n## Merge Gate");
  });

  test("several issues each carry their own keyword on one line", () => {
    expect(compose(fields({ closes: [255, 256, 257] })).body).toContain(
      "## Closes\n\nFixes #255, fixes #256, fixes #257",
    );
  });

  test("a repeated issue renders once", () => {
    const { body } = compose(fields({ closes: [255, 255] }));
    expect(body).toContain("## Closes\n\nFixes #255\n");
    expect(body).not.toContain("fixes #255");
  });

  test("a reordered list composes the same body, so a retry does not PATCH", () => {
    expect(compose(fields({ closes: [257, 255] }))).toEqual(
      compose(fields({ closes: [255, 257] })),
    );
    expect(compose(fields({ closes: [257, 255] })).body).toContain("Fixes #255, fixes #257");
  });

  test("no closes field and an empty list both leave the section out", () => {
    expect(compose(fields()).body).not.toContain("## Closes");
    expect(compose(fields({ closes: [] })).body).not.toContain("## Closes");
  });
});

const rules = (over: Partial<Fields> = {}) =>
  lint(fields(over), compose(fields(over))).map((one) => one.rule);

describe("the lint is fail-closed and each rule is reachable", () => {
  test("well-formed fields clear every rule", () => {
    expect(rules()).toEqual([]);
  });

  test("a title over 72 characters is refused", () => {
    expect(
      rules({ subject: "compose the pull request title and the body and the merge gate together" }),
    ).toContain("title-length");
  });

  test("a subject with a final period is refused", () => {
    expect(rules({ subject: "compose the pull request." })).toContain("title-period");
  });

  test("two clauses in one subject are a split that failed", () => {
    expect(rules({ subject: "compose the title and the body" })).toContain("title-one-clause");
    expect(rules({ subject: "compose the title; drop the old body" })).toContain(
      "title-one-clause",
    );
    expect(rules({ subject: "compose the title, drop the old body" })).toContain(
      "title-one-clause",
    );
  });

  test("a scope that is not a lowercase noun is refused", () => {
    expect(rules({ scope: "Spectre" })).toContain("scope-lowercase");
  });

  test("an empty scope list names no symbol, so it is refused", () => {
    expect(rules({ scopeItems: [] })).toContain("scope-items");
  });

  test("no validation entry is not good news, it is no evidence", () => {
    expect(rules({ validation: [] })).toContain("validation-evidence");
  });

  test("a commit SHA in the body is refused, because git log holds that text", () => {
    expect(rules({ risk: "Reverts abc1234def5678." })).toContain("body-no-sha");
  });

  test("a numbered list is a changelog in a pull request's clothes", () => {
    expect(rules({ risk: "1. first commit\n2. second commit" })).toContain("body-no-commit-list");
  });

  test("a summary that runs to several paragraphs is allowed, because readable prose needs them", () => {
    expect(rules({ summary: "First paragraph.\n\nSecond paragraph.\n\nThird." })).not.toContain(
      "summary-carries-a-heading",
    );
  });

  test("a summary that brings its own heading is refused", () => {
    expect(rules({ summary: "## Summary\n\nFirst paragraph." })).toContain(
      "summary-carries-a-heading",
    );
  });

  test("the body writes the Summary heading, so a reader can stop at the first one", () => {
    const body = compose(fields()).body;
    expect(body.startsWith("## Summary\n\n")).toBe(true);
    expect(body).toContain("## Review");
  });

  test("an optional filled with `None.` is refused, and the rule is about that word", () => {
    expect(rules({ tradeoffs: "None." })).toContain("tradeoffs-not-none");
    expect(rules({ breaking: "none" })).toContain("breaking-not-none");
  });

  test("a body over forty lines is refused", () => {
    // A scope list is what actually pushes a body past the limit, so it is the list that
    // grows: one bullet per line, which is how a reviewer reads it.
    const many = Array.from({ length: 45 }, (_, at) => `tools/definitions/pr/file-${at}.ts`);
    expect(rules({ scopeItems: many })).toContain("body-length");
  });

  test("a body at the limit is not refused, so the rule has an edge", () => {
    const body = compose(fields()).body;
    expect(body.split("\n").length).toBeLessThan(40);
    expect(rules()).toEqual([]);
  });

  test("a closes section fits under the line cap", () => {
    const body = compose(fields({ closes: [255] })).body;
    expect(body.split("\n").length).toBeLessThan(40);
    expect(rules({ closes: [255] })).toEqual([]);
  });

  test("all optional sections plus closes still fit the line cap", () => {
    const over = {
      tradeoffs: "A free-text body would carry the keyword and lose every other check.",
      breaking: "The input field `body` is gone. Pass `fields` instead.",
      closes: [255],
    };
    const body = compose(fields(over)).body;
    expect(body.split("\n").length).toBeLessThanOrEqual(40);
    expect(body.indexOf("## Breaking Changes")).toBeLessThan(body.indexOf("## Closes"));
    expect(body.indexOf("## Closes")).toBeLessThan(body.indexOf("## Merge Gate"));
    expect(rules(over)).toEqual([]);
  });

  test("the closing line counts against the forty-line cap", () => {
    const items = Array.from({ length: 14 }, (_, at) => `tools/definitions/pr/file-${at}.ts`);
    expect(rules({ scopeItems: items })).toEqual([]);
    expect(rules({ scopeItems: items, closes: [12] })).toContain("body-length");
  });

  test("more than ten issues is refused, because GitHub links at most ten to one pull request", () => {
    expect(rules({ closes: Array.from({ length: 11 }, (_, at) => at + 1) })).toContain(
      "closes-limit",
    );
    expect(rules({ closes: Array.from({ length: 10 }, (_, at) => at + 1) })).toEqual([]);
  });

  test("duplicate issue numbers count once against the limit", () => {
    const ten = Array.from({ length: 10 }, (_, at) => at + 1);
    expect(rules({ closes: [...ten, 1] })).toEqual([]);
  });

  test("a seven digit issue number is a reference, not a commit SHA", () => {
    expect(rules({ closes: [1234567] })).toEqual([]);
  });

  test("a bare seven digit token is still a commit SHA", () => {
    expect(rules({ risk: "Reverts 1234567." })).toContain("body-no-sha");
  });

  test("every finding carries a detail, so a refusal says what to change", () => {
    const found = lint(fields({ subject: "a and b" }), compose(fields({ subject: "a and b" })));
    expect(found.length).toBeGreaterThan(0);
    for (const one of found) {
      expect(one.rule).not.toBe("");
      expect(one.detail).not.toBe("");
    }
  });

  test("hard STE prose violations in author fields fail lint in memory without scratch files", () => {
    expect(rules({ summary: "The agent deletes the file; then it logs the path." })).toContain(
      "prose-semicolon",
    );
    expect(rules({ review: "Does this spin up a second worker?" })).toContain("prose-phrasal-verb");
    expect(rules({ risk: "This seamless migration touches one file." })).toContain(
      "prose-marketing-adjective",
    );
    const tooLong = `${Array.from({ length: 26 }, (_, i) => `word${i}`).join(" ")}.`;
    expect(rules({ summary: tooLong })).toContain("prose-long-sentence");
  });

  test("literal CLI output in validation results is not scanned as author prose", () => {
    expect(
      rules({
        validation: [
          {
            check: "bun test",
            result: "pass; spin up 26 words a b c d e f g h i j k l m n o p q r s t u v w x y z",
          },
          { check: "ripwire . --quality-delta", result: "regressions=0 gating=0" },
          { check: "ripwire . --affected=tools/definitions/pr", result: "tests=2 reached=10" },
        ],
      }),
    ).toEqual([]);
  });

  test("validation requires ripwire quality-delta and affected entries unless a no-code-file note is present", () => {
    expect(
      rules({
        validation: [{ check: "bun test test/pr", result: "38 pass, 0 fail" }],
      }),
    ).toContain("validation-ripwire");

    expect(
      rules({
        validation: [
          { check: "bun test test/pr", result: "38 pass, 0 fail" },
          { check: "ripwire . --quality-delta", result: "regressions=0 gating=0" },
        ],
      }),
    ).toContain("validation-ripwire");

    expect(
      rules({
        validation: [
          { check: "bun test test/pr", result: "38 pass, 0 fail" },
          { check: "ripwire . --affected=tools/definitions/pr", result: "tests=30 reached=168" },
        ],
      }),
    ).toContain("validation-ripwire");

    expect(
      rules({
        scopeItems: ["skills/definitions/playbook-opening-a-pr/SKILL.md"],
        validation: [
          {
            check: "bun test test/skills",
            result: "12 pass, 0 fail (branch changed no code file)",
          },
        ],
      }),
    ).toEqual([]);

    expect(
      rules({
        scopeItems: ["README.md"],
        validation: [{ check: "docs-only check", result: "verified links" }],
      }),
    ).toEqual([]);
  });

  test("commit fields are validated before any git command runs", () => {
    expect(
      rules({
        commit: {
          files: ["tools/definitions/pr/index.ts"],
          description: "Render pull request titles and commit messages from structured fields.",
          changes: ["add composeCommit for Phase B commit formatting"],
        },
      }),
    ).toEqual([]);

    expect(
      rules({
        commit: {
          files: [],
          description: "Too short.",
          changes: [],
        },
      }),
    ).toEqual(["commit-files", "commit-description-length", "commit-changes-count"]);
  });
});

describe("commit message composition and compose-only action", () => {
  test("composeCommit renders Phase B headers, bullets, and optional breaking changes", () => {
    const text = composeCommit(
      fields({ breaking: "Drop raw body strings in favor of structured fields." }),
      {
        files: ["tools/definitions/pr/render.ts"],
        description: "Compose deterministic pull request and commit text from structured fields.",
        changes: [
          "add composeCommit to render Phase B commit messages",
          "- strip duplicate leading bullet markers on changes",
        ],
      },
    );

    expect(text).toBe(
      [
        "feat(spectre)!: compose the pull request title from fields",
        "",
        "# Description",
        "Compose deterministic pull request and commit text from structured fields.",
        "",
        "# Changes",
        "- add composeCommit to render Phase B commit messages",
        "- strip duplicate leading bullet markers on changes",
        "",
        "# Breaking Changes",
        "- Drop raw body strings in favor of structured fields.",
      ].join("\n"),
    );
  });

  test("action compose returns the validated title and body without calling git or gh", async () => {
    const tool = pr({ location: { directory: "/nonexistent-dir-never-read" } } as never);
    const done = await Effect.runPromise(
      tool.execute({ ...fields(), action: "compose" }, {
        sessionID: "ses_test",
        agent: "spectre",
        messageID: "msg_test",
        id: "call_test",
        progress: () => Effect.void,
      } as never),
    );
    expect(done.output).toEqual({
      status: "composed",
      title: "feat(spectre): compose the pull request title from fields",
      body: compose(fields()).body,
    });
  });

  test("action compose returns the body with the closing keyword", async () => {
    const tool = pr({ location: { directory: "/nonexistent-dir-never-read" } } as never);
    const closes = fields({ closes: [255] });
    const done = await Effect.runPromise(
      tool.execute({ ...closes, action: "compose" }, {
        sessionID: "ses_test",
        agent: "spectre",
        messageID: "msg_test",
        id: "call_test",
        progress: () => Effect.void,
      } as never),
    );
    expect(done.output).toEqual({
      status: "composed",
      title: compose(closes).title,
      body: compose(closes).body,
    });
    expect(compose(closes).body).toContain("## Closes\n\nFixes #255");
  });
});

describe("the closes field crosses the tool boundary", () => {
  const minimal = {
    type: "fix",
    scope: "pr",
    subject: "close the linked issue on merge",
    summary: "A hand-added closing line did not survive the next run.",
    review: "Does the composed body carry the keyword?",
    scopeItems: ["tools/definitions/pr/render.ts"],
    validation: [{ check: "bun test test/pr", result: "pass" }],
    risk: "Adds one optional field. Reverting it removes the section.",
  };
  const decodes = (closes: unknown) =>
    Schema.decodeUnknownOption(Input)({ ...minimal, closes })._tag === "Some";

  test("positive integer lists decode, and the field is optional", () => {
    expect(Schema.decodeUnknownOption(Input)(minimal)._tag).toBe("Some");
    expect(decodes(undefined)).toBe(false);
    expect(decodes([])).toBe(true);
    expect(decodes([255])).toBe(true);
    expect(decodes([255, 256])).toBe(true);
  });

  test("every optional input field: absent decodes and encodes, explicit undefined refuses both ways", () => {
    const optionalInput = ["action", "cwd", "commit", "tradeoffs", "breaking", "closes", "base"];
    expect(Schema.decodeUnknownOption(Input)(minimal)._tag).toBe("Some");
    for (const field of optionalInput) {
      expect(Schema.decodeUnknownOption(Input)({ ...minimal, [field]: undefined })._tag).toBe(
        "None",
      );
    }
    const encoded = Schema.encodeSync(Input)(minimal as never);
    for (const field of optionalInput) expect(field in encoded).toBe(false);
    expect(() => Schema.encodeSync(Input)({ ...minimal, cwd: undefined } as never)).toThrow();
  });

  test("output optionals encode absent and refuse explicit undefined", () => {
    const failed = { status: "failed", problems: "p", pushed: false, draft: false };
    expect(() => Schema.encodeSync(Output)(failed as never)).not.toThrow();
    expect(() => Schema.encodeSync(Output)({ ...failed, committed: undefined } as never)).toThrow();
    expect(() => Schema.encodeSync(Output)({ ...failed, directory: undefined } as never)).toThrow();
  });

  test("zero, a negative number, a fraction, a string, and an unsafe integer are refused", () => {
    expect(decodes([0])).toBe(false);
    expect(decodes([-1])).toBe(false);
    expect(decodes([1.5])).toBe(false);
    expect(decodes(["255"])).toBe(false);
    expect(decodes([Number.MAX_SAFE_INTEGER + 1])).toBe(false);
  });
});
