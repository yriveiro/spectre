import { afterEach, describe, expect, test } from "bun:test";
import { Cause, Effect, Exit, Fiber, Schema } from "effect";
import { search } from "../../tools/definitions/search";
import { CONTRACT, SearchInput, SearchOutput } from "../../tools/definitions/search/contract";
import { RipwireInput, RipwireOutput } from "../../tools/definitions/search/ripwire";
import { MapResult, ReviewResult } from "../../tools/definitions/search/views";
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

  test("the at schema description names the innermost enclosing symbol and not outermost first", () => {
    const document = Schema.toJsonSchemaDocument(SearchInput).schema as {
      readonly properties?: Record<string, { readonly description?: string }>;
    };
    const description = document.properties?.at?.description ?? "";
    expect(description).toContain("innermost enclosing symbol");
    expect(description.toLowerCase()).not.toContain("outermost first");
  });
});

describe("search execute scoping", () => {
  test("a call with no path runs on the project root instead of refusing", async () => {
    const dir = tempDir();
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, AppleClang 21.0.0.21000101, emit=std::print, built_from=test)"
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
  echo "ripwire 0.7.2 (Release, built_from=test)"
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
  echo "ripwire 0.7.2 (Release, AppleClang 21.0.0.21000101, emit=std::print, built_from=test)"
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
  echo "ripwire 0.7.2 (Release, built_from=test)"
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
  echo "ripwire 0.7.2 (Release, built_from=test)"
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
  echo "ripwire 0.7.2 (Release, built_from=test)"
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
  echo "ripwire 0.7.2 (Release, built_from=test)"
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
  echo "ripwire 0.7.2 (Release, built_from=test)"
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
  echo "ripwire 0.7.2 (Release, built_from=test)"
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
  echo "ripwire 0.7.2 (Release, built_from=test)"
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
  echo "ripwire 0.7.2 (Release, built_from=test)"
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
  echo "ripwire 0.7.2 (Release, built_from=test)"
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
  echo "ripwire 0.7.2 (Release, built_from=test)"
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
  echo "ripwire 0.7.2 (Release, built_from=test)"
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
  echo "ripwire 0.7.2 (Release, built_from=test)"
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
    for (const field of [
      "action",
      "paths",
      "range",
      "task",
      "partition",
      "verb",
      "base",
      "refs",
      "lanes",
      "symbol",
      "depth",
    ]) {
      expect(field in encoded).toBe(false);
      expect(Schema.decodeUnknownOption(RipwireInput)({ [field]: undefined })._tag).toBe("None");
      expect(() => Schema.encodeSync(RipwireInput)({ [field]: undefined } as never)).toThrow();
    }
  });

  test("RipwireInput decodes the review and map action fields and refuses an unknown verb", () => {
    const cases = [
      { action: "review", verb: "pr-context", base: "HEAD~1" },
      { action: "review", verb: "merge-scout", refs: ["main", "dev"] },
      { action: "review", verb: "plan-lanes", lanes: 2, task: "split" },
      { action: "map", verb: "owners", symbol: "apply" },
      { action: "map", verb: "zoom", depth: 1 },
    ];
    for (const entry of cases) {
      const decoded = Schema.decodeUnknownOption(RipwireInput)(entry);
      expect(decoded._tag).toBe("Some");
      const encoded = Schema.encodeSync(RipwireInput)(entry as never) as Record<string, unknown>;
      expect(encoded).toMatchObject(entry);
    }
    expect(Schema.decodeUnknownOption(RipwireInput)({ action: "review", verb: "bogus" })._tag).toBe(
      "None",
    );
  });

  test("ReviewResult and MapResult decode their shapes and refuse explicit undefined optionals", () => {
    const review = {
      action: "review" as const,
      verb: "pr-context" as const,
      status: "ok" as const,
      bytes: 13,
      answer: "<pr-context/>",
      commands: ["ripwire . --pr-context=HEAD~1"],
      summary: "ripwire review pr-context (ok): bytes=13",
    };
    const map = {
      action: "map" as const,
      verb: "zoom" as const,
      status: "partial" as const,
      bytes: 8,
      truncated: true,
      answer: "12345678",
      commands: ["ripwire . --zoom=1"],
      summary: "ripwire map zoom (partial): bytes=8 truncated from 20",
    };
    const refused = {
      action: "review" as const,
      status: "refused" as const,
      bytes: 0,
      answer: "",
      commands: [],
      summary: "review needs a verb",
    };

    for (const one of [review, refused]) {
      const decoded = Schema.decodeUnknownOption(ReviewResult)(one);
      expect(decoded._tag).toBe("Some");
    }
    expect(Schema.decodeUnknownOption(MapResult)(map)._tag).toBe("Some");
    expect(Schema.decodeUnknownOption(RipwireOutput)(review)._tag).toBe("Some");
    expect(Schema.decodeUnknownOption(RipwireOutput)(map)._tag).toBe("Some");

    const encodedReview = Schema.encodeSync(ReviewResult)(review) as Record<string, unknown>;
    expect(encodedReview).toEqual(review);
    expect("truncated" in encodedReview).toBe(false);
    const encodedMap = Schema.encodeSync(MapResult)(map) as Record<string, unknown>;
    expect(encodedMap).toEqual(map);
    expect(encodedMap.truncated).toBe(true);
    const encodedRefused = Schema.encodeSync(ReviewResult)(refused) as Record<string, unknown>;
    expect("verb" in encodedRefused).toBe(false);

    expect(Schema.decodeUnknownOption(ReviewResult)({ ...review, action: "map" })._tag).toBe(
      "None",
    );
    expect(Schema.decodeUnknownOption(MapResult)({ ...map, action: "review" })._tag).toBe("None");
    expect(Schema.decodeUnknownOption(ReviewResult)({ ...review, verb: undefined })._tag).toBe(
      "None",
    );
    expect(Schema.decodeUnknownOption(ReviewResult)({ ...review, truncated: undefined })._tag).toBe(
      "None",
    );
    expect(Schema.decodeUnknownOption(MapResult)({ ...map, verb: undefined })._tag).toBe("None");
    expect(Schema.decodeUnknownOption(MapResult)({ ...map, truncated: undefined })._tag).toBe(
      "None",
    );
    expect(Schema.decodeUnknownOption(ReviewResult)({ ...refused, verb: undefined })._tag).toBe(
      "None",
    );
    expect(() =>
      Schema.encodeSync(ReviewResult)({ ...review, verb: undefined } as never),
    ).toThrow();
    expect(() =>
      Schema.encodeSync(ReviewResult)({ ...review, truncated: undefined } as never),
    ).toThrow();
    expect(() => Schema.encodeSync(MapResult)({ ...map, verb: undefined } as never)).toThrow();
    expect(() => Schema.encodeSync(MapResult)({ ...map, truncated: undefined } as never)).toThrow();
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

describe("graph verbs", () => {
  const atNote = "`at` needs FILE:LINE, for example src/a.ts:12.";

  const argsBin = () =>
    makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
printf '%s' "args:$*"
exit 0
`);

  test("each graph key runs its flag with the matching verb and reason", async () => {
    const dir = tempDir();
    const bin = await argsBin();
    await withBinary(bin, async () => {
      const tool = search(contextAt(dir));
      const cases: ReadonlyArray<{
        readonly input: typeof SearchInput.Type;
        readonly verb: (typeof SearchOutput.Type)["verb"];
        readonly reason: string;
        readonly expectedArgs: string;
      }> = [
        {
          input: { impact: "parseAffected" },
          verb: "impact",
          reason: "impact",
          expectedArgs: "--impact=parseAffected",
        },
        {
          input: { uses: "parseAffected" },
          verb: "uses",
          reason: "uses",
          expectedArgs: "--uses=parseAffected",
        },
        {
          input: { around: "parseAffected" },
          verb: "around",
          reason: "around",
          expectedArgs: "--around=parseAffected",
        },
        {
          input: { at: "tools/definitions/search/policy.ts:1385" },
          verb: "at",
          reason: "at",
          expectedArgs: "--at=tools/definitions/search/policy.ts:1385",
        },
      ];
      for (const [index, entry] of cases.entries()) {
        const result = await Effect.runPromise(
          tool.execute(entry.input, calling(`call_graph_verb_${index}`)),
        );
        expect(result.output?.status).toBe("answered");
        expect(result.output?.verb).toBe(entry.verb);
        expect(result.output?.reason).toBe(entry.reason);
        expect(result.output?.command).toBe(`${bin} ${dir} ${entry.expectedArgs}`);
        expect(result.output?.answer).toBe(`args:${dir} ${entry.expectedArgs}`);
      }
    });
  });

  test("graph keys ignore budget and page and never add limit or widening flags", async () => {
    const dir = tempDir();
    const bin = await argsBin();
    await withBinary(bin, async () => {
      const tool = search(contextAt(dir));
      const result = await Effect.runPromise(
        tool.execute(
          { impact: "parseAffected", budget: 1500, page: 2 },
          calling("call_graph_no_budget_page"),
        ),
      );
      expect(result.output?.status).toBe("answered");
      expect(result.output?.command).toBe(`${bin} ${dir} --impact=parseAffected`);
      expect(result.output?.command).not.toContain("--token-budget");
      expect(result.output?.command).not.toContain("--page-bytes");
      expect(result.output?.command).not.toContain("--limit");
    });
  });

  test("fixed precedence: at wins, impact beats query, and query plus pattern stays for", async () => {
    const dir = tempDir();
    const bin = await argsBin();
    await withBinary(bin, async () => {
      const tool = search(contextAt(dir));
      const all = await Effect.runPromise(
        tool.execute(
          {
            at: "src/a.ts:12",
            impact: "imp",
            uses: "use",
            around: "ar",
            expand: "ex",
            query: "q",
            pattern: "p",
          },
          calling("call_precedence_all"),
        ),
      );
      expect(all.output?.verb).toBe("at");
      expect(all.output?.reason).toBe("at");
      expect(all.output?.command).toBe(`${bin} ${dir} --at=src/a.ts:12`);

      const impactOverUses = await Effect.runPromise(
        tool.execute({ impact: "imp", uses: "use" }, calling("call_precedence_impact_uses")),
      );
      expect(impactOverUses.output?.verb).toBe("impact");
      expect(impactOverUses.output?.reason).toBe("impact");
      expect(impactOverUses.output?.command).toBe(`${bin} ${dir} --impact=imp`);

      const usesOverAround = await Effect.runPromise(
        tool.execute({ uses: "use", around: "ar" }, calling("call_precedence_uses_around")),
      );
      expect(usesOverAround.output?.verb).toBe("uses");
      expect(usesOverAround.output?.reason).toBe("uses");
      expect(usesOverAround.output?.command).toBe(`${bin} ${dir} --uses=use`);

      const aroundOverExpand = await Effect.runPromise(
        tool.execute({ around: "ar", expand: "ex" }, calling("call_precedence_around_expand")),
      );
      expect(aroundOverExpand.output?.verb).toBe("around");
      expect(aroundOverExpand.output?.reason).toBe("around");
      expect(aroundOverExpand.output?.command).toBe(`${bin} ${dir} --around=ar`);

      const expandOverQuery = await Effect.runPromise(
        tool.execute({ expand: "ex", query: "q" }, calling("call_precedence_expand_query")),
      );
      expect(expandOverQuery.output?.verb).toBe("expand");
      expect(expandOverQuery.output?.reason).toBe("expand");
      expect(expandOverQuery.output?.command).toBe(`${bin} ${dir} --expand=ex`);

      const impactOverQuery = await Effect.runPromise(
        tool.execute({ impact: "imp", query: "q" }, calling("call_precedence_impact_query")),
      );
      expect(impactOverQuery.output?.verb).toBe("impact");
      expect(impactOverQuery.output?.reason).toBe("impact");
      expect(impactOverQuery.output?.command).toBe(`${bin} ${dir} --impact=imp`);

      const task = await Effect.runPromise(
        tool.execute({ query: "q", pattern: "p" }, calling("call_precedence_query_pattern")),
      );
      expect(task.output?.verb).toBe("for");
      expect(task.output?.reason).toBe("query");
      expect(task.output?.command).toBe(`${bin} ${dir} --for=q`);

      const literal = await Effect.runPromise(
        tool.execute({ pattern: "p" }, calling("call_precedence_pattern")),
      );
      expect(literal.output?.verb).toBe("grep");
      expect(literal.output?.reason).toBe("pattern");
      expect(literal.output?.command).toBe(`${bin} ${dir} --grep=p --limit=50`);
    });
  });

  test("path scopes the root operand for every graph verb", async () => {
    const dir = tempDir();
    const bin = await argsBin();
    await withBinary(bin, async () => {
      const tool = search(contextAt(dir));
      const cases: ReadonlyArray<{
        readonly input: typeof SearchInput.Type;
        readonly expectedArgs: string;
      }> = [
        {
          input: { impact: "parseAffected", path: "tools/definitions/search" },
          expectedArgs: "tools/definitions/search --impact=parseAffected",
        },
        {
          input: { uses: "parseAffected", path: "tools/definitions/search" },
          expectedArgs: "tools/definitions/search --uses=parseAffected",
        },
        {
          input: { around: "parseAffected", path: "tools/definitions/search" },
          expectedArgs: "tools/definitions/search --around=parseAffected",
        },
        {
          input: { at: "src/a.ts:12", path: "src" },
          expectedArgs: "src --at=src/a.ts:12",
        },
      ];
      for (const [index, entry] of cases.entries()) {
        const result = await Effect.runPromise(
          tool.execute(entry.input, calling(`call_graph_path_${index}`)),
        );
        expect(result.output?.status).toBe("answered");
        expect(result.output?.command).toBe(`${bin} ${dir}/${entry.expectedArgs}`);
      }
    });
  });

  test("blank and whitespace selectors refuse as invalid-arg without a search spawn", async () => {
    const dir = tempDir();
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
touch "${0}.ran"
echo "search must not run" >&2
exit 1
`);
    await withBinary(bin, async () => {
      const tool = search(contextAt(dir));
      const cases: ReadonlyArray<{
        readonly input: typeof SearchInput.Type;
        readonly note: string;
      }> = [
        { input: { impact: "" }, note: "`impact` needs a non-empty symbol selector." },
        { input: { impact: "   " }, note: "`impact` needs a non-empty symbol selector." },
        { input: { impact: " \t " }, note: "`impact` needs a non-empty symbol selector." },
        { input: { uses: "" }, note: "`uses` needs a non-empty symbol selector." },
        { input: { uses: "   " }, note: "`uses` needs a non-empty symbol selector." },
        { input: { around: "" }, note: "`around` needs a non-empty symbol selector." },
        { input: { around: "   " }, note: "`around` needs a non-empty symbol selector." },
        { input: { at: "" }, note: atNote },
        { input: { at: "   " }, note: atNote },
        { input: { at: " \t " }, note: atNote },
      ];
      for (const [index, entry] of cases.entries()) {
        const result = await Effect.runPromise(
          tool.execute(entry.input, calling(`call_graph_blank_${index}`)),
        );
        expect(result.output?.status).toBe("refused");
        expect(result.output?.reason).toBe("invalid-arg");
        expect(result.output?.command).toBe("");
        expect(result.output?.answer).toBe("");
        expect(result.output?.note).toBe(entry.note);
      }
      expect(await Bun.file(`${bin}.ran`).exists()).toBe(false);
    });
  });

  test("newlines and carriage returns refuse as invalid-arg without a search spawn", async () => {
    const dir = tempDir();
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
touch "${0}.ran"
echo "search must not run" >&2
exit 1
`);
    await withBinary(bin, async () => {
      const tool = search(contextAt(dir));
      const cases: ReadonlyArray<{
        readonly input: typeof SearchInput.Type;
        readonly note: string;
      }> = [
        {
          input: { impact: "parse\nAffected" },
          note: "`impact` must not contain a newline.",
        },
        {
          input: { impact: "parse\rAffected" },
          note: "`impact` must not contain a newline.",
        },
        {
          input: { uses: "parse\nAffected" },
          note: "`uses` must not contain a newline.",
        },
        {
          input: { uses: "parse\rAffected" },
          note: "`uses` must not contain a newline.",
        },
        {
          input: { around: "parse\nAffected" },
          note: "`around` must not contain a newline.",
        },
        {
          input: { around: "parse\rAffected" },
          note: "`around` must not contain a newline.",
        },
        {
          input: { at: "src/a.ts:12\n" },
          note: "`at` must not contain a newline.",
        },
        {
          input: { at: "src/a.ts:12\r" },
          note: "`at` must not contain a newline.",
        },
      ];
      for (const [index, entry] of cases.entries()) {
        const result = await Effect.runPromise(
          tool.execute(entry.input, calling(`call_graph_newline_${index}`)),
        );
        expect(result.output?.status).toBe("refused");
        expect(result.output?.reason).toBe("invalid-arg");
        expect(result.output?.command).toBe("");
        expect(result.output?.answer).toBe("");
        expect(result.output?.note).toBe(entry.note);
      }
      expect(await Bun.file(`${bin}.ran`).exists()).toBe(false);
    });
  });

  test("malformed at selectors refuse as invalid-arg without a search spawn", async () => {
    const dir = tempDir();
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
touch "${0}.ran"
echo "search must not run" >&2
exit 1
`);
    await withBinary(bin, async () => {
      const tool = search(contextAt(dir));
      const malformed = ["a", "a:", "a:0", "a:-1", "a:1.5", ":12"];
      for (const [index, location] of malformed.entries()) {
        const result = await Effect.runPromise(
          tool.execute({ at: location }, calling(`call_graph_bad_at_${index}`)),
        );
        expect(result.output?.status).toBe("refused");
        expect(result.output?.reason).toBe("invalid-arg");
        expect(result.output?.command).toBe("");
        expect(result.output?.answer).toBe("");
        expect(result.output?.note).toBe(atNote);
      }
      expect(await Bun.file(`${bin}.ran`).exists()).toBe(false);
    });
  });

  test("an unresolved selector exit 1 is refused and keeps the answer and stderr note", async () => {
    const dir = tempDir();
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
printf '%s' '<impact symbol="no_such_symbol_xyz" found="0" covered_d="0"/>'
echo "no symbol no_such_symbol_xyz in the code index" >&2
exit 1
`);
    await withBinary(bin, async () => {
      const tool = search(contextAt(dir));
      const result = await Effect.runPromise(
        tool.execute({ impact: "no_such_symbol_xyz" }, calling("call_graph_unresolved")),
      );
      expect(result.output?.status).toBe("refused");
      expect(result.output?.verb).toBe("impact");
      expect(result.output?.reason).toBe("impact");
      expect(result.output?.command).toBe(`${bin} ${dir} --impact=no_such_symbol_xyz`);
      expect(result.output?.answer).toBe(
        '<impact symbol="no_such_symbol_xyz" found="0" covered_d="0"/>',
      );
      expect(result.output?.note).toBe("no symbol no_such_symbol_xyz in the code index");
      expect(result.content).toBe(
        '<impact symbol="no_such_symbol_xyz" found="0" covered_d="0"/>\n[no symbol no_such_symbol_xyz in the code index]',
      );
    });
  });

  test("exit 0 with empty stdout is empty, not refused", async () => {
    const dir = tempDir();
    const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
exit 0
`);
    await withBinary(bin, async () => {
      const tool = search(contextAt(dir));
      const result = await Effect.runPromise(
        tool.execute({ impact: "parseAffected" }, calling("call_graph_empty")),
      );
      expect(result.output?.status).toBe("empty");
      expect(result.output?.verb).toBe("impact");
      expect(result.output?.reason).toBe("impact");
      expect(result.output?.command).toBe(`${bin} ${dir} --impact=parseAffected`);
      expect(result.output?.answer).toBe("");
      expect(result.output?.note).toContain("No hits in the indexed tree");
    });
  });

  test("SearchInput decodes every graph key and refuses explicit undefined", () => {
    const encoded = Schema.encodeSync(SearchInput)({}) as Record<string, unknown>;
    const cases: ReadonlyArray<{
      readonly key: "impact" | "uses" | "around" | "at";
      readonly value: string;
    }> = [
      { key: "impact", value: "parseAffected" },
      { key: "uses", value: "parseAffected" },
      { key: "around", value: "parseAffected" },
      { key: "at", value: "src/a.ts:12" },
    ];
    for (const entry of cases) {
      expect(entry.key in encoded).toBe(false);
      const decoded = Schema.decodeUnknownOption(SearchInput)({ [entry.key]: entry.value });
      expect(decoded._tag).toBe("Some");
      if (decoded._tag === "Some") {
        expect((decoded.value as Record<string, unknown>)[entry.key]).toBe(entry.value);
      }
      const round = Schema.encodeSync(SearchInput)({ [entry.key]: entry.value } as never) as Record<
        string,
        unknown
      >;
      expect(round[entry.key]).toBe(entry.value);
      expect(Schema.decodeUnknownOption(SearchInput)({ [entry.key]: undefined })._tag).toBe("None");
      expect(() => Schema.encodeSync(SearchInput)({ [entry.key]: undefined } as never)).toThrow();
    }
  });

  test("SearchOutput accepts all four graph verbs and refuses explicit undefined", () => {
    const base = {
      tool: "spectre_search" as const,
      status: "answered" as const,
      command: "ripwire --impact=parseAffected",
      answer: "<impact/>",
      reason: "impact",
    };
    const verbs = ["impact", "uses", "around", "at"] as const;
    for (const verb of verbs) {
      const decoded = Schema.decodeUnknownOption(SearchOutput)({ ...base, verb });
      expect(decoded._tag).toBe("Some");
      if (decoded._tag === "Some") expect(decoded.value.verb).toBe(verb);
      const encoded = Schema.encodeSync(SearchOutput)({ ...base, verb });
      expect(encoded.verb).toBe(verb);
    }
    expect(Schema.decodeUnknownOption(SearchOutput)({ ...base, verb: "bogus" })._tag).toBe("None");
    expect(
      Schema.decodeUnknownOption(SearchOutput)({ ...base, verb: "impact", note: undefined })._tag,
    ).toBe("None");
    expect(
      Schema.decodeUnknownOption(SearchOutput)({ ...base, verb: "impact", rerouted: undefined })
        ._tag,
    ).toBe("None");
    expect(() =>
      Schema.encodeSync(SearchOutput)({ ...base, verb: "impact", note: undefined } as never),
    ).toThrow();
  });
});

describe("batch queries", () => {
  const withBatchTmp = async (fn: (dir: string) => Promise<void>): Promise<void> => {
    const dir = tempDir();
    const previous = Bun.env.TMPDIR;
    Bun.env.TMPDIR = dir;
    try {
      await fn(dir);
    } finally {
      if (previous === undefined) delete Bun.env.TMPDIR;
      else Bun.env.TMPDIR = previous;
    }
  };

  const batchBin = (dir: string, xml: string, code = 0) =>
    makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
batch=""
for arg in "$@"; do
  case "$arg" in
    --batch=*) batch="\${arg#--batch=}" ;;
  esac
done
cat "$batch" > "${dir}/seen-payload"
${code === 0 ? "" : 'echo "batch failed" >&2'}
printf '%s' '${xml}'
exit ${code}
`);

  test("a valid batch writes the temp payload, runs --batch, and removes the file", async () => {
    const xml =
      '<batch n="2" requested="2" cap="16"><q i="0" ok="1"><defs n="batchLines"/></q><q i="1" ok="1"><grep n="attachSearch"/></q></batch>';
    await withBatchTmp(async (dir) => {
      const bin = await batchBin(dir, xml);
      await withBinary(bin, async () => {
        const tool = search(contextAt(dir));
        const result = await Effect.runPromise(
          tool.execute(
            {
              queries: [
                { verb: "for", arg: "batchLines" },
                { verb: "grep", arg: "attachSearch" },
              ],
            },
            calling("call_batch_valid"),
          ),
        );

        expect(result.output?.status).toBe("answered");
        expect(result.output?.verb).toBe("batch");
        expect(result.output?.reason).toBe("queries");
        expect(result.output?.answer).toBe(xml);
        expect(result.output?.note).toBeUndefined();
        expect(result.content).toBe(xml);

        const command = result.output?.command ?? "";
        const match = /^(.*) --batch=(\S+)$/.exec(command);
        expect(match?.[1]).toBe(`${bin} ${dir}`);
        const batchPath = match?.[2] ?? "";
        expect(batchPath.startsWith(`${dir}/spectre-ripwire-batch-`)).toBe(true);
        expect(batchPath).toMatch(/spectre-ripwire-batch-[0-9a-f-]{36}\.txt$/);
        expect(command).toBe(`${bin} ${dir} --batch=${batchPath}`);
        expect(await Bun.file(`${dir}/seen-payload`).text()).toBe(
          "for:batchLines\ngrep:attachSearch",
        );
        expect(await Bun.file(batchPath).exists()).toBe(false);
        expect([...new Bun.Glob("spectre-ripwire-batch-*").scanSync({ cwd: dir })]).toEqual([]);
      });
    });
  });

  test("a mixed batch keeps answered and names the failed count", async () => {
    const xml =
      '<batch n="3" requested="3" cap="16"><q i="0" ok="1"><defs n="batchLines"/></q><q i="1" verb="find_symbol" ok="0" err="symbol not found &apos;zzzz&apos;"/><q i="2" ok="1"><grep n="attachSearch"/></q></batch>';
    await withBatchTmp(async (dir) => {
      const bin = await batchBin(dir, xml);
      await withBinary(bin, async () => {
        const tool = search(contextAt(dir));
        const result = await Effect.runPromise(
          tool.execute(
            {
              queries: [
                { verb: "for", arg: "batchLines" },
                { verb: "find_symbol", arg: "zzzz" },
                { verb: "grep", arg: "attachSearch" },
              ],
            },
            calling("call_batch_mixed"),
          ),
        );

        expect(result.output?.status).toBe("answered");
        expect(result.output?.verb).toBe("batch");
        expect(result.output?.reason).toBe("queries");
        expect(result.output?.note).toBe("1 of 3 queries failed.");
        expect(result.output?.answer).toBe(xml);
        expect(result.content).toBe(`${xml}\n[1 of 3 queries failed.]`);
      });
    });
  });

  test("an all-failed batch is refused with the All note", async () => {
    const xml =
      '<batch n="2" requested="2" cap="16"><q i="0" verb="find_symbol" ok="0" err="symbol not found: zzzz"/><q i="1" verb="find_symbol" ok="0" err="symbol not found: yyyy"/></batch>';
    await withBatchTmp(async (dir) => {
      const bin = await batchBin(dir, xml);
      await withBinary(bin, async () => {
        const tool = search(contextAt(dir));
        const result = await Effect.runPromise(
          tool.execute(
            {
              queries: [
                { verb: "find_symbol", arg: "zzzz" },
                { verb: "find_symbol", arg: "yyyy" },
              ],
            },
            calling("call_batch_all_failed"),
          ),
        );

        expect(result.output?.status).toBe("refused");
        expect(result.output?.verb).toBe("batch");
        expect(result.output?.reason).toBe("queries");
        expect(result.output?.note).toBe("All 2 queries failed.");
        expect(result.output?.answer).toBe(xml);
        expect(result.output?.command).toContain(`${bin} ${dir} --batch=`);
        expect(result.content).toBe(`${xml}\n[All 2 queries failed.]`);
      });
    });
  });

  test("a batch with has_more is partial with the narrow note", async () => {
    const xml =
      '<batch n="3" requested="3" cap="16" shown="1" has_more="1" over_ceiling="1"><q i="0" ok="1"><defs n="batchLines"/></q></batch>';
    await withBatchTmp(async (dir) => {
      const bin = await batchBin(dir, xml);
      await withBinary(bin, async () => {
        const tool = search(contextAt(dir));
        const result = await Effect.runPromise(
          tool.execute(
            {
              queries: [
                { verb: "for", arg: "policy decide" },
                { verb: "impact", arg: "parseAffected" },
                { verb: "grep", arg: "x" },
              ],
            },
            calling("call_batch_has_more"),
          ),
        );

        expect(result.output?.status).toBe("partial");
        expect(result.output?.verb).toBe("batch");
        expect(result.output?.reason).toBe("queries");
        expect(result.output?.note).toBe(
          "ripwire returned 1 of 3 sub-answers (has_more=1); narrow the sub-queries.",
        );
        expect(result.content).toBe(
          `${xml}\n[ripwire returned 1 of 3 sub-answers (has_more=1); narrow the sub-queries.]`,
        );
      });
    });
  });

  test("a batch that exits 1 is refused and removes the temp file", async () => {
    const xml = '<batch n="1" requested="1" cap="16"><q i="0" ok="1"/></batch>';
    await withBatchTmp(async (dir) => {
      const bin = await batchBin(dir, xml, 1);
      await withBinary(bin, async () => {
        const tool = search(contextAt(dir));
        const result = await Effect.runPromise(
          tool.execute(
            { queries: [{ verb: "for", arg: "batchLines" }] },
            calling("call_batch_exit1"),
          ),
        );

        expect(result.output?.status).toBe("refused");
        expect(result.output?.verb).toBe("batch");
        expect(result.output?.reason).toBe("queries");
        expect(result.output?.note).toBe("batch failed");
        const batchPath = /--batch=(\S+)/.exec(result.output?.command ?? "")?.[1] ?? "";
        expect(batchPath).toMatch(/spectre-ripwire-batch-[0-9a-f-]{36}\.txt$/);
        expect(await Bun.file(`${dir}/seen-payload`).exists()).toBe(true);
        expect(await Bun.file(batchPath).exists()).toBe(false);
        expect([...new Bun.Glob("spectre-ripwire-batch-*").scanSync({ cwd: dir })]).toEqual([]);
      });
    });
  });

  test("invalid queries are refused as invalid-queries with no spawn and no temp file", async () => {
    await withBatchTmp(async (dir) => {
      const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
touch "${dir}/spawned"
echo "must not run" >&2
exit 1
`);
      await withBinary(bin, async () => {
        const tool = search(contextAt(dir));
        const cases: Array<{
          readonly queries: Array<{ verb: string; arg: string }>;
          readonly index?: number;
        }> = [
          { queries: [] },
          {
            queries: Array.from({ length: 9 }, (_, index) => ({
              verb: "for",
              arg: `f${index}.ts`,
            })),
          },
          {
            queries: [
              { verb: "for", arg: "a.ts" },
              { verb: "bogus", arg: "x" },
            ],
            index: 1,
          },
          {
            queries: [
              { verb: "for", arg: "a.ts" },
              { verb: "grep", arg: "" },
            ],
            index: 1,
          },
          {
            queries: [
              { verb: "for", arg: "a.ts" },
              { verb: "grep", arg: "a\nb" },
            ],
            index: 1,
          },
          {
            queries: [
              { verb: "for", arg: "a.ts" },
              { verb: "grep", arg: "a\rb" },
            ],
            index: 1,
          },
        ];
        for (const [index, entry] of cases.entries()) {
          const result = await Effect.runPromise(
            tool.execute({ queries: entry.queries }, calling(`call_batch_invalid_${index}`)),
          );
          expect(result.output?.status).toBe("refused");
          expect(result.output?.reason).toBe("invalid-queries");
          expect(result.output?.command).toBe("");
          expect(result.output?.answer).toBe("");
          expect(result.output?.note).toContain("queries");
          if (entry.index !== undefined) expect(result.output?.note).toContain(String(entry.index));
        }
        expect(await Bun.file(`${dir}/spawned`).exists()).toBe(false);
        expect([...new Bun.Glob("spectre-ripwire-batch-*").scanSync({ cwd: dir })]).toEqual([]);
      });
    });
  });

  test("queries is ignored beside a higher-precedence selector", async () => {
    await withBatchTmp(async (dir) => {
      const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
printf '%s' "args:$*"
exit 0
`);
      await withBinary(bin, async () => {
        const tool = search(contextAt(dir));
        const withQuery = await Effect.runPromise(
          tool.execute(
            { query: "decide", queries: [{ verb: "for", arg: "a.ts" }] },
            calling("call_batch_ignored_query"),
          ),
        );
        expect(withQuery.output?.verb).toBe("for");
        expect(withQuery.output?.reason).toBe("query");
        expect(withQuery.output?.command).toBe(`${bin} ${dir} --for=decide`);
        expect(withQuery.output?.command).not.toContain("--batch=");

        const withAt = await Effect.runPromise(
          tool.execute(
            { at: "src/a.ts:12", queries: [{ verb: "for", arg: "a.ts" }] },
            calling("call_batch_ignored_at"),
          ),
        );
        expect(withAt.output?.verb).toBe("at");
        expect(withAt.output?.reason).toBe("at");
        expect(withAt.output?.command).toBe(`${bin} ${dir} --at=src/a.ts:12`);
        expect(withAt.output?.command).not.toContain("--batch=");
        expect([...new Bun.Glob("spectre-ripwire-batch-*").scanSync({ cwd: dir })]).toEqual([]);
      });
    });
  });

  test("an interrupted batch removes the temp file", async () => {
    await withBatchTmp(async (dir) => {
      const bin = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
exec sleep 30
`);
      await withBinary(bin, async () => {
        const tool = search(contextAt(dir));
        const fiber = await Effect.runPromise(
          Effect.forkDetach(
            tool.execute(
              { queries: [{ verb: "for", arg: "batchLines" }] },
              calling("call_batch_interrupt"),
            ),
          ),
        );
        let batchFile: string | undefined;
        const deadline = Date.now() + 1000;
        while (Date.now() < deadline) {
          const found = [...new Bun.Glob("spectre-ripwire-batch-*").scanSync({ cwd: dir })];
          if (found.length > 0) {
            batchFile = found[0];
            break;
          }
          await Bun.sleep(10);
        }
        const exit = await Effect.runPromise(
          Effect.gen(function* () {
            yield* Fiber.interrupt(fiber);
            return yield* Fiber.await(fiber);
          }),
        );
        expect(batchFile).toBeDefined();
        expect(Exit.isFailure(exit) && Cause.hasInterrupts(exit.cause)).toBe(true);
        expect([...new Bun.Glob("spectre-ripwire-batch-*").scanSync({ cwd: dir })]).toEqual([]);
      });
    });
  });

  test("SearchInput decodes queries and refuses explicit undefined", () => {
    const queries = [
      { verb: "for", arg: "batchLines" },
      { verb: "grep", arg: "attachSearch" },
    ];
    const decoded = Schema.decodeUnknownOption(SearchInput)({ queries });
    expect(decoded._tag).toBe("Some");
    if (decoded._tag === "Some") {
      expect((decoded.value as Record<string, unknown>).queries).toEqual(queries);
    }
    const encoded = Schema.encodeSync(SearchInput)({ queries } as never) as Record<string, unknown>;
    expect(encoded.queries).toEqual(queries);
    expect("queries" in (Schema.encodeSync(SearchInput)({}) as Record<string, unknown>)).toBe(
      false,
    );
    expect(Schema.decodeUnknownOption(SearchInput)({ queries: undefined })._tag).toBe("None");
    expect(() => Schema.encodeSync(SearchInput)({ queries: undefined } as never)).toThrow();
  });

  test("SearchOutput accepts the batch verb and refuses explicit undefined", () => {
    const base = {
      tool: "spectre_search" as const,
      status: "answered" as const,
      command: "ripwire --batch=/tmp/b.txt",
      answer: "<batch/>",
      reason: "queries",
    };
    const decoded = Schema.decodeUnknownOption(SearchOutput)({ ...base, verb: "batch" });
    expect(decoded._tag).toBe("Some");
    if (decoded._tag === "Some") expect(decoded.value.verb).toBe("batch");
    const encoded = Schema.encodeSync(SearchOutput)({ ...base, verb: "batch" });
    expect(encoded.verb).toBe("batch");
    expect(
      Schema.decodeUnknownOption(SearchOutput)({ ...base, verb: "batch", note: undefined })._tag,
    ).toBe("None");
    expect(() =>
      Schema.encodeSync(SearchOutput)({ ...base, verb: "batch", note: undefined } as never),
    ).toThrow();
  });
});
