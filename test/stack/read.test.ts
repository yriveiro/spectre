import { describe, expect, test } from "bun:test";
import { Cause, Effect, Exit, Fiber, Layer, Schema } from "effect";
import { Process, SpawnError } from "#tools/process";
import { stack, stackLayer } from "../../tools/definitions/stack/index";
import { listingOf, mergeability } from "../../tools/definitions/stack/read";
import { Input, Output } from "../../tools/definitions/stack/service";

describe("mergeability is a closed set", () => {
  test("keeps the two answers the type allows", () => {
    expect(mergeability("MERGEABLE")).toBe("MERGEABLE");
    expect(mergeability("CONFLICTING")).toBe("CONFLICTING");
  });

  test("everything else is UNKNOWN, never a guess", () => {
    expect(mergeability("BEHIND")).toBe("UNKNOWN");
    expect(mergeability("")).toBe("UNKNOWN");
  });
});

describe("a listing that failed is not an empty listing", () => {
  test("a non-zero exit is a problem, carrying gh's own first line", () => {
    expect(listingOf({ out: "", err: "gh: could not authenticate\nstack trace", code: 1 })).toEqual(
      {
        problem: "gh: could not authenticate",
      },
    );
  });

  test("an empty output is an empty listing", () => {
    expect(listingOf({ out: "", err: "", code: 0 })).toEqual({ numbers: [] });
  });

  test("an empty JSON array is an empty listing", () => {
    expect(listingOf({ out: "[]", err: "", code: 0 })).toEqual({ numbers: [] });
  });

  test("numbers come back lowest first, because a stack lands bottom-up", () => {
    expect(
      listingOf({ out: '[{"number":31},{"number":4},{"number":12}]', err: "", code: 0 }),
    ).toEqual({
      numbers: [4, 12, 31],
    });
  });

  test("output that is not a list is a problem rather than a silent zero", () => {
    expect(listingOf({ out: '{"number":7}', err: "", code: 0 })).toEqual({
      problem: "gh pr list did not return a list of numbers",
    });
  });
});

const SHIM = `${import.meta.dir}/fixtures`;
const TOOL = `${import.meta.dir}/../../tools/definitions/stack/index.ts`;

const THREADS_SHIM = `if [ "$1" = "api" ]; then
  echo '{"data":{"repository":{"pullRequest":{"reviewThreads":{"nodes":[]}}}}}'
  exit 0
fi
echo "unexpected: $@" >&2
exit 1`;

const PRELUDE = `
    const { Effect, Layer } = await import("effect");
    const { stack, stackAppLayer } = await import(${JSON.stringify(TOOL)});
    const context = { sessionID: "ses", agent: "build", messageID: "m", id: "c", progress: () => Effect.void };
    const built = await Effect.runPromise(Effect.scoped(Effect.gen(function* () { return yield* Layer.build(stackAppLayer(process.cwd())); })));
    const execute = (input) => Effect.runPromise(stack(built).execute(input, context));
`;

/**
 * `Bun.which` answers from a cache, so putting a shim first on PATH inside this
 * process changes nothing at all. The proof therefore runs in a fresh bun whose
 * PATH starts with the shim, which is the one way to hand the tool a `gh` that
 * actually answers.
 */
const inAClient = async (path: string, script: string): Promise<string> => {
  const proc = Bun.spawn([process.execPath, "-e", script], {
    cwd: import.meta.dir,
    env: { ...process.env, PATH: path },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
  return out.trim();
};

const withAShimGh = async (
  body: (dir: string) => string,
  script: (dir: string) => string,
  prepare?: (dir: string) => Promise<void>,
): Promise<string> => {
  const dir = Bun.spawnSync(["mktemp", "-d"]).stdout.toString().trim();
  if (prepare !== undefined) await prepare(dir);
  await Bun.write(`${dir}/gh`, `#!/bin/sh\n${body(dir)}\n`);
  Bun.spawnSync(["chmod", "+x", `${dir}/gh`]);
  return inAClient(`${dir}:${process.env.PATH}`, script(dir));
};

const withAFailingGh = async () => {
  const script = `
${PRELUDE}
    try {
      const done = await execute({ allowDraft: false });
      console.log("RESOLVED " + JSON.stringify(done.output ?? null));
    } catch (cause) {
      console.log("FAILED " + (cause instanceof Error ? cause.message : String(cause)));
    }
  `;
  return inAClient(SHIM, script);
};

describe("the tool refuses rather than reporting a clear stack", () => {
  test("with gh failing on PATH, the call fails instead of resolving to clear", async () => {
    const said = await withAFailingGh();

    expect(said.startsWith("FAILED ")).toBe(true);
    expect(said).not.toContain("RESOLVED");
  });

  test("the caller is told which failure it was, not just that one happened", async () => {
    expect(await withAFailingGh()).toContain("could not authenticate");
  });

  test("and it says the stack decides nothing, rather than reading as clear", async () => {
    expect(await withAFailingGh()).toContain("so this stack decides nothing");
  });
});

// Bun.which answers from a cache, so a counting `gh` needs a fresh subprocess whose PATH starts with the shim directory.
const withACountingGh = (repoViewFails: boolean): Promise<string> =>
  withAShimGh(
    (dir) => `echo "$@" >> "${dir}/count.log"
if [ "$1" = "pr" ] && [ "$2" = "view" ]; then
  n="$3"
  printf '{"number":%s,"state":"OPEN","isDraft":false,"mergeable":"MERGEABLE","mergeStateStatus":"CLEAN","reviewDecision":null,"statusCheckRollup":[],"mergedAt":null}' "$n"
  exit 0
fi
if [ "$1" = "repo" ] && [ "$2" = "view" ]; then
  ${repoViewFails ? 'echo "gh: could not resolve" >&2\nexit 1' : 'echo "acme/repo"\nexit 0'}
fi
${THREADS_SHIM}`,
    (dir) => `
${PRELUDE}
    const done = await execute({ prs: [11, 22, 33] });
    const log = await Bun.file(${JSON.stringify(`${dir}/count.log`)}).text();
    const lines = log.trim().split("\\n");
    console.log("REPO_VIEW=" + lines.filter((l) => l.startsWith("repo view")).length);
    console.log("TOTAL=" + lines.length);
    console.log("THREADS=" + JSON.stringify(done.output.rows.map((r) => r.threads)));
    console.log("PROBLEMS=" + (done.output.problems ?? ""));
  `,
  );

describe("the repository slug resolves once per listing, not once per PR", () => {
  test("three rows in one listing cost one `repo view` and seven processes", async () => {
    const said = await withACountingGh(false);

    expect(said).toContain("REPO_VIEW=1");
    expect(said).toContain("TOTAL=7");
    expect(said).toContain("THREADS=[0,0,0]");
  }, 30_000);

  test("a failing `repo view` still leaves threads unread with the same problems line", async () => {
    const said = await withACountingGh(true);

    expect(said).toContain("REPO_VIEW=1");
    expect(said).toContain("could not resolve the repository, so review threads were not read");
    expect(said).toContain("THREADS=[-1,-1,-1]");
  }, 30_000);
});

const withARecoveringGh = (): Promise<string> =>
  withAShimGh(
    (dir) => `echo "$@" >> "${dir}/count.log"
if [ "$1" = "pr" ] && [ "$2" = "view" ]; then
  n="$3"
  printf '{"number":%s,"state":"OPEN","isDraft":false,"mergeable":"MERGEABLE","mergeStateStatus":"CLEAN","reviewDecision":null,"statusCheckRollup":[],"mergedAt":null}' "$n"
  exit 0
fi
if [ "$1" = "repo" ] && [ "$2" = "view" ]; then
  if [ ! -f "${dir}/failed" ]; then
    : > "${dir}/failed"
    echo "gh: could not resolve the repository" >&2
    exit 1
  fi
  echo "acme/repo"
  exit 0
fi
${THREADS_SHIM}`,
    () => `
${PRELUDE}
    const first = (await execute({ prs: [10] })).output;
    const second = (await execute({ prs: [21] })).output;
    console.log("FIRST=" + first.rows[0].threads + " " + JSON.stringify(first.problems ?? []));
    console.log("SECOND=" + second.rows[0].threads + " " + JSON.stringify(second.problems ?? []));
  `,
  );

describe("a failed slug resolution is not remembered", () => {
  test("the row that hit the failure reads -1, the next one recovers", async () => {
    const said = await withARecoveringGh();

    expect(said).toContain("FIRST=-1 ");
    expect(said).toContain("could not resolve the repository, so review threads were not read");
    expect(said).toContain("SECOND=0 []");
  }, 30_000);
});

/**
 * `gh pr view --json statusCheckRollup` returns one array of two row shapes:
 * `CheckRun` rows carrying `status`/`conclusion`, and legacy `StatusContext`
 * rows carrying `state`. A reader that only knows the first shape reports a
 * legacy CI as `pending` forever, so both shapes are pinned here.
 */
const withARollupGh = (rollup: unknown, mergeStateStatus: string): Promise<string> =>
  withAShimGh(
    (dir) => `if [ "$1" = "pr" ] && [ "$2" = "view" ]; then
  n="$3"
  printf '{"number":%s,"state":"OPEN","isDraft":false,"mergeable":"MERGEABLE","mergeStateStatus":' "$n"
  cat "${dir}/merge-state.json"
  printf ',"reviewDecision":null,"statusCheckRollup":'
  cat "${dir}/rollup.json"
  printf ',"mergedAt":null}'
  exit 0
fi
if [ "$1" = "repo" ] && [ "$2" = "view" ]; then
  echo "acme/repo"
  exit 0
fi
${THREADS_SHIM}`,
    () => `
${PRELUDE}
    const done = await execute({ prs: [11] });
    console.log("CI=" + done.output.rows[0].ci);
  `,
    async (dir) => {
      await Bun.write(`${dir}/rollup.json`, JSON.stringify(rollup));
      await Bun.write(`${dir}/merge-state.json`, JSON.stringify(mergeStateStatus));
    },
  );

const legacy = (state: string) => [{ __typename: "StatusContext", state, context: "ci/legacy" }];

describe("both statusCheckRollup shapes decide CI", () => {
  test("a legacy StatusContext SUCCESS is a clean CI, not a permanent pending", async () => {
    expect(await withARollupGh(legacy("SUCCESS"), "CLEAN")).toBe("CI=clean");
  }, 30_000);

  test("a legacy StatusContext FAILURE fails the checks", async () => {
    expect(await withARollupGh(legacy("FAILURE"), "CLEAN")).toBe("CI=failing");
  }, 30_000);

  test("a legacy StatusContext FAILURE under a BLOCKED merge reads github-rejected", async () => {
    expect(await withARollupGh(legacy("FAILURE"), "BLOCKED")).toBe("CI=github-rejected");
  }, 30_000);

  test("a legacy StatusContext PENDING still waits", async () => {
    expect(await withARollupGh(legacy("PENDING"), "CLEAN")).toBe("CI=pending");
  }, 30_000);

  test("a legacy StatusContext ERROR fails the checks", async () => {
    expect(await withARollupGh(legacy("ERROR"), "CLEAN")).toBe("CI=failing");
  }, 30_000);

  test("a CheckRun row keeps reading status and conclusion", async () => {
    expect(
      await withARollupGh(
        [{ __typename: "CheckRun", status: "COMPLETED", conclusion: "SUCCESS" }],
        "CLEAN",
      ),
    ).toBe("CI=clean");
  }, 30_000);
});

/**
 * `reviewThreads(first:100)` answers one page. A PR with more threads than that
 * reports the unresolved ones it saw and silently forgets the rest, so a page-2
 * thread reads as `threads: 0` and the row reads as ready. The shim below answers
 * page one when no cursor is sent and one fixed later page when `after` is set.
 */
type Page = {
  readonly hasNextPage: boolean;
  readonly endCursor: string | null;
  readonly resolved: ReadonlyArray<boolean>;
};

const pageJson = (page: Page): string =>
  JSON.stringify({
    data: {
      repository: {
        pullRequest: {
          reviewThreads: {
            pageInfo: { hasNextPage: page.hasNextPage, endCursor: page.endCursor },
            nodes: page.resolved.map((isResolved) => ({ isResolved })),
          },
        },
      },
    },
  });

const withAPagingGh = (
  pages: readonly [Page, Page],
  script: (dir: string) => string,
): Promise<string> =>
  withAShimGh(
    (dir) => `if [ "$1" = "pr" ] && [ "$2" = "view" ]; then
  n="$3"
  printf '{"number":%s,"state":"OPEN","isDraft":false,"mergeable":"MERGEABLE","mergeStateStatus":"CLEAN","reviewDecision":null,"statusCheckRollup":[],"mergedAt":null}' "$n"
  exit 0
fi
if [ "$1" = "repo" ] && [ "$2" = "view" ]; then
  echo "acme/repo"
  exit 0
fi
if [ "$1" = "api" ]; then
  after=""
  for arg in "$@"; do
    case "$arg" in
      after=*) after="\${arg#after=}" ;;
    esac
  done
  if [ -z "$after" ]; then
    cat "${dir}/page-1.json"
  else
    cat "${dir}/page-after.json"
  fi
  exit 0
fi
echo "unexpected: $@" >&2
exit 1`,
    script,
    async (dir) => {
      await Bun.write(`${dir}/page-1.json`, pageJson(pages[0]));
      await Bun.write(`${dir}/page-after.json`, pageJson(pages[1]));
    },
  );

const readOneRow = (): string => `
${PRELUDE}
    const done = await execute({ prs: [11] });
    console.log("THREADS=" + done.output.rows[0].threads);
    console.log("DECISION=" + done.output.rows[0].decision);
    console.log("PROBLEMS=" + JSON.stringify(done.output.problems ?? ""));
  `;

describe("review threads are read across every page", () => {
  test("an unresolved thread on page 2 counts, so the row is not reported clean", async () => {
    const said = await withAPagingGh(
      [
        { hasNextPage: true, endCursor: "c1", resolved: [true] },
        { hasNextPage: false, endCursor: null, resolved: [true, false] },
      ],
      readOneRow,
    );

    expect(said).toContain("THREADS=1");
    expect(said).toContain("DECISION=blocker");
  }, 30_000);

  test("a fully resolved two-page PR still reads zero and stays ready", async () => {
    const said = await withAPagingGh(
      [
        { hasNextPage: true, endCursor: "c1", resolved: [true] },
        { hasNextPage: false, endCursor: null, resolved: [true, true] },
      ],
      readOneRow,
    );

    expect(said).toContain("THREADS=0");
    expect(said).toContain("DECISION=ready");
  }, 30_000);

  test("a reply that keeps pages coming is truncated with a problems line", async () => {
    const said = await withAPagingGh(
      [
        { hasNextPage: true, endCursor: "c1", resolved: [true] },
        { hasNextPage: true, endCursor: "c2", resolved: [true] },
      ],
      readOneRow,
    );

    expect(said).toContain("THREADS=0");
    expect(said).toContain("truncated");
    expect(said).not.toContain('PROBLEMS=""');
  }, 30_000);
});

describe("optionalKey wire boundary", () => {
  test("input optionals: absent decodes and encodes, explicit undefined refuses both ways", async () => {
    expect(Schema.decodeUnknownOption(Input)({})._tag).toBe("Some");
    for (const field of ["prs", "allowDraft"]) {
      expect(Schema.decodeUnknownOption(Input)({ [field]: undefined })._tag).toBe("None");
    }
    const encoded = Schema.encodeSync(Input)({});
    expect("prs" in encoded).toBe(false);
    expect("allowDraft" in encoded).toBe(false);
    expect(() => Schema.encodeSync(Input)({ prs: undefined } as never)).toThrow();
    const out = { stack: "clear", ready: [], rows: [] };
    expect(() => Schema.encodeSync(Output)(out as never)).not.toThrow();
    expect(() => Schema.encodeSync(Output)({ ...out, blocker: undefined } as never)).toThrow();
    expect(() => Schema.encodeSync(Output)({ ...out, problems: undefined } as never)).toThrow();
  });
});

describe("built context wiring", () => {
  test("stack serves a listing through a stubbed Process built context", async () => {
    const seen: Array<{ command: string; args: ReadonlyArray<string>; cwd: string }> = [];
    const stub = Layer.succeed(Process)({
      available: () => Effect.succeed(true),
      run: (input) => {
        seen.push({ command: input.command, args: input.args, cwd: input.cwd });
        if (input.args[0] === "repo") return Effect.succeed({ out: "acme/repo", err: "", code: 0 });
        if (input.args[0] === "pr")
          return Effect.succeed({
            out: JSON.stringify({
              number: 11,
              state: "OPEN",
              isDraft: false,
              mergeable: "MERGEABLE",
              mergeStateStatus: "CLEAN",
              reviewDecision: null,
              statusCheckRollup: [],
              mergedAt: null,
            }),
            err: "",
            code: 0,
          });
        return Effect.succeed({
          out: '{"data":{"repository":{"pullRequest":{"reviewThreads":{"nodes":[]}}}}}',
          err: "",
          code: 0,
        });
      },
    });
    const built = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          return yield* Layer.build(stackLayer("/repo-work").pipe(Layer.provideMerge(stub)));
        }),
      ),
    );
    const tool = stack(built);
    const res = await Effect.runPromise(tool.execute({ prs: [11] }, {} as never));
    expect(res.output?.rows.map((row) => row.number)).toEqual([11]);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((call) => call.cwd === "/repo-work")).toBe(true);
    expect(seen.every((call) => call.command === "gh")).toBe(true);
  });
});

describe("listing shape validation", () => {
  test("malformed elements are problems, not defects or undefined numbers", () => {
    for (const out of ["[null]", "[42]", '[{"number":"x"}]', '[{"number":1.5}]', "not json"]) {
      const listing = listingOf({ out, err: "", code: 0 });
      expect("problem" in listing).toBe(true);
    }
  });
});

describe("shape-bad rows do not kill the stack", () => {
  test("a shape-bad pr view becomes an unreadable row and its sibling survives", async () => {
    const stub = Layer.succeed(Process)({
      available: () => Effect.succeed(true),
      run: (input) => {
        if (input.args[0] === "repo") return Effect.succeed({ out: "acme/repo", err: "", code: 0 });
        if (input.args[0] === "pr")
          return Effect.succeed({
            out:
              input.args[2] === "11"
                ? "{}"
                : JSON.stringify({
                    number: 22,
                    state: "OPEN",
                    isDraft: false,
                    mergeable: "MERGEABLE",
                    mergeStateStatus: "CLEAN",
                    reviewDecision: null,
                    statusCheckRollup: [],
                    mergedAt: null,
                  }),
            err: "",
            code: 0,
          });
        return Effect.succeed({
          out: '{"data":{"repository":{"pullRequest":{"reviewThreads":{"nodes":[]}}}}}',
          err: "",
          code: 0,
        });
      },
    });
    const built = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          return yield* Layer.build(stackLayer("/repo-work").pipe(Layer.provideMerge(stub)));
        }),
      ),
    );
    const res = await Effect.runPromise(stack(built).execute({ prs: [11, 22] }, {} as never));
    expect(res.output?.rows.map((row) => row.number)).toEqual([11, 22]);
    expect(res.output?.rows[0]?.blocker?.kind).toBe("unreadable");
    expect(res.output?.rows[1]?.decision).toBe("ready");
    expect(res.output?.problems).toContain("returned a shape this reader does not accept");
  });

  test("gh absence refuses the listing and marks rows unreadable without spawning", async () => {
    let runs = 0;
    const stub = Layer.succeed(Process)({
      available: () => Effect.succeed(false),
      run: () => {
        runs += 1;
        return Effect.fail(new SpawnError({ message: "spawn gh ENOENT" }));
      },
    });
    const built = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          return yield* Layer.build(stackLayer("/repo-work").pipe(Layer.provideMerge(stub)));
        }),
      ),
    );
    const tool = stack(built);
    const listingExit = await Effect.runPromiseExit(tool.execute({}, {} as never));
    expect(Exit.isFailure(listingExit)).toBe(true);
    expect(runs).toBe(0);
    const rowRes = await Effect.runPromise(tool.execute({ prs: [11] }, {} as never));
    expect(rowRes.output?.problems).toContain("`gh` is not on PATH, so this row decides nothing");
    expect(rowRes.output?.rows[0]?.blocker?.kind).toBe("unreadable");
    expect(runs).toBe(1);
  });

  test("interrupting a never-returning spawn surfaces as interruption", async () => {
    const stub = Layer.succeed(Process)({
      available: () => Effect.succeed(true),
      run: () => Effect.never,
    });
    const built = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          return yield* Layer.build(stackLayer("/repo-work").pipe(Layer.provideMerge(stub)));
        }),
      ),
    );
    const fiber = await Effect.runPromise(
      Effect.forkDetach(stack(built).execute({ prs: [11] }, {} as never)),
    );
    await Effect.runPromise(Fiber.interrupt(fiber));
    const exit = await Effect.runPromise(Fiber.await(fiber));
    expect(Exit.isFailure(exit) && Cause.hasInterrupts(exit.cause)).toBe(true);
  });
});

describe("row blocker boundary", () => {
  test("row blocker: absent encodes, explicit undefined refuses decode and encode", () => {
    const row = {
      number: 11,
      kind: "open",
      mergeable: "MERGEABLE",
      mergeStateStatus: "CLEAN",
      isDraft: false,
      reviewDecision: "APPROVED",
      ci: "clean",
      threads: 0,
      decision: "ready",
    };
    const out = { stack: "clear", ready: [11], rows: [row] };
    expect(Schema.decodeUnknownOption(Output)(out)._tag).toBe("Some");
    expect(
      Schema.decodeUnknownOption(Output)({
        ...out,
        rows: [{ ...row, blocker: undefined }],
      })._tag,
    ).toBe("None");
    expect(() => Schema.encodeSync(Output)(out as never)).not.toThrow();
    expect(() =>
      Schema.encodeSync(Output)({ ...out, rows: [{ ...row, blocker: undefined }] } as never),
    ).toThrow();
  });
});

const facts = (number: number): string =>
  JSON.stringify({
    number,
    state: "OPEN",
    isDraft: false,
    mergeable: "MERGEABLE",
    mergeStateStatus: "CLEAN",
    reviewDecision: null,
    statusCheckRollup: [],
    mergedAt: null,
  });

const graphqlReply = (pullRequest: Record<string, unknown>): string =>
  JSON.stringify({
    data: {
      repository: {
        pullRequest: {
          reviewThreads: { nodes: [] },
          ...pullRequest,
        },
      },
    },
  });

const runStubbed = async (
  run: (input: {
    command: string;
    args: ReadonlyArray<string>;
    cwd: string;
  }) => Effect.Effect<{ out: string; err: string; code: number }, SpawnError>,
  input: Record<string, unknown>,
) => {
  const stub = Layer.succeed(Process)({
    available: () => Effect.succeed(true),
    run: (request) => run(request),
  });
  const built = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        return yield* Layer.build(stackLayer("/repo-work").pipe(Layer.provideMerge(stub)));
      }),
    ),
  );
  return Effect.runPromise(stack(built).execute(input as never, {} as never));
};

const combinedPr = (number: number, over: Record<string, unknown> = {}) => ({
  stack: { number: 7, size: 2, baseRefName: "main" },
  stackEntry: { position: number === 11 ? 1 : 2 },
  isInMergeQueue: false,
  isMergeQueueEnabled: false,
  mergeQueueEntry: null,
  autoMergeRequest: null,
  baseRefName: "main",
  headRefName: `feat-${number}`,
  headRefOid: `sha-${number}`,
  ...over,
});

describe("native stack and queue evidence", () => {
  test("a queued stacked PR waits, carries placement, and suppresses landing", async () => {
    const res = await runStubbed(
      (request) => {
        if (request.args[0] === "repo")
          return Effect.succeed({ out: "acme/repo", err: "", code: 0 });
        if (request.args[0] === "pr") return Effect.succeed({ out: facts(11), err: "", code: 0 });
        return Effect.succeed({
          out: graphqlReply(
            combinedPr(11, {
              isInMergeQueue: true,
              isMergeQueueEnabled: true,
              mergeQueueEntry: {
                state: "AWAITING_CHECKS",
                position: 1,
                enqueuedAt: "2026-12-19T00:00:00Z",
                estimatedTimeToMerge: 60,
              },
            }),
          ),
          err: "",
          code: 0,
        });
      },
      { prs: [11] },
    );
    const row = res.output?.rows[0];
    expect(row?.decision).toBe("waiting");
    expect(row?.queue).toEqual({
      kind: "queued",
      state: "AWAITING_CHECKS",
      position: 1,
      enqueuedAt: "2026-12-19T00:00:00Z",
      estimatedTimeToMerge: 60,
    });
    expect(row?.stack).toEqual({ number: 7, position: 1, size: 2, base: "main" });
    expect(res.output?.topology).toEqual({
      kind: "native",
      stacks: [{ number: 7, base: "main", prs: [11], open: [11], complete: false }],
    });
    expect(res.output?.landing).toEqual({ frontier: 11, ceiling: null, queued: [11] });
    expect(res.output?.capabilities).toEqual({ stack: true, queue: true, autoMerge: true });
  });

  test("an UNMERGEABLE entry is a merge-gate blocker", async () => {
    const res = await runStubbed(
      (request) => {
        if (request.args[0] === "repo")
          return Effect.succeed({ out: "acme/repo", err: "", code: 0 });
        if (request.args[0] === "pr") return Effect.succeed({ out: facts(11), err: "", code: 0 });
        return Effect.succeed({
          out: graphqlReply(
            combinedPr(11, {
              isInMergeQueue: true,
              isMergeQueueEnabled: true,
              mergeQueueEntry: {
                state: "UNMERGEABLE",
                position: 1,
                enqueuedAt: "2026-12-19T00:00:00Z",
              },
            }),
          ),
          err: "",
          code: 0,
        });
      },
      { prs: [11] },
    );
    expect(res.output?.rows[0]?.blocker).toEqual({
      kind: "merge-gate",
      pr: 11,
      detail: "merge-queue-unmergeable",
    });
  });

  test("a host that rejects the extended query falls back to legacy threads", async () => {
    let apiCalls = 0;
    const res = await runStubbed(
      (request) => {
        if (request.args[0] === "repo")
          return Effect.succeed({ out: "acme/repo", err: "", code: 0 });
        if (request.args[0] === "pr") return Effect.succeed({ out: facts(11), err: "", code: 0 });
        apiCalls += 1;
        if (apiCalls === 1)
          return Effect.succeed({ out: "", err: "Field 'stack' doesn't exist", code: 1 });
        return Effect.succeed({
          out: '{"data":{"repository":{"pullRequest":{"reviewThreads":{"nodes":[]}}}}}',
          err: "",
          code: 0,
        });
      },
      { prs: [11] },
    );
    expect(apiCalls).toBe(2);
    expect(res.output?.rows[0]?.decision).toBe("ready");
    expect(res.output?.capabilities).toEqual({ stack: false, queue: false, autoMerge: false });
  });

  test("stackNumber selects the REST stack bottom to top", async () => {
    const res = await runStubbed(
      (request) => {
        if (request.args[0] === "repo")
          return Effect.succeed({ out: "acme/repo", err: "", code: 0 });
        if (request.args.some((arg) => arg.includes("/stacks/7")))
          return Effect.succeed({
            out: JSON.stringify({
              number: 7,
              base: { ref: "main" },
              pull_requests: [{ number: 11 }, { number: 22 }],
            }),
            err: "",
            code: 0,
          });
        if (request.args[0] === "pr")
          return Effect.succeed({ out: facts(Number(request.args[2])), err: "", code: 0 });
        const numberArg = request.args.find((arg) => arg.startsWith("number="));
        const number = Number(numberArg?.slice("number=".length));
        return Effect.succeed({
          out: graphqlReply(combinedPr(number)),
          err: "",
          code: 0,
        });
      },
      { stackNumber: 7 },
    );
    expect(res.output?.rows.map((row) => row.number)).toEqual([11, 22]);
    expect(res.output?.topology).toEqual({
      kind: "native",
      stacks: [{ number: 7, base: "main", prs: [11, 22], open: [11, 22], complete: true }],
    });
    expect(res.output?.landing).toEqual({ frontier: 11, ceiling: 22, queued: [] });
  });

  test("passing both prs and stackNumber refuses before any process", async () => {
    let runs = 0;
    const stub = Layer.succeed(Process)({
      available: () => Effect.succeed(true),
      run: () => {
        runs += 1;
        return Effect.succeed({ out: "", err: "", code: 0 });
      },
    });
    const built = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          return yield* Layer.build(stackLayer("/repo-work").pipe(Layer.provideMerge(stub)));
        }),
      ),
    );
    const result = await Effect.runPromiseExit(
      stack(built).execute({ prs: [11], stackNumber: 7 }, {} as never),
    );
    expect(Exit.isFailure(result)).toBe(true);
    expect(runs).toBe(0);
  });
});
