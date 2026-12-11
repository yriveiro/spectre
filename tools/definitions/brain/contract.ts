import { Schema } from "effect";

const CLAIMS = ["feature", "gotcha", "decision", "constraint", "lesson"] as const;
const EDGES = ["relates", "supersedes", "contradicts", "derived-from", "demoted"] as const;

const ClaimKind = Schema.Literals([...CLAIMS]);
const EdgeKind = Schema.Literals([...EDGES]);

export const Recall = Schema.Struct({
  action: Schema.optionalKey(Schema.Literals(["recall"])).annotate({
    description: "Ask the brain a question. The default when `action` is omitted.",
  }),
  query: Schema.String.annotate({
    description:
      "The question, in the words the answer would use. A path is a good query: a claim whose `subject` lists that file matches it.",
  }),
  subject: Schema.optionalKey(Schema.Array(Schema.String)).annotate({
    description:
      "Paths to search around as well as the query. Naming the files turns a vague question into a claim's own `subject`.",
  }),
  budget: Schema.optionalKey(Schema.Number).annotate({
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
  body: Schema.optionalKey(Schema.String).annotate({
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
  until: Schema.optionalKey(Schema.String).annotate({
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
  to: Schema.optionalKey(Schema.String),
  why: Schema.String,
  at: Schema.String,
  until: Schema.optionalKey(Schema.String).annotate({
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
  problems: Schema.optionalKey(Schema.String),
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
  until: Schema.optionalKey(Schema.String),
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

export type AnsweredValue = typeof Answered.Type;
export type RejectedValue = typeof Rejected.Type;
export type RecallInput = typeof Recall.Type;
export type AssertInput = typeof Assert.Type;
export type RelateInput = typeof Relate.Type;
export type SupersedeInput = typeof Supersede.Type;
export type DemoteInput = typeof Demote.Type;
