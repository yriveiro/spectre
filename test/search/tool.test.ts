import { afterEach, describe, expect, test } from "bun:test";
import { Effect, Schema } from "effect";
import { search } from "../../tools/definitions/search";
import { CONTRACT } from "../../tools/definitions/search/contract";
import { RipwireInput, RipwireOutput } from "../../tools/definitions/search/ripwire";
import {
  cleanupDirs,
  makeBin,
  PROJECT,
  readingContext,
  tempDir,
  toolContext,
  withBinary,
} from "./host";

afterEach(cleanupDirs);

const contextAt = (directory: string) => readingContext(PROJECT, undefined, directory);
const calling = (id: string) => toolContext("ses_search_tool_test", id);

describe("search tool declaration", () => {
  test("it is the namespaced direct tool with the contract search description", () => {
    const tool = search(contextAt("/tmp/search-tool-test"));
    expect(tool.name).toBe("search");
    expect(tool.options?.namespace).toBe("spectre");
    expect(tool.options?.codemode).toBe(false);
    expect(tool.description).toBe(CONTRACT.search);
    expect(tool.description).toContain("ripgrep");
  });
});

describe("search execute scoping", () => {
  test("a call with no path runs on the project root instead of refusing", async () => {
    const dir = tempDir();
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.1 (Release, AppleClang 21.0.0.21000101, emit=std::print, built_from=test)"
  exit 0
fi
printf '%s' '<grep pattern="hello" hits="1"><f p="a.ts"><hit l="1" in="hello">function hello() { return 1; }</hit></f></grep>'
exit 0
`);
    await withBinary(bin, async () => {
      const tool = search(contextAt(dir));
      const result = await Effect.runPromise(
        tool.execute({ pattern: "hello" }, calling("call_no_path")),
      );
      expect(result.output?.status).toBe("answered");
      expect(result.output?.command).toContain(dir);
      expect(result.output?.reason).toBe("pattern");
      expect(result.content).toBe(result.output?.answer);
    });
  });

  test("a path outside the root is refused without a spawn", async () => {
    const dir = tempDir();
    const bin = await makeBin(`#!/bin/sh
echo "must not run" >&2
exit 1
`);
    await withBinary(bin, async () => {
      const tool = search(contextAt(dir));
      const result = await Effect.runPromise(
        tool.execute({ pattern: "hello", path: "../outside" }, calling("call_escape")),
      );
      expect(result.output?.status).toBe("refused");
      expect(result.output?.reason).toBe("outside-root");
      expect(result.output?.command).toBe("");
      expect(result.output?.answer).toBe("");
      expect(result.content).toBe(
        `[spectre_search:refused] (outside-root) ../outside is outside ${dir}, so no code index was read.`,
      );
    });
  });

  test("an empty query is refused with diagnostic content while answer stays empty", async () => {
    const dir = tempDir();
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.1 (Release, built_from=test)"
  exit 0
fi
echo "must not run" >&2
exit 1
`);
    await withBinary(bin, async () => {
      const tool = search(contextAt(dir));
      const result = await Effect.runPromise(tool.execute({}, calling("call_empty_query")));
      expect(result.output?.status).toBe("refused");
      expect(result.output?.reason).toBe("empty-query");
      expect(result.output?.answer).toBe("");
      expect(result.content).toBe(
        "[spectre_search:refused] (empty-query) Neither query, pattern, nor expand was given, so nothing was asked.",
      );
    });
  });

  test("a path inside the root scopes the command to it", async () => {
    const dir = tempDir();
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.1 (Release, AppleClang 21.0.0.21000101, emit=std::print, built_from=test)"
  exit 0
fi
printf '%s' "$1"
exit 0
`);
    await withBinary(bin, async () => {
      const tool = search(contextAt(dir));
      const result = await Effect.runPromise(
        tool.execute({ pattern: "hello", path: "src" }, calling("call_scoped")),
      );
      expect(result.output?.status).toBe("answered");
      expect(result.output?.command).toContain(`${dir}/src`);
      expect(result.output?.answer).toContain(`${dir}/src`);
    });
  });

  test("an absent binary answers with the install line in both note and content", async () => {
    const dir = tempDir();
    const missing = `${dir}/missing-ripwire`;
    await withBinary(missing, async () => {
      const tool = search(contextAt(dir));
      const result = await Effect.runPromise(
        tool.execute({ pattern: "hello" }, calling("call_absent")),
      );
      expect(result.output?.status).toBe("absent");
      expect(result.output?.answer).toBe("");
      expect(result.output?.note).toContain("Install it:");
      expect(result.output?.note).toContain("https://raw.githubusercontent.com/redhat-et/ripwire");
      expect(result.content).toContain("[spectre_search:absent] (no-instrument)");
      expect(result.content).toContain("Install it:");
      expect(result.content).toContain("https://raw.githubusercontent.com/redhat-et/ripwire");
    });
  });

  test("an empty search result carries status, reason, and empty note in content", async () => {
    const dir = tempDir();
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.1 (Release, built_from=test)"
  exit 0
fi
exit 0
`);
    await withBinary(bin, async () => {
      const tool = search(contextAt(dir));
      const result = await Effect.runPromise(
        tool.execute({ pattern: "missingSymbol" }, calling("call_empty")),
      );
      expect(result.output?.status).toBe("empty");
      expect(result.output?.answer).toBe("");
      expect(result.content).toBe(
        "[spectre_search:empty] (pattern) No hits in the indexed tree. That is not proof of absence. Re-issue the text search with a path or include for raw text.",
      );
    });
  });

  test("an answered result with a note appends the note in content", async () => {
    const dir = tempDir();
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.1 (Release, built_from=test)"
  exit 0
fi
printf '%s' '<grep pattern="hello" hits="1"/>'
exit 0
`);
    await withBinary(bin, async () => {
      const tool = search(contextAt(dir));
      const result = await Effect.runPromise(
        tool.execute({ pattern: "hello", include: "*.ts" }, calling("call_ignored")),
      );
      expect(result.output?.status).toBe("answered");
      expect(result.content).toBe(
        '<grep pattern="hello" hits="1"/>\n[Ignored include: the code index does not filter by it.]',
      );
    });
  });
});

describe("search expand and thin-coverage auto-widening", () => {
  test("expand fetches a symbol body via --expand without --legend=compact", async () => {
    const dir = tempDir();
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.1 (Release, built_from=test)"
  exit 0
fi
printf '%s' "args:$*|<expand sym="src/a.ts:hello">function hello() { return 42; }</expand>"
exit 0
`);
    await withBinary(bin, async () => {
      const tool = search(contextAt(dir));
      const result = await Effect.runPromise(
        tool.execute({ expand: "src/a.ts:hello" }, calling("call_expand")),
      );
      expect(result.output?.status).toBe("answered");
      expect(result.output?.verb).toBe("expand");
      expect(result.output?.reason).toBe("expand");
      expect(result.output?.command).toContain("--expand=src/a.ts:hello");
      expect(result.output?.command).not.toContain("--legend=compact");
      expect(result.output?.answer).toContain("function hello() { return 42; }");
    });
  });

  test("a thin --for answer with coverage below 50 widens with --limit=40 without --token-budget, while coverage at 50 stays single-shot", async () => {
    const dir = tempDir();
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.1 (Release, built_from=test)"
  exit 0
fi
case "$*" in
  *"--limit=40"*)
    printf '%s' "args:$*|"'<sigs schema="ripwire.candidate-page/v1" task="thin" widened="1"><d n="extra" p="b.ts"/></sigs>'
    ;;
  *"--for=thin"*)
    printf '%s' '<ctx schema="ripwire.for/v1" task="thin" coverage="32"><d n="head" p="a.ts"/></ctx>'
    ;;
  *"--for=ample"*)
    printf '%s' '<ctx schema="ripwire.for/v1" task="ample" coverage="50"><d n="head" p="a.ts"/></ctx>'
    ;;
esac
exit 0
`);
    await withBinary(bin, async () => {
      const tool = search(contextAt(dir));
      const thin = await Effect.runPromise(
        tool.execute({ query: "thin", budget: 1500 }, calling("call_thin")),
      );
      expect(thin.output?.status).toBe("answered");
      expect(thin.output?.verb).toBe("for");
      expect(thin.output?.command).toContain("--token-budget=1500");
      expect(thin.output?.command).toContain("--limit=40");
      expect(thin.output?.command).not.toContain("--legend=compact");
      expect(thin.output?.command).not.toContain("--signatures-only");
      expect(thin.output?.answer).toContain('widened="1"');
      expect(thin.output?.answer).not.toContain("--token-budget=1500");
      expect(thin.output?.answer).not.toContain('coverage="32"');
      expect(thin.output?.note).toBe(
        "Widened with --limit=40 because initial coverage was 32% (<50%).",
      );
      expect(thin.content).toBe(`${thin.output?.answer}\n[${thin.output?.note}]`);

      const ample = await Effect.runPromise(
        tool.execute({ query: "ample" }, calling("call_ample")),
      );
      expect(ample.output?.status).toBe("answered");
      expect(ample.output?.command).not.toContain("--limit=40");
      expect(ample.output?.command).not.toContain("--token-budget");
      expect(ample.output?.command).not.toContain("--signatures-only");
      expect(ample.output?.answer).toContain('coverage="50"');
      expect(ample.output?.answer).not.toContain('widened="1"');
      expect(ample.output?.note).toBeUndefined();
      expect(ample.content).toBe(ample.output?.answer);
    });
  });

  test("thin widening falls back to the initial answer when the widened run refuses", async () => {
    const dir = tempDir();
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.1 (Release, built_from=test)"
  exit 0
fi
case "$*" in
  *"--limit=40"*)
    echo "widened failed" >&2
    exit 1
    ;;
  *"--for=thin"*)
    printf '%s' '<ctx schema="ripwire.for/v1" task="thin" coverage="25"><d n="head" p="a.ts"/></ctx>'
    ;;
esac
exit 0
`);
    await withBinary(bin, async () => {
      const tool = search(contextAt(dir));
      const result = await Effect.runPromise(
        tool.execute({ query: "thin" }, calling("call_thin_fallback")),
      );
      expect(result.output?.status).toBe("answered");
      expect(result.output?.answer).toBe(
        '<ctx schema="ripwire.for/v1" task="thin" coverage="25"><d n="head" p="a.ts"/></ctx>',
      );
      expect(result.output?.note).toBeUndefined();
    });
  });

  test("a routed or tiny --for answer is settled and never widened", async () => {
    const dir = tempDir();
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.1 (Release, built_from=test)"
  exit 0
fi
case "$*" in
  *"--limit=40"*)
    printf '%s' 'widened-ranked'
    ;;
  *"--for=routed"*)
    printf '%s' '<ctx schema="ripwire.for/v1" task="routed" coverage="38" subject="probe" class="who-calls" answer="callers"><callers by="subject" of="probe" set="exact"><s t="fn" n="search"/></callers></ctx>'
    ;;
  *"--for=tiny"*)
    printf '%s' '<ctx schema="ripwire.for/v1" task="tiny" shape="tiny" stop="exact: every definition"><sigs set="exact"><![CDATA[src/a.ts:1-2 hello]]></sigs></ctx>'
    ;;
  *"--for=stop-only"*)
    printf '%s' '<ctx schema="ripwire.for/v1" task="stop-only" coverage="32" stop="exact: every definition"><sigs><d n="head" p="a.ts"/></sigs></ctx>'
    ;;
  *"--for=ranked-subject"*)
    printf '%s' '<ctx schema="ripwire.for/v1" task="ranked-subject" coverage="32" subject="hello world" subject_type="literal"><sigs><d n="head" p="a.ts"/></sigs></ctx>'
    ;;
  *"--for=ranked-callers"*)
    printf '%s' '<ctx schema="ripwire.for/v1" task="ranked-callers" coverage="32" subject="parseAffected"><callers of="parseAffected"><s t="fn" n="caller"/></callers></ctx>'
    ;;
esac
exit 0
`);
    await withBinary(bin, async () => {
      const tool = search(contextAt(dir));
      const routed = await Effect.runPromise(
        tool.execute({ query: "routed" }, calling("call_routed_settled")),
      );
      expect(routed.output?.status).toBe("answered");
      expect(routed.output?.command).not.toContain("--limit=40");
      expect(routed.output?.answer).toContain("<callers");
      expect(routed.output?.answer).not.toContain("widened-ranked");
      expect(routed.output?.note).toBeUndefined();

      const tiny = await Effect.runPromise(
        tool.execute({ query: "tiny" }, calling("call_tiny_settled")),
      );
      expect(tiny.output?.status).toBe("answered");
      expect(tiny.output?.command).not.toContain("--limit=40");
      expect(tiny.output?.answer).toContain('stop="exact');
      expect(tiny.output?.answer).not.toContain("widened-ranked");
      expect(tiny.output?.note).toBeUndefined();

      const stopOnly = await Effect.runPromise(
        tool.execute({ query: "stop-only" }, calling("call_stop_only")),
      );
      expect(stopOnly.output?.status).toBe("answered");
      expect(stopOnly.output?.command).not.toContain("--limit=40");
      expect(stopOnly.output?.answer).toContain('stop="exact');
      expect(stopOnly.output?.note).toBeUndefined();

      const ranked = await Effect.runPromise(
        tool.execute({ query: "ranked-subject" }, calling("call_ranked_subject")),
      );
      expect(ranked.output?.status).toBe("answered");
      expect(ranked.output?.command).toContain("--limit=40");
      expect(ranked.output?.answer).toBe("widened-ranked");
      expect(ranked.output?.note).toContain("coverage was 32%");

      const rankedCallers = await Effect.runPromise(
        tool.execute({ query: "ranked-callers" }, calling("call_ranked_callers")),
      );
      expect(rankedCallers.output?.status).toBe("answered");
      expect(rankedCallers.output?.command).toContain("--limit=40");
      expect(rankedCallers.output?.answer).toBe("widened-ranked");
      expect(rankedCallers.output?.note).toContain("coverage was 32%");
    });
  });

  test("a session moved into a worktree searches session.location.directory instead of ctx.location.directory", async () => {
    const worktreeDir = tempDir();
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.1 (Release, built_from=test)"
  exit 0
fi
printf '%s' "cwd:$(pwd)|target:$1"
exit 0
`);
    await withBinary(bin, async () => {
      const resources: Array<ReadonlyArray<string>> = [];
      const movedPlugin = readingContext(PROJECT, undefined, "/main", {
        directory: worktreeDir,
        resources,
      });

      const tool = search(movedPlugin);
      const result = await Effect.runPromise(
        tool.execute({ pattern: "hello", path: "src" }, calling("call_moved_search")),
      );
      expect(result.output?.status).toBe("answered");
      expect(result.output?.command).toContain(`${worktreeDir}/src`);
      expect(result.output?.command).not.toContain("/main");
      expect(result.output?.answer).toContain(`target:${worktreeDir}/src`);
      expect(resources).toEqual([[`${worktreeDir}/src`]]);
    });
  });

  test("page: 2 passes --page-bytes=12000:2 and skips thin-coverage widening", async () => {
    const dir = tempDir();
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.1 (Release, built_from=test)"
  exit 0
fi
printf '%s' "args:$*|"
printf '%s' '<for task="paged" coverage="10"><d n="next" p="b.ts"/></for>'
exit 0
`);
    await withBinary(bin, async () => {
      const tool = search(contextAt(dir));
      const result = await Effect.runPromise(
        tool.execute({ query: "paged", page: 2 }, calling("call_paged")),
      );
      expect(result.output?.status).toBe("answered");
      expect(result.output?.command).toContain("--page-bytes=12000:2");
      expect(result.output?.command).not.toContain("--limit=40");
      expect(result.output?.command).not.toContain("--token-budget");
      expect(result.output?.note).toBeUndefined();
    });
  });

  test("non-positive or non-integer budget and page are refused without spawning", async () => {
    const dir = tempDir();
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.1 (Release, built_from=test)"
  exit 0
fi
echo "must not run" >&2
exit 1
`);
    await withBinary(bin, async () => {
      const tool = search(contextAt(dir));
      for (const budget of [0, -5, 1.5]) {
        const res = await Effect.runPromise(
          tool.execute({ query: "q", budget }, calling(`call_bad_budget_${budget}`)),
        );
        expect(res.output?.status).toBe("refused");
        expect(res.output?.reason).toBe("invalid-budget");
        expect(res.output?.note).toBe("`budget` must be a positive integer.");
      }

      for (const page of [0, -1, 2.5]) {
        const res = await Effect.runPromise(
          tool.execute({ query: "q", page }, calling(`call_bad_page_${page}`)),
        );
        expect(res.output?.status).toBe("refused");
        expect(res.output?.reason).toBe("invalid-page");
        expect(res.output?.note).toBe("`page` must be a positive integer.");
      }
    });
  });
});

describe("search kind routing", () => {
  test("kind task reads pattern as a task, kind regex as a regex, and an omitted kind as a literal grep", async () => {
    const dir = tempDir();
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.1 (Release, built_from=test)"
  exit 0
fi
printf '%s' "args:$*"
exit 0
`);
    await withBinary(bin, async () => {
      const tool = search(contextAt(dir));
      const task = await Effect.runPromise(
        tool.execute({ pattern: "who calls decide", kind: "task" }, calling("call_kind_task")),
      );
      expect(task.output?.verb).toBe("for");
      expect(task.output?.command).toContain("--for=who calls decide");
      expect(task.output?.command).not.toContain("--grep");
      expect(task.output?.command).not.toContain("--regex");

      const regex = await Effect.runPromise(
        tool.execute({ pattern: "decide\\(", kind: "regex" }, calling("call_kind_regex")),
      );
      expect(regex.output?.verb).toBe("regex");
      expect(regex.output?.command).toContain("--regex=decide\\(");
      expect(regex.output?.command).not.toContain("--grep");
      expect(regex.output?.command).not.toContain("--for");

      const literal = await Effect.runPromise(
        tool.execute({ pattern: "decide" }, calling("call_kind_omitted")),
      );
      expect(literal.output?.verb).toBe("grep");
      expect(literal.output?.reason).toBe("pattern");
      expect(literal.output?.command).toContain("--grep=decide");
      expect(literal.output?.command).not.toContain("--for");
      expect(literal.output?.command).not.toContain("--regex");
    });
  });

  test("query still wins as a task over pattern and kind", async () => {
    const dir = tempDir();
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.1 (Release, built_from=test)"
  exit 0
fi
printf '%s' "args:$*"
exit 0
`);
    await withBinary(bin, async () => {
      const tool = search(contextAt(dir));
      const result = await Effect.runPromise(
        tool.execute(
          { query: "who calls decide", pattern: "decide\\(", kind: "regex" },
          calling("call_query_wins"),
        ),
      );
      expect(result.output?.verb).toBe("for");
      expect(result.output?.reason).toBe("query");
      expect(result.output?.command).toContain("--for=who calls decide");
      expect(result.output?.command).not.toContain("--grep");
      expect(result.output?.command).not.toContain("--regex");
    });
  });

  test("a thin kind task answer widens exactly like a query", async () => {
    const dir = tempDir();
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.1 (Release, built_from=test)"
  exit 0
fi
case "$*" in
  *"--limit=40"*)
    printf '%s' "args:$*|"
    printf '%s' '<sigs schema="ripwire.candidate-page/v1" task="who calls decide" widened="1"><d n="extra" p="b.ts"/></sigs>'
    ;;
  *"--for=who calls decide"*)
    printf '%s' '<ctx schema="ripwire.for/v1" task="who calls decide" coverage="32"><d n="head" p="a.ts"/></ctx>'
    ;;
esac
exit 0
`);
    await withBinary(bin, async () => {
      const tool = search(contextAt(dir));
      const result = await Effect.runPromise(
        tool.execute({ pattern: "who calls decide", kind: "task" }, calling("call_kind_task_thin")),
      );
      expect(result.output?.status).toBe("answered");
      expect(result.output?.verb).toBe("for");
      expect(result.output?.command).toContain("--for=who calls decide");
      expect(result.output?.command).toContain("--limit=40");
      expect(result.output?.answer).toContain('widened="1"');
      expect(result.output?.note).toBe(
        "Widened with --limit=40 because initial coverage was 32% (<50%).",
      );
    });
  });
});

describe("ripwire wire optionalKey boundary", () => {
  test("RipwireInput optionals refuse explicit undefined both ways", () => {
    expect(Schema.decodeUnknownOption(RipwireInput)({})._tag).toBe("Some");
    const encoded = Schema.encodeSync(RipwireInput)({}) as Record<string, unknown>;
    for (const field of ["action", "paths", "range"]) {
      expect(field in encoded).toBe(false);
      expect(Schema.decodeUnknownOption(RipwireInput)({ [field]: undefined })._tag).toBe("None");
      expect(() => Schema.encodeSync(RipwireInput)({ [field]: undefined } as never)).toThrow();
    }
  });

  test("a report finding without parent encodes absent and refuses explicit undefined", () => {
    const report = {
      action: "report",
      status: "reported",
      project: "p",
      sessions: 1,
      findings: [{ session: "ses_1", count: 2, missing: "ripwire . --quality-delta" }],
      summary: "s",
    };
    expect(Schema.decodeUnknownOption(RipwireOutput)(report)._tag).toBe("Some");
    const encoded = Schema.encodeSync(RipwireOutput)(report as never) as unknown as {
      findings: Array<Record<string, unknown>>;
    };
    expect(encoded.findings[0]).not.toHaveProperty("parent");
    const withUndefined = {
      ...report,
      findings: [{ ...report.findings[0], parent: undefined }],
    };
    expect(Schema.decodeUnknownOption(RipwireOutput)(withUndefined)._tag).toBe("None");
    expect(() => Schema.encodeSync(RipwireOutput)(withUndefined as never)).toThrow();
  });
});
