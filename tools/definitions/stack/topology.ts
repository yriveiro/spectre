import type { Snapshot, StackPlacement } from "./classify";

export type StackSummary = {
  readonly number: number;
  readonly base: string;
  readonly prs: ReadonlyArray<number>;
  readonly open: ReadonlyArray<number>;
  readonly complete: boolean;
};

export type Topology =
  | { readonly kind: "native"; readonly stacks: ReadonlyArray<StackSummary> }
  | { readonly kind: "chain"; readonly chains: ReadonlyArray<ReadonlyArray<number>> }
  | { readonly kind: "list" }
  | { readonly kind: "unavailable"; readonly why: string };

type RowFacts = {
  readonly number: number;
  readonly kind: Snapshot["kind"];
  readonly stack?: StackPlacement;
  readonly base?: string;
  readonly head?: string;
};

export const summarizeStacks = (rows: ReadonlyArray<RowFacts>): ReadonlyArray<StackSummary> => {
  const groups = new Map<
    number,
    {
      base: string;
      size: number;
      entries: Array<{ position: number; number: number; kind: Snapshot["kind"] }>;
    }
  >();

  for (const row of rows) {
    if (row.stack === undefined) continue;
    const existing = groups.get(row.stack.number);
    const group =
      existing ??
      ({ base: row.stack.base, size: row.stack.size, entries: [] } as {
        base: string;
        size: number;
        entries: Array<{ position: number; number: number; kind: Snapshot["kind"] }>;
      });
    group.entries.push({ position: row.stack.position, number: row.number, kind: row.kind });
    groups.set(row.stack.number, group);
  }

  return [...groups.entries()]
    .map(([number, group]) => {
      const sorted = group.entries
        .toSorted((left, right) => left.position - right.position)
        .map((entry) => entry.number);
      const positions = new Set(group.entries.map((entry) => entry.position));
      const complete =
        sorted.length === group.size &&
        positions.size === group.size &&
        [...Array(group.size).keys()].every((index) => positions.has(index + 1));
      return {
        number,
        base: group.base,
        prs: sorted,
        open: group.entries
          .toSorted((left, right) => left.position - right.position)
          .filter((entry) => entry.kind === "open")
          .map((entry) => entry.number),
        complete,
      } satisfies StackSummary;
    })
    .toSorted((left, right) => left.number - right.number);
};

export const chainOf = (rows: ReadonlyArray<RowFacts>): ReadonlyArray<ReadonlyArray<number>> => {
  const withBranches = rows.filter(
    (row): row is RowFacts & { base: string; head: string } =>
      row.base !== undefined && row.head !== undefined,
  );
  const heads = new Set(withBranches.map((row) => row.head));
  const byBase = new Map<string, Array<(typeof withBranches)[number]>>();
  for (const row of withBranches) {
    const list = byBase.get(row.base) ?? [];
    list.push(row);
    byBase.set(row.base, list);
  }

  const chains: Array<ReadonlyArray<number>> = [];
  const visited = new Set<number>();
  const starts = withBranches.filter((row) => !heads.has(row.base));

  for (const start of starts) {
    const chain: Array<number> = [];
    let current = start;
    while (!visited.has(current.number)) {
      visited.add(current.number);
      chain.push(current.number);
      const children = byBase.get(current.head) ?? [];
      const next = children.find((candidate) => !visited.has(candidate.number));
      if (next === undefined) break;
      current = next;
    }
    if (chain.length >= 2) chains.push(chain);
  }

  return chains.toSorted(
    (left, right) => (left[0] ?? Number.MAX_SAFE_INTEGER) - (right[0] ?? Number.MAX_SAFE_INTEGER),
  );
};

export const topologyOf = (rows: ReadonlyArray<RowFacts>): Topology => {
  const stacks = summarizeStacks(rows);
  if (stacks.length > 0) return { kind: "native", stacks };
  const chains = chainOf(rows);
  if (chains.length > 0) return { kind: "chain", chains };
  return { kind: "list" };
};
