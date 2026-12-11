import { join } from "node:path";
import type { Plugin } from "@opencode/plugin/effect";
import type { PromptInput } from "@opencode/schema/prompt-input";
import { AbsolutePath } from "@opencode/schema/schema";
import { Context, Effect, Layer } from "effect";
import { Process } from "#tools/process";
import { memoIn } from "#tools/scoped";
import type {
  AnsweredValue,
  AssertInput,
  DemoteInput,
  RecallInput,
  RejectedValue,
  RelateInput,
  SupersedeInput,
} from "./contract";
import {
  CORTEX_CAP,
  fencedHeadline,
  type Index,
  latestOf,
  newestFirst,
  promptSignals,
  scoreClaim,
  WORKER_CAP,
} from "./cortex";
import { evidence } from "./evidence";
import { type Brain as HeldBrain, type LedgerError, ledger, live } from "./ledger";
import type { Claim } from "./neuron";
import { recall } from "./recall";
import { type BrainSnapshot, snapshot } from "./snapshot";
import { standing } from "./standing";

export interface BrainInterface {
  readonly recall: (input: RecallInput) => Effect.Effect<AnsweredValue, LedgerError>;
  readonly assert: (input: AssertInput) => Effect.Effect<AnsweredValue, LedgerError, Process>;
  readonly relate: (input: RelateInput) => Effect.Effect<AnsweredValue, LedgerError>;
  readonly supersede: (input: SupersedeInput) => Effect.Effect<AnsweredValue, LedgerError>;
  readonly demote: (input: DemoteInput) => Effect.Effect<AnsweredValue, LedgerError>;
  readonly status: () => Effect.Effect<AnsweredValue, LedgerError, Process>;
  readonly snapshot: (directory: string) => Effect.Effect<BrainSnapshot, LedgerError, Process>;
  readonly held: (project: AbsolutePath) => Effect.Effect<HeldBrain, LedgerError>;
  readonly indexFor: (
    project: AbsolutePath,
    prompt: PromptInput.Prompt,
    workerOnly: boolean,
  ) => Effect.Effect<Index | undefined, LedgerError>;
  readonly seenKey: (sessionID: string) => Effect.Effect<string | undefined>;
  readonly rememberSeen: (sessionID: string, key: string) => Effect.Effect<void>;
}

export class Brain extends Context.Service<Brain, BrainInterface>()("spectre/Brain") {}

const DEFAULT_BUDGET = 400;
const MAX_SEEN = 256;

const NO_WHY =
  "an edge with no reason is not a relation, and the reason is the only part a reader gets once the session that wrote it is gone. Nothing was written.";

const PLACEHOLDER =
  "a claim is one sentence that states a fact. A one-word placeholder, or a body that copies the claim, records nothing. Nothing was written.";

const rejected = (action: RejectedValue["action"], problems: string): RejectedValue => ({
  status: "rejected",
  action,
  problems,
});

const normalized = (value: string): string => value.trim().toLowerCase().replace(/\s+/g, " ");

const layerFor = (ctx: Plugin.Context) =>
  Layer.effect(
    Brain,
    Effect.gen(function* () {
      const home = () => AbsolutePath.make(ctx.location.project.directory);
      const seen = new Map<string, string>();
      const ledgers = new Map<string, ReturnType<typeof ledger>>();
      const forProject = (project: AbsolutePath) =>
        memoIn(ledgers, String(project), () => ledger(project));

      const claimRow = (claim: Claim) => ({
        id: claim.id,
        kind: claim.kind,
        claim: claim.claim,
        subject: claim.subject,
        at: claim.at,
        path: claim.path,
      });

      const recallMethod = Effect.fn("spectre.brain.recall")(function* (input: RecallInput) {
        const held: HeldBrain = yield* forProject(home()).read();
        const answer = yield* recall({
          claims: held.claims,
          edges: live(held.edges),
          query: [input.query, ...(input.subject ?? [])].join(" "),
          budget: input.budget ?? DEFAULT_BUDGET,
        });

        return {
          status: "recalled" as const,
          claims: answer.claims.map(claimRow),
          edges: answer.edges.map((edge) => ({
            kind: edge.kind,
            from: edge.from,
            ...(edge.to === null ? {} : { to: edge.to }),
            why: edge.why,
            at: edge.at,
            ...(edge.until === null ? {} : { until: edge.until }),
          })),
          sources: answer.sources,
          problems: [...held.problems, ...answer.problems],
          clipped: answer.clipped,
        } satisfies AnsweredValue;
      });

      const assertMethod = Effect.fn("spectre.brain.assert")(function* (input: AssertInput) {
        const headline = normalized(input.claim);
        const body = input.body === undefined ? undefined : normalized(input.body);
        if (headline.split(" ").length < 3 || body === headline)
          return rejected("assert", PLACEHOLDER);

        const seenEvidence = yield* evidence(home(), input.subject);
        if (seenEvidence.missing.length > 0)
          return rejected(
            "assert",
            `${seenEvidence.missing.join(", ")}: not a path in ${home()}. A claim about a file that is not there describes nothing. Nothing was written.`,
          );

        const claim = yield* forProject(home()).mint({
          kind: input.kind,
          claim: input.claim,
          subject: input.subject,
          body: input.body,
        });

        return {
          status: "asserted" as const,
          ...claimRow(claim),
          evidence: seenEvidence.rows,
          ...(seenEvidence.problems.length > 0
            ? { problems: seenEvidence.problems.join("\n") }
            : {}),
        } satisfies AnsweredValue;
      });

      const relateMethod = Effect.fn("spectre.brain.relate")(function* (input: RelateInput) {
        const why = input.why.trim();
        if (why.length === 0) return rejected("relate", NO_WHY);

        const wrote = yield* forProject(home()).append({
          kind: input.kind,
          from: input.from,
          to: input.to,
          why,
          at: new Date().toISOString(),
          until: null,
        });

        return {
          status: "related" as const,
          kind: input.kind,
          from: input.from,
          to: input.to,
          why,
          wrote,
        } satisfies AnsweredValue;
      });

      const supersedeMethod = Effect.fn("spectre.brain.supersede")(function* (
        input: SupersedeInput,
      ) {
        const why = input.why.trim();
        if (why.length === 0) return rejected("supersede", NO_WHY);

        const wrote = yield* forProject(home()).append({
          kind: "supersedes",
          from: input.from,
          to: input.to,
          why,
          at: new Date().toISOString(),
          until: null,
        });

        return {
          status: "superseded" as const,
          from: input.from,
          to: input.to,
          why,
          wrote,
        } satisfies AnsweredValue;
      });

      const demoteMethod = Effect.fn("spectre.brain.demote")(function* (input: DemoteInput) {
        const why = input.why.trim();
        if (why.length === 0) return rejected("demote", NO_WHY);

        const wrote = yield* forProject(home()).append({
          kind: "demoted",
          from: input.id,
          to: null,
          why,
          at: new Date().toISOString(),
          until: input.until ?? null,
        });

        return {
          status: "demoted" as const,
          id: input.id,
          why,
          ...(input.until === undefined ? {} : { until: input.until }),
          wrote,
        } satisfies AnsweredValue;
      });

      const statusMethod = Effect.fn("spectre.brain.status")(function* () {
        const snap = yield* snapshot(home());
        return {
          status: "status" as const,
          totals: snap.totals,
          cortex: {
            shown: snap.cortex.shownCount,
            total: snap.cortex.activeCount,
            usedTokens: snap.cortex.usedTokens,
            cap: snap.cortex.budget,
          },
          anomalies: snap.anomalies,
          latentBridges: snap.latentBridges,
        } satisfies AnsweredValue;
      });

      const indexForMethod = Effect.fn("spectre.brain.inject.index")(function* (
        project: AbsolutePath,
        prompt: PromptInput.Prompt,
        workerOnly: boolean,
      ) {
        const held = yield* forProject(project).read();
        const latest = yield* latestOf(AbsolutePath.make(join(project, ".spectre", "brain")));
        if (held.claims.length === 0 && latest < 0) {
          return workerOnly
            ? undefined
            : { key: "cold", claims: [], totalOnDisk: 0, cap: CORTEX_CAP };
        }
        const active = standing(held.claims, held.edges).active;
        const pool = workerOnly
          ? active.filter((claim) => claim.kind === "gotcha" || claim.kind === "constraint")
          : active;
        if (workerOnly && pool.length === 0) return undefined;

        const signals = promptSignals(prompt);
        const ranked = pool.toSorted(
          (a, b) =>
            scoreClaim(b, signals, !workerOnly) - scoreClaim(a, signals, !workerOnly) ||
            newestFirst(a, b),
        );
        const claims = ranked.map(fencedHeadline);
        const cap = workerOnly ? WORKER_CAP : CORTEX_CAP;
        return {
          key: `${workerOnly ? "w" : "r"}:${latest}:${held.claims.length}:${Bun.hash(claims.join("\n"))}`,
          claims,
          totalOnDisk: held.claims.length,
          cap,
        };
      });

      return {
        recall: recallMethod,
        assert: assertMethod,
        relate: relateMethod,
        supersede: supersedeMethod,
        demote: demoteMethod,
        status: statusMethod,
        snapshot: (directory) => snapshot(directory),
        held: (project) => forProject(project).read(),
        indexFor: indexForMethod,
        seenKey: (sessionID: string) => Effect.succeed(seen.get(sessionID)),
        rememberSeen: (sessionID: string, key: string) =>
          Effect.sync(() => {
            if (!seen.has(sessionID) && seen.size >= MAX_SEEN) {
              const oldest = seen.keys().next().value;
              if (oldest !== undefined) seen.delete(oldest);
            }
            seen.set(sessionID, key);
          }),
      };
    }),
  );

export const appLayer = (ctx: Plugin.Context) => Layer.mergeAll(layerFor(ctx), Process.layer);
