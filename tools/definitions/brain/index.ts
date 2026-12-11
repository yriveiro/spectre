import { type Plugin, Tool } from "@opencode/plugin/effect";
import { AbsolutePath } from "@opencode/schema/schema";
import { Effect, Schema } from "effect";
import { assertPermission } from "#tools/guard";
import { evidence } from "./evidence";
import { type Edge, ledger, live } from "./ledger";
import type { Claim } from "./neuron";
import { recall } from "./recall";
import { snapshot } from "./snapshot";

export { attach } from "./inject";
export {
  type BrainAnomaly,
  type BrainSnapshot,
  type LatentBridge,
  type NeuronNode,
  type SubjectStatus,
  snapshot,
} from "./snapshot";

const CLAIMS = ["feature", "gotcha", "decision", "constraint", "lesson"] as const;
const EDGES = ["relates", "supersedes", "contradicts", "derived-from", "demoted"] as const;

const ClaimKind = Schema.Literals([...CLAIMS]);
const EdgeKind = Schema.Literals([...EDGES]);

export const Recall = Schema.Struct({
  action: Schema.optional(Schema.Literals(["recall"])).annotate({
    description: "Ask the brain a question. The default when `action` is omitted.",
  }),
  query: Schema.String.annotate({
    description:
      "The question, in the words the answer would use. A path is a good query: a claim whose `subject` lists that file matches it.",
  }),
  subject: Schema.optional(Schema.Array(Schema.String)).annotate({
    description:
      "Paths to search around as well as the query. Naming the files turns a vague question into a claim's own `subject`.",
  }),
  budget: Schema.optional(Schema.Number).annotate({
    description:
      "Token budget for the whole answer. The default is ample for a turn; a smaller one returns fewer claims and says it clipped.",
  }),
});

export const Assert = Schema.Struct({
  action: Schema.Literals(["assert"]).annotate({
    description:
      "Record a fact the repository does not contain, after a diff lands or something bit you.",
  }),
  kind: ClaimKind.annotate({
    description:
      "`feature` for one coherent area, `gotcha` for what bit you, `decision` for why something is the way it is, `constraint` for what may not change, `lesson` for what you learned.",
  }),
  subject: Schema.Array(Schema.String).annotate({
    description:
      "Project-relative paths the claim is about. Every one must exist: a claim about a file that is not there is refused.",
  }),
  claim: Schema.String.annotate({
    description:
      "One sentence. Headline only — the body is never carried in context, and this is the whole of what `recall` returns.",
  }),
  body: Schema.optional(Schema.String).annotate({
    description:
      "Optional Markdown detail written below frontmatter in the neuron file (`Read` fetches it, and `recall` never carries it). Omit when the one-sentence `claim` needs no sub-points.",
  }),
});

export const Relate = Schema.Struct({
  action: Schema.Literals(["relate"]).annotate({
    description: "Say two claims are joined, contradict each other, or one came out of the other.",
  }),
  from: Schema.String.annotate({
    description: "Id of the first claim, as a previous call returned it.",
  }),
  to: Schema.String.annotate({ description: "Id of the second claim." }),
  kind: Schema.Literals(["relates", "contradicts", "derived-from"]).annotate({
    description:
      "`relates` is one feature across two surfaces. `contradicts` is a claim the other one falsifies. `derived-from` is a claim distilled out of the other.",
  }),
  why: Schema.String.annotate({
    description: "The reason they are joined. An empty one is refused.",
  }),
});

export const Supersede = Schema.Struct({
  action: Schema.Literals(["supersede"]).annotate({
    description: "Record that one claim replaced another. An edge, never an edit.",
  }),
  from: Schema.String.annotate({ description: "Id of the claim that is now wrong." }),
  to: Schema.String.annotate({ description: "Id of the claim that replaced it." }),
  why: Schema.String.annotate({
    description: "Why the old one stopped being true. An empty one is refused.",
  }),
});

export const Demote = Schema.Struct({
  action: Schema.Literals(["demote"]).annotate({
    description: "Stop trusting a claim for now. A demotion, never a deletion.",
  }),
  id: Schema.String.annotate({ description: "Id of the claim to demote." }),
  why: Schema.String.annotate({
    description: "What made it untrustworthy. An empty one is refused.",
  }),
  until: Schema.optional(Schema.String).annotate({
    description: "When to start trusting it again, as a date. Omit it to demote with no end.",
  }),
});

export const Status = Schema.Struct({
  action: Schema.Literals(["status"]).annotate({
    description: "Return brain health totals, cortex window usage, anomalies, and latent bridges.",
  }),
});

export const Action = Schema.Union([Assert, Relate, Supersede, Demote, Status, Recall]);

const ClaimRow = Schema.Struct({
  id: Schema.String,
  kind: ClaimKind,
  claim: Schema.String,
  subject: Schema.Array(Schema.String),
  at: Schema.String,
  path: Schema.String.annotate({
    description: "Where the note is. One Read away — `recall` never carries a body.",
  }),
});

const EdgeRow = Schema.Struct({
  kind: EdgeKind,
  from: Schema.String,
  to: Schema.optional(Schema.String),
  why: Schema.String,
  at: Schema.String,
  until: Schema.optional(Schema.String).annotate({
    description: "Present on a demotion that ends. Until then it is out of every answer.",
  }),
});

export const Recalled = Schema.Struct({
  status: Schema.Literals(["recalled"]).annotate({
    description: "What the brain knows about the question. Empty on a brain nobody has seeded.",
  }),
  claims: Schema.Array(ClaimRow),
  edges: Schema.Array(EdgeRow),
  sources: Schema.Array(Schema.String),
  problems: Schema.Array(Schema.String),
  clipped: Schema.Boolean,
});

export const Asserted = Schema.Struct({
  status: Schema.Literals(["asserted"]).annotate({
    description:
      "The claim is on disk and cannot be rewritten. Read the evidence before trusting the grouping.",
  }),
  id: Schema.String,
  kind: ClaimKind,
  claim: Schema.String,
  subject: Schema.Array(Schema.String),
  at: Schema.String,
  path: Schema.String,
  evidence: Schema.Array(Schema.Json).annotate({
    description:
      "What git says about `subject`: per path, how many commits touched it, when it was last touched, and how many paths it co-changes with. Derived, never written by the model.",
  }),
  problems: Schema.optional(Schema.String),
});

export const Related = Schema.Struct({
  status: Schema.Literals(["related"]),
  kind: Schema.Literals(["relates", "contradicts", "derived-from"]),
  from: Schema.String,
  to: Schema.String,
  why: Schema.String,
  wrote: Schema.Boolean.annotate({
    description:
      "`false` means this exact edge was already there, so the ledger did not change and `git diff` is empty.",
  }),
});

export const Superseded = Schema.Struct({
  status: Schema.Literals(["superseded"]),
  from: Schema.String,
  to: Schema.String,
  why: Schema.String,
  wrote: Schema.Boolean,
});

export const Demoted = Schema.Struct({
  status: Schema.Literals(["demoted"]),
  id: Schema.String,
  why: Schema.String,
  until: Schema.optional(Schema.String),
  wrote: Schema.Boolean,
});

export const BrainStatus = Schema.Struct({
  status: Schema.Literals(["status"]),
  totals: Schema.Struct({
    total: Schema.Number,
    active: Schema.Number,
    superseded: Schema.Number,
    demoted: Schema.Number,
    edges: Schema.Number,
    isolatedActive: Schema.Number,
    subjects: Schema.Number,
    missingSubjects: Schema.Number,
  }),
  cortex: Schema.Struct({
    shown: Schema.Number,
    total: Schema.Number,
    usedTokens: Schema.Number,
    cap: Schema.Number,
  }),
  anomalies: Schema.Array(
    Schema.Struct({
      kind: Schema.Literals([
        "missing-subject",
        "supersedes-fork",
        "contradiction",
        "supersedes-cycle",
        "ledger-problem",
      ]),
      severity: Schema.Literals(["high", "medium"]),
      summary: Schema.String,
      neuronIds: Schema.Array(Schema.String),
    }),
  ),
  latentBridges: Schema.Array(
    Schema.Struct({
      from: Schema.String,
      to: Schema.String,
      shared: Schema.Array(Schema.String),
    }),
  ),
});

export const Rejected = Schema.Struct({
  status: Schema.Literals(["rejected"]).annotate({
    description: "Nothing was written. `problems` says which rule.",
  }),
  action: Schema.Literals(["recall", "assert", "relate", "supersede", "demote", "status"]),
  problems: Schema.String,
});

export const Answered = Schema.Union([
  Recalled,
  Asserted,
  Related,
  Superseded,
  Demoted,
  BrainStatus,
  Rejected,
]);

const DEFAULT_BUDGET = 400;

const project = (ctx: Plugin.Context): AbsolutePath =>
  AbsolutePath.make(ctx.location.project.directory);

const rejected = (
  action: (typeof Rejected.Type)["action"],
  problems: string,
): typeof Rejected.Type => ({
  status: "rejected",
  action,
  problems,
});

const NO_WHY =
  "an edge with no reason is not a relation, and the reason is the only part a reader gets once the session that wrote it is gone. Nothing was written.";

const PLACEHOLDER =
  "a claim is one sentence that states a fact. A one-word placeholder, or a body that copies the claim, records nothing. Nothing was written.";

const normalized = (value: string): string => value.trim().toLowerCase().replace(/\s+/g, " ");

const claimRow = (claim: Claim): typeof ClaimRow.Type => ({
  id: claim.id,
  kind: claim.kind,
  claim: claim.claim,
  subject: claim.subject,
  at: claim.at,
  path: claim.path,
});

const edgeRow = (edge: Edge): typeof EdgeRow.Type => ({
  kind: edge.kind,
  from: edge.from,
  ...(edge.to === null ? {} : { to: edge.to }),
  why: edge.why,
  at: edge.at,
  ...(edge.until === null ? {} : { until: edge.until }),
});

const runAssert = (ctx: Plugin.Context) =>
  Effect.fn("spectre.brain.assert")(function* (input: typeof Assert.Type) {
    const directory = ctx.location.project.directory;
    const headline = normalized(input.claim);
    const body = input.body === undefined ? undefined : normalized(input.body);
    if (headline.split(" ").length < 3 || body === headline) return rejected("assert", PLACEHOLDER);

    const seen = yield* evidence(directory, input.subject);
    if (seen.missing.length > 0)
      return rejected(
        "assert",
        `${seen.missing.join(", ")}: not a path in ${directory}. A claim about a file that is not there describes nothing. Nothing was written.`,
      );

    const claim = yield* ledger(project(ctx)).mint({
      kind: input.kind,
      claim: input.claim,
      subject: input.subject,
      body: input.body,
    });

    return {
      status: "asserted" as const,
      ...claimRow(claim),
      evidence: seen.rows,
      ...(seen.problems.length > 0 ? { problems: seen.problems.join("\n") } : {}),
    };
  });

const runRelate = (ctx: Plugin.Context) =>
  Effect.fn("spectre.brain.relate")(function* (input: typeof Relate.Type) {
    const why = input.why.trim();
    if (why.length === 0) return rejected("relate", NO_WHY);

    const wrote = yield* ledger(project(ctx)).append({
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
    };
  });

const runSupersede = (ctx: Plugin.Context) =>
  Effect.fn("spectre.brain.supersede")(function* (input: typeof Supersede.Type) {
    const why = input.why.trim();
    if (why.length === 0) return rejected("supersede", NO_WHY);

    const wrote = yield* ledger(project(ctx)).append({
      kind: "supersedes",
      from: input.from,
      to: input.to,
      why,
      at: new Date().toISOString(),
      until: null,
    });

    return { status: "superseded" as const, from: input.from, to: input.to, why, wrote };
  });

const runDemote = (ctx: Plugin.Context) =>
  Effect.fn("spectre.brain.demote")(function* (input: typeof Demote.Type) {
    const why = input.why.trim();
    if (why.length === 0) return rejected("demote", NO_WHY);

    const wrote = yield* ledger(project(ctx)).append({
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
    };
  });

const runRecall = (ctx: Plugin.Context) =>
  Effect.fn("spectre.brain.recall")(function* (input: typeof Recall.Type) {
    const held = yield* ledger(project(ctx)).read();
    const answer = yield* recall({
      claims: held.claims,
      edges: live(held.edges),
      query: [input.query, ...(input.subject ?? [])].join(" "),
      budget: input.budget ?? DEFAULT_BUDGET,
    });

    return {
      status: "recalled" as const,
      claims: answer.claims.map(claimRow),
      edges: answer.edges.map(edgeRow),
      sources: answer.sources,
      problems: [...held.problems, ...answer.problems],
      clipped: answer.clipped,
    };
  });

const runStatus = (ctx: Plugin.Context) =>
  Effect.fn("spectre.brain.status")(function* () {
    const snap = yield* snapshot(ctx.location.project.directory);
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
    };
  });

const dispatch = (ctx: Plugin.Context, input: typeof Action.Type) => {
  if (input.action === "assert") return runAssert(ctx)(input);
  if (input.action === "relate") return runRelate(ctx)(input);
  if (input.action === "supersede") return runSupersede(ctx)(input);
  if (input.action === "demote") return runDemote(ctx)(input);
  if (input.action === "status") return runStatus(ctx)();
  return runRecall(ctx)(input);
};

export const DESCRIPTION = `Query and record persistent project memory for architecture decisions, gotchas, lessons, constraints, and features.
Stores immutable markdown notes under .spectre/brain/neurons and typed edges in synapses.ndjson. Use action=recall to search headlines and paths, action=status to inspect brain totals and anomalies, action=assert to record a verified claim with git co-change evidence, action=relate to link or contradict claims, action=supersede to replace outdated notes, and action=demote to mute untrusted claims. The write actions require a \`mnemonic\` session, and a session recalls and spawns it.`;

export const brain = (ctx: Plugin.Context): Tool.Info<typeof Action, typeof Answered> => ({
  name: "brain",
  description: DESCRIPTION,
  input: Action,
  output: Answered,
  options: { namespace: "spectre", codemode: true, permission: "read" },
  execute: (input, context) =>
    Effect.gen(function* () {
      const write =
        input.action === "assert" ||
        input.action === "relate" ||
        input.action === "supersede" ||
        input.action === "demote";
      if (write) yield* assertPermission(ctx, context, "brain", [".spectre/brain/synapses.ndjson"]);
      const output = yield* dispatch(ctx, input);
      return { output };
    }).pipe(
      // A note the ledger could not read, or a write the filesystem refused. A
      // refusal about the request itself — a missing subject path, an edge with no
      // `why` — is a `rejected` answer and never reaches this channel.
      Effect.mapError((error) => new Tool.Error({ message: error.message, error })),
    ),
});
