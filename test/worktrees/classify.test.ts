import { describe, expect, test } from "bun:test";
import {
  bucket,
  count,
  type Dependency,
  dirtyLabel,
  type Evidence,
  prFor,
  refusal,
  type Start,
  trackedChanges,
} from "../../tools/definitions/worktrees/classify";
import {
  type ListedWorktree,
  type PullRequest,
  trunkOf,
} from "../../tools/definitions/worktrees/read";

/**
 * The bucket is the only judgement this tool makes, so it is the part tested against
 * literals. Every row below is one branch of the rule in `classify.ts`; a classifier
 * that returned `undefined` fails all of them.
 */

const clean: Evidence = { dirty: { kind: "clean" }, merged: true, patches: "landed", pushed: true };
const wip: Evidence = { ...clean, dirty: { kind: "wip", count: 1 } };
const scratch: Evidence = { ...clean, dirty: { kind: "scratch", count: 1 } };
const ledgerScratch: Evidence = {
  ...clean,
  dirty: { kind: "scratch", count: 1, ledgerOnly: true },
};

describe("what outranks what", () => {
  test("tracked edits hold a worktree that also landed", () => {
    expect(bucket(wip)).toBe("hold-wip");
  });

  test("a branch that landed is safe when clean or holding only the goal ledger", () => {
    expect(bucket(clean)).toBe("safe");
    expect(bucket(ledgerScratch)).toBe("safe");
  });

  test("squash evidence counts as landed on its own, since ancestry cannot see it", () => {
    expect(
      bucket({ dirty: { kind: "clean" }, merged: false, patches: "landed", pushed: true }),
    ).toBe("safe");
  });

  test("non-ledger untracked files move a landed branch to review", () => {
    expect(bucket(scratch)).toBe("review");
  });
});

describe("what the absence of a copy is worth", () => {
  test("a branch git hosts nowhere is held, not merely reviewed", () => {
    expect(
      bucket({ dirty: { kind: "clean" }, merged: false, patches: "unlanded", pushed: false }),
    ).toBe("hold-unpushed");
  });

  test("a pushed branch that did not land is review, never safe", () => {
    // It may carry an open pull request, which git cannot see.
    expect(
      bucket({ dirty: { kind: "clean" }, merged: false, patches: "unlanded", pushed: true }),
    ).toBe("review");
  });
});

describe("a read that failed is not the reassuring answer", () => {
  test("an unknown dirty never reaches safe", () => {
    // `clean` is what the delete decision reads as a licence, so a failed status
    // must not become it.
    expect(
      bucket({ dirty: { kind: "unknown" }, merged: false, patches: "unlanded", pushed: true }),
    ).toBe("review");
    expect(
      bucket({
        dirty: { kind: "unknown" },
        merged: "unknown",
        patches: "unknown",
        pushed: "unknown",
      }),
    ).toBe("review");
  });

  test("unknown base with no other proof is review, not safe", () => {
    expect(
      bucket({ dirty: { kind: "clean" }, merged: "unknown", patches: "unknown", pushed: true }),
    ).toBe("review");
  });

  test("an unknown dirty stays review even when the branch merged and landed", () => {
    expect(
      bucket({ dirty: { kind: "unknown" }, merged: true, patches: "landed", pushed: true }),
    ).toBe("review");
  });
});

describe("count", () => {
  test("tallies all four buckets from zero", () => {
    expect(count([])).toEqual({ "hold-wip": 0, "hold-unpushed": 0, safe: 0, review: 0 });
  });

  test("each row lands in exactly one bucket", () => {
    const rows: ReadonlyArray<Evidence> = [
      wip,
      clean,
      { dirty: { kind: "clean" }, merged: false, patches: "unlanded", pushed: false },
    ];
    expect(count(rows.map((evidence) => ({ bucket: bucket(evidence) })))).toEqual({
      "hold-wip": 1,
      "hold-unpushed": 1,
      safe: 1,
      review: 0,
    });
  });
});

describe("tracked edits, counted once for both consumers", () => {
  test("untracked lines are scratch, not WIP", () => {
    expect(dirtyLabel(trackedChanges("?? new.txt\n?? other.txt"))).toBe("scratch:2");
  });

  test("a tracked line is WIP even beside untracked ones", () => {
    expect(dirtyLabel(trackedChanges(" M a.ts\n?? new.txt"))).toBe("wip:1");
  });

  test("nothing at all is clean", () => {
    expect(dirtyLabel(trackedChanges(""))).toBe("clean");
  });

  test("ledger-only scratch is marked ledgerOnly while arbitrary scratch is not", () => {
    expect(trackedChanges("?? .spectre/run.md")).toEqual({
      tracked: 0,
      scratch: 1,
      ledgerOnly: true,
    });
    expect(trackedChanges("?? .spectre/run.md\n?? extra.txt")).toEqual({
      tracked: 0,
      scratch: 2,
      ledgerOnly: false,
    });
    expect(trackedChanges(" M a.ts\n?? .spectre/run.md")).toEqual({
      tracked: 1,
      scratch: 1,
      ledgerOnly: false,
    });
  });
});

describe("prFor", () => {
  const pr = (number: number, state: string, headRefName: string): PullRequest => ({
    number,
    state,
    headRefName,
  });
  test("no pull request reads as `-`", () => {
    expect(prFor("feat", [])).toBe("-");
  });

  test("a branch that is not named reads as `-`", () => {
    expect(prFor("feat", [pr(1, "OPEN", "other")])).toBe("-");
  });

  test("one match is reported as number and state", () => {
    expect(prFor("feat", [pr(12, "MERGED", "feat")])).toBe("#12/MERGED");
  });

  test("a reused branch name prefers the request that is still open", () => {
    // A branch outlives its pull request, so one name can carry several. The closed
    // one is proof the author let it go, and answering with it would report a branch
    // somebody is waiting on as finished.
    expect(prFor("feat", [pr(12, "MERGED", "feat"), pr(13, "OPEN", "feat")])).toBe("#13/OPEN");
  });

  test("two finished requests answer with either", () => {
    expect(["#12/CLOSED", "#9/CLOSED"]).toContain(
      prFor("feat", [pr(12, "CLOSED", "feat"), pr(9, "CLOSED", "feat")]),
    );
  });
});

/**
 * The trunk is not reliably called `main`, so it cannot be a branch-name lookup. The
 * order below is the contract: what `origin/HEAD` marked wins, then the conventional
 * names, then the only non-bare row there is. The table is the resolver itself, with
 * the rows `git worktree list --porcelain` would hand it and nothing else.
 */
describe("which worktree is the trunk", () => {
  const bare: ListedWorktree = { directory: "/r/bare", bare: true };

  const cases: ReadonlyArray<{
    readonly name: string;
    readonly rows: ReadonlyArray<ListedWorktree>;
    readonly trunk: string | undefined;
  }> = [
    {
      name: "bare plus main",
      rows: [bare, { directory: "/r/main", branch: "main" }],
      trunk: "/r/main",
    },
    {
      name: "bare plus master",
      rows: [bare, { directory: "/r/master", branch: "master" }],
      trunk: "/r/master",
    },
    {
      name: "an ordinary main checkout",
      rows: [{ directory: "/r", branch: "main" }],
      trunk: "/r",
    },
    {
      name: "an ordinary master checkout",
      rows: [{ directory: "/r", branch: "master" }],
      trunk: "/r",
    },
    {
      name: "no remote and no conventional name",
      rows: [{ directory: "/r", branch: "work" }],
      trunk: "/r",
    },
    {
      name: "the row origin/HEAD marked, ahead of a main row",
      rows: [
        bare,
        { directory: "/r/develop", branch: "develop", trunk: true },
        { directory: "/r/main", branch: "main" },
      ],
      trunk: "/r/develop",
    },
    {
      name: "nothing but a bare repository",
      rows: [bare],
      trunk: undefined,
    },
  ];

  for (const one of cases) {
    test(one.name, () => {
      expect(trunkOf(one.rows)?.directory).toBe(one.trunk);
    });
  }
});

describe("a declared dependency gates the cut", () => {
  const rows: Start["rows"] = [{ directory: "/repo", branch: "main", trunk: true }];

  const start = (over: Partial<Start> = {}): Start => ({
    name: "dependent-work",
    branch: "dependent-work",
    root: "/repo-worktrees",
    base: "main",
    requestedBase: undefined,
    branchState: { kind: "new" },
    sessionDirectory: "/repo",
    rows,
    dependency: undefined,
    dependencyStacks: false,
    allowUnmergedReason: undefined,
    ...over,
  });

  const open227: Dependency = {
    kind: "unmerged",
    given: 227,
    branch: "low-level-review",
    number: 227,
    closed: false,
  };

  test("no dependency declared leaves the start alone", () => {
    expect(refusal(start())).toBeUndefined();
  });

  test("a merged dependency leaves the start alone", () => {
    expect(
      refusal(
        start({
          dependency: { kind: "merged", given: 227, branch: "low-level-review", number: 227 },
        }),
      ),
    ).toBeUndefined();
  });

  test("an unmerged dependency cut from the trunk is refused naming the stack fix", () => {
    const blocked = refusal(start({ dependency: open227 }));
    expect(blocked?.kind).toBe("unmerged-dependency");
    expect(blocked?.why).toContain("227");
    expect(blocked?.why).toContain("low-level-review");
    expect(blocked?.why).toContain('base: "low-level-review"');
  });

  test("an unmerged dependency cut from its own branch passes", () => {
    expect(refusal(start({ dependency: open227, dependencyStacks: true }))).toBeUndefined();
  });

  test("a stated reason for independent work passes", () => {
    expect(
      refusal(start({ dependency: open227, allowUnmergedReason: "bug reproduced on trunk" })),
    ).toBeUndefined();
  });

  test("a blank reason does not pass", () => {
    expect(refusal(start({ dependency: open227, allowUnmergedReason: "   " }))?.kind).toBe(
      "unmerged-dependency",
    );
  });

  test("a dependency closed without merging is named as closed", () => {
    const blocked = refusal(start({ dependency: { ...open227, closed: true } }));
    expect(blocked?.kind).toBe("unmerged-dependency");
    expect(blocked?.why).toContain("closed");
  });

  test("stack and queue context enriches the refusal without changing its kind", () => {
    const blocked = refusal(
      start({
        dependency: {
          ...open227,
          stack: { number: 7, position: 2, size: 3, base: "main" },
          queued: true,
        },
      }),
    );
    expect(blocked?.kind).toBe("unmerged-dependency");
    expect(blocked?.why).toContain("stack #7 position 2/3 targeting main");
    expect(blocked?.why).toContain("queued for merge");
  });

  test("an unresolvable dependency is refused naming what was given", () => {
    const blocked = refusal(
      start({ dependency: { kind: "missing", given: "nope", why: "no such branch" } }),
    );
    expect(blocked?.kind).toBe("unmerged-dependency");
    expect(blocked?.why).toContain("nope");
    expect(blocked?.why).toContain("no such branch");
  });

  test("picking up an existing branch is not gated on the dependency", () => {
    expect(
      refusal(start({ dependency: open227, branchState: { kind: "existing" } })),
    ).toBeUndefined();
  });

  test("a session that cannot be placed is still refused first", () => {
    expect(refusal(start({ dependency: open227, sessionDirectory: undefined }))?.kind).toBe(
      "wrong-session",
    );
  });
});
