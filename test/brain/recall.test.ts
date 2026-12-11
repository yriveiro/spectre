import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import type { Edge } from "../../tools/definitions/brain/ledger";
import type { Claim } from "../../tools/definitions/brain/neuron";
import { recall } from "../../tools/definitions/brain/recall";

const run = (input: {
  readonly claims: ReadonlyArray<Claim>;
  readonly edges: ReadonlyArray<Edge>;
  readonly query: string;
  readonly budget: number;
}) => Effect.runPromise(recall(input));

const ids = (claims: ReadonlyArray<Claim>): ReadonlyArray<string> =>
  claims.map((claim) => claim.id);

const edgeBetween = (
  kind: Edge["kind"],
  from: string,
  to: string | null,
  why = "same write path",
  at = "2026-09-04T00:00:00.000Z",
): Edge => ({
  kind,
  from,
  to,
  why,
  at,
  until: null,
});

const canvas: Claim = {
  id: "0199b600000000000000000001",
  kind: "gotcha",
  claim: "canvas save allocates a directory",
  subject: ["tools/definitions/canvas/content.ts"],
  at: "2026-09-01T00:00:00.000Z",
  path: "/brain/neurons/0199b600000000000000000001.md",
};

const routing: Claim = {
  id: "0199b600000000000000000002",
  kind: "decision",
  claim: "routing reads profiles from spectre jsonc",
  subject: ["tools/definitions/routing/load.ts"],
  at: "2026-09-02T00:00:00.000Z",
  path: "/brain/neurons/0199b600000000000000000002.md",
};

const ledger: Claim = {
  id: "0199b600000000000000000003",
  kind: "lesson",
  claim: "ledger appends edges atomically",
  subject: ["tools/definitions/brain/ledger.ts"],
  at: "2026-09-03T00:00:00.000Z",
  path: "/brain/neurons/0199b600000000000000000003.md",
};

describe("recall", () => {
  test("a query matching one headline returns that claim and nothing else", async () => {
    expect(
      await run({
        claims: [canvas, routing, ledger],
        edges: [],
        query: "canvas save allocates",
        budget: 1000,
      }),
    ).toEqual({
      claims: [canvas],
      edges: [],
      sources: [canvas.path],
      problems: [],
      clipped: false,
    });
  });

  test("a query matching nothing returns empty arrays and a problems entry", async () => {
    expect(
      await run({
        claims: [canvas, routing],
        edges: [],
        query: "bananas orbit",
        budget: 1000,
      }),
    ).toEqual({
      claims: [],
      edges: [],
      sources: [],
      problems: ['no match for query "bananas orbit"'],
      clipped: false,
    });
  });

  test("a relates chain spreads two hops from the seed", async () => {
    const a: Claim = {
      ...canvas,
      claim: "canvas save allocates a directory for the page",
      subject: [],
    };
    const b: Claim = {
      ...routing,
      id: "0199b60000000000000000000b",
      claim: "atomic rename lands the page without tears",
      subject: [],
      path: "/brain/neurons/0199b60000000000000000000b.md",
    };
    const c: Claim = {
      ...ledger,
      id: "0199b60000000000000000000c",
      claim: "injected memory wears an envelope",
      subject: [],
      path: "/brain/neurons/0199b60000000000000000000c.md",
    };
    const answer = await run({
      claims: [a, b, c],
      edges: [edgeBetween("relates", a.id, b.id), edgeBetween("relates", b.id, c.id)],
      query: "canvas save allocates",
      budget: 1000,
    });
    expect(ids(answer.claims)).toEqual([a.id, b.id, c.id]);
    expect(answer.edges).toHaveLength(2);
    expect(answer.clipped).toBe(false);
  });

  test("the third hop stays out of the answer", async () => {
    const mk = (id: string, word: string): Claim => ({
      id,
      kind: "lesson",
      claim: `canvas save allocates ${word}`,
      subject: [],
      at: "2026-09-01T00:00:00.000Z",
      path: `/brain/neurons/${id}.md`,
    });
    const a = mk("0199b6000000000000000000a1", "alpha");
    const b: Claim = { ...mk("0199b6000000000000000000b1", "beta"), claim: "zebra panel" };
    const c: Claim = { ...b, id: "0199b6000000000000000000c1", claim: "yodel shelf" };
    const d: Claim = { ...b, id: "0199b6000000000000000000d1", claim: "xerox bench" };
    const answer = await run({
      claims: [a, b, c, d],
      edges: [
        edgeBetween("relates", a.id, b.id),
        edgeBetween("relates", b.id, c.id),
        edgeBetween("relates", c.id, d.id),
      ],
      query: "canvas save allocates",
      budget: 1000,
    });
    expect(ids(answer.claims)).toEqual([a.id, b.id, c.id]);
  });

  test("a demoted edge is not traversed", async () => {
    const answer = await run({
      claims: [canvas, ledger],
      edges: [
        {
          kind: "demoted",
          from: canvas.id,
          to: ledger.id,
          why: "stale grouping",
          at: "2026-09-05T00:00:00.000Z",
          until: null,
        },
      ],
      query: "canvas save allocates",
      budget: 1000,
    });
    expect(ids(answer.claims)).toEqual([canvas.id]);
    expect(answer.edges).toEqual([]);
    expect(answer.problems).toEqual([]);
  });

  test("a demoted claim is excluded whether matched directly or reached through relates", async () => {
    const direct = await run({
      claims: [canvas, routing],
      edges: [
        {
          kind: "demoted",
          from: canvas.id,
          to: null,
          why: "disproven in live run",
          at: "2026-09-05T00:00:00.000Z",
          until: null,
        },
      ],
      query: "canvas save allocates",
      budget: 1000,
    });
    expect(ids(direct.claims)).toEqual([]);

    const neighbour = await run({
      claims: [routing, canvas],
      edges: [
        {
          kind: "relates",
          from: routing.id,
          to: canvas.id,
          why: "shared config",
          at: "2026-09-04T00:00:00.000Z",
          until: null,
        },
        {
          kind: "demoted",
          from: canvas.id,
          to: null,
          why: "disproven in live run",
          at: "2026-09-05T00:00:00.000Z",
          until: null,
        },
      ],
      query: "routing reads profiles",
      budget: 1000,
    });
    expect(ids(neighbour.claims)).toEqual([routing.id]);
    expect(neighbour.edges).toEqual([]);
  });

  test("a supersedes chain longer than two hops resolves to the live terminal claim", async () => {
    const mk = (id: string, text: string, at: string): Claim => ({
      id,
      kind: "constraint",
      claim: text,
      subject: [],
      at,
      path: `/brain/neurons/${id}.md`,
    });
    const v1 = mk(
      "0199b6000000000000000000s1",
      "ripwire worktree rule v1",
      "2026-10-01T00:00:00.000Z",
    );
    const v2 = mk("0199b6000000000000000000s2", "spectre mode rule v2", "2026-10-02T00:00:00.000Z");
    const v3 = mk(
      "0199b6000000000000000000s3",
      "fenced block check v3",
      "2026-10-03T00:00:00.000Z",
    );
    const v4 = mk(
      "0199b6000000000000000000s4",
      "branch pickup decision v4",
      "2026-10-04T00:00:00.000Z",
    );

    const answer = await run({
      claims: [v1, v2, v3, v4],
      edges: [
        edgeBetween("supersedes", v1.id, v2.id, "updated contract", "2026-10-02T00:00:00.000Z"),
        edgeBetween("supersedes", v2.id, v3.id, "updated contract", "2026-10-03T00:00:00.000Z"),
        edgeBetween("supersedes", v3.id, v4.id, "updated contract", "2026-10-04T00:00:00.000Z"),
      ],
      query: "ripwire",
      budget: 1000,
    });
    expect(ids(answer.claims)).toEqual([v4.id]);
  });

  test("a superseded claim whose replacement is demoted returns neither claim", async () => {
    const old: Claim = {
      ...canvas,
      id: "0199b6000000000000000000d1",
      claim: "legacy canvas cache directory",
    };
    const replacement: Claim = {
      ...canvas,
      id: "0199b6000000000000000000d2",
      claim: "artifact store replaces legacy cache",
    };
    const answer = await run({
      claims: [old, replacement],
      edges: [
        {
          kind: "supersedes",
          from: old.id,
          to: replacement.id,
          why: "moved to artifacts",
          at: "2026-10-01T00:00:00.000Z",
          until: null,
        },
        {
          kind: "demoted",
          from: replacement.id,
          to: null,
          why: "reverted",
          at: "2026-10-02T00:00:00.000Z",
          until: null,
        },
      ],
      query: "legacy cache",
      budget: 1000,
    });
    expect(ids(answer.claims)).toEqual([]);
  });

  test("a supersedes cycle terminates cleanly and reports the cycle in problems", async () => {
    const a: Claim = { ...canvas, id: "0199b6000000000000000000c8", claim: "cycle alpha claim" };
    const b: Claim = { ...routing, id: "0199b6000000000000000000c9", claim: "cycle beta claim" };
    const answer = await run({
      claims: [a, b],
      edges: [
        {
          kind: "supersedes",
          from: a.id,
          to: b.id,
          why: "replaced by b",
          at: "2026-10-01T00:00:00.000Z",
          until: null,
        },
        {
          kind: "supersedes",
          from: b.id,
          to: a.id,
          why: "replaced by a",
          at: "2026-10-02T00:00:00.000Z",
          until: null,
        },
      ],
      query: "cycle alpha",
      budget: 1000,
    });
    expect(ids(answer.claims)).toEqual([]);
    expect(answer.problems.some((problem) => problem.includes("cycle"))).toBe(true);
  });

  test("a relates edge pointing at a superseded claim carries forward to its replacement", async () => {
    const old: Claim = {
      ...routing,
      id: "0199b6000000000000000000r1",
      claim: "old routing profile table",
    };
    const fresh: Claim = {
      ...routing,
      id: "0199b6000000000000000000r2",
      claim: "new routing allowlist priority",
    };
    const answer = await run({
      claims: [canvas, old, fresh],
      edges: [
        {
          kind: "relates",
          from: canvas.id,
          to: old.id,
          why: "shared plugin context",
          at: "2026-10-01T00:00:00.000Z",
          until: null,
        },
        {
          kind: "supersedes",
          from: old.id,
          to: fresh.id,
          why: "allowlist replaced static profile table",
          at: "2026-10-05T00:00:00.000Z",
          until: null,
        },
      ],
      query: "canvas save allocates",
      budget: 1000,
    });
    expect(ids(answer.claims)).toEqual([canvas.id, fresh.id]);
    expect(answer.edges).toEqual([
      {
        kind: "relates",
        from: canvas.id,
        to: fresh.id,
        why: "shared plugin context",
        at: "2026-10-01T00:00:00.000Z",
        until: null,
      },
    ]);
  });

  test("a supersedes edge keeps the newer claim and drops the older", async () => {
    const old: Claim = {
      id: "0199b6000000000000000000e1",
      kind: "decision",
      claim: "flat notes live beside the code",
      subject: [],
      at: "2026-09-01T00:00:00.000Z",
      path: "/brain/neurons/0199b6000000000000000000e1.md",
    };
    const fresh: Claim = {
      id: "0199b6000000000000000000e2",
      kind: "decision",
      claim: "flat notes replaced by ledger entries",
      subject: [],
      at: "2026-09-20T00:00:00.000Z",
      path: "/brain/neurons/0199b6000000000000000000e2.md",
    };
    const answer = await run({
      claims: [old, fresh],
      edges: [
        {
          kind: "supersedes",
          from: old.id,
          to: fresh.id,
          why: "ledger replaced flat notes",
          at: "2026-09-20T00:00:00.000Z",
          until: null,
        },
      ],
      query: "flat notes ledger",
      budget: 1000,
    });
    expect(ids(answer.claims)).toEqual([fresh.id]);
  });

  test("equal relevance breaks the tie by recency", async () => {
    const old: Claim = {
      ...canvas,
      id: "0199b6000000000000000000f1",
      path: "/brain/neurons/0199b6000000000000000000f1.md",
      at: "2026-09-01T00:00:00.000Z",
    };
    const fresh: Claim = {
      ...canvas,
      id: "0199b6000000000000000000f2",
      path: "/brain/neurons/0199b6000000000000000000f2.md",
      at: "2026-09-20T00:00:00.000Z",
    };
    const answer = await run({
      claims: [old, fresh],
      edges: [],
      query: "canvas save allocates",
      budget: 1000,
    });
    expect(ids(answer.claims)).toEqual([fresh.id, old.id]);
  });

  test("a budget smaller than the top claim clips with the reason in problems", async () => {
    const answer = await run({ claims: [canvas], edges: [], query: "canvas save", budget: 1 });
    expect(answer.claims).toEqual([]);
    expect(answer.clipped).toBe(true);
    expect(answer.problems).toHaveLength(1);
    expect(answer.problems[0]).toMatch(/^budget 1 tokens holds no more/);
  });

  test("a query naming a subject path matches through the subject", async () => {
    const target: Claim = {
      id: "0199b6000000000000000000a7",
      kind: "decision",
      claim: "single reader owns the catalog entry",
      subject: ["tools/definitions/routing/index.ts"],
      at: "2026-09-06T00:00:00.000Z",
      path: "/brain/neurons/0199b6000000000000000000a7.md",
    };
    const other: Claim = {
      id: "0199b6000000000000000000b7",
      kind: "lesson",
      claim: "canvas page persists after session ends",
      subject: ["README.md"],
      at: "2026-09-01T00:00:00.000Z",
      path: "/brain/neurons/0199b6000000000000000000b7.md",
    };
    const answer = await run({
      claims: [target, other],
      edges: [],
      query: "tools/definitions/routing/index.ts",
      budget: 1000,
    });
    expect(ids(answer.claims)).toEqual([target.id]);
  });

  test("a malformed edge is skipped with the reason in problems", async () => {
    const answer = await run({
      claims: [canvas],
      edges: [
        {
          kind: "relates",
          from: canvas.id,
          to: "0199b60000000000000000ffff",
          why: "points nowhere",
          at: "2026-09-04T00:00:00.000Z",
          until: null,
        },
      ],
      query: "canvas save",
      budget: 1000,
    });
    expect(ids(answer.claims)).toEqual([canvas.id]);
    expect(answer.problems).toHaveLength(1);
    expect(answer.problems[0]).toMatch(/skipped: unknown claim/);
  });
});
