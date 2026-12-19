import { Schema } from "effect";
import { MAP_USAGE, REVIEW_USAGE } from "./contract";
import { TRUNCATE_BYTES, truncateUtf8 } from "./run";

export const VIEW_VERBS = [
  "pr-context",
  "merge-scout",
  "plan-lanes",
  "report",
  "mermaid",
  "communities",
  "zoom",
  "owners",
  "tree",
] as const;

export type ViewVerb = (typeof VIEW_VERBS)[number];

export const REVIEW_VERBS: ReadonlyArray<ViewVerb> = ["pr-context", "merge-scout", "plan-lanes"];
export const MAP_VERBS: ReadonlyArray<ViewVerb> = [
  "report",
  "mermaid",
  "communities",
  "zoom",
  "owners",
  "tree",
];

export interface ViewInput {
  readonly action?: "review" | "map";
  readonly verb?: string;
  readonly base?: string;
  readonly refs?: ReadonlyArray<string>;
  readonly lanes?: number;
  readonly task?: string;
  readonly symbol?: string;
  readonly depth?: number;
  readonly paths?: ReadonlyArray<string>;
  readonly range?: string;
  readonly partition?: number;
}

export type ViewPlan =
  | {
      readonly ok: true;
      readonly action: "review" | "map";
      readonly verb: string;
      readonly flags: ReadonlyArray<string>;
    }
  | {
      readonly ok: false;
      readonly action: "review" | "map";
      readonly verb?: ViewVerb;
      readonly message: string;
    };

const FIELDS = [
  "base",
  "refs",
  "lanes",
  "task",
  "symbol",
  "depth",
  "paths",
  "range",
  "partition",
] as const;

type Field = (typeof FIELDS)[number];

const KNOWN_KEYS = new Set<string>(["action", "verb", ...FIELDS]);

const ALLOWED: Readonly<Record<ViewVerb, ReadonlyArray<Field>>> = {
  "pr-context": ["base"],
  "merge-scout": ["refs"],
  "plan-lanes": ["lanes", "task"],
  report: [],
  mermaid: [],
  communities: [],
  zoom: ["depth"],
  owners: ["symbol"],
  tree: [],
};

export const isViewVerb = (value: string): value is ViewVerb =>
  VIEW_VERBS.some((candidate) => candidate === value);

const validRef = (value: string): boolean =>
  value.trim() !== "" &&
  !/\s/.test(value) &&
  !value.includes(",") &&
  !value.includes("..") &&
  !value.startsWith("-");

export const viewPlanOf = (input: ViewInput): ViewPlan => {
  const action: "review" | "map" = input.action === "map" ? "map" : "review";
  const family = action === "review" ? REVIEW_VERBS : MAP_VERBS;
  const usage = action === "review" ? REVIEW_USAGE : MAP_USAGE;
  const verbValue = input.verb;
  if (verbValue === undefined || !isViewVerb(verbValue) || !family.includes(verbValue)) {
    return { ok: false, action, message: usage };
  }
  const verb = verbValue;
  const refuse = (detail: string): ViewPlan => ({
    ok: false,
    action,
    verb,
    message: `${detail} ${usage}`,
  });
  const ok = (flags: ReadonlyArray<string>): ViewPlan => ({ ok: true, action, verb, flags });

  const unknown = Object.keys(input).find((key) => !KNOWN_KEYS.has(key));
  if (unknown !== undefined) return refuse(`Field "${unknown}" is not accepted.`);
  const allowed = ALLOWED[verb];
  const stray = FIELDS.find((field) => input[field] !== undefined && !allowed.includes(field));
  if (stray !== undefined) return refuse(`Field "${stray}" does not belong to --${verb}.`);

  switch (verb) {
    case "pr-context": {
      if (input.base === undefined) return ok(["--pr-context"]);
      if (!validRef(input.base))
        return refuse(
          "base must be a non-blank ref without whitespace, a comma, .. or a leading -.",
        );
      return ok([`--pr-context=${input.base}`]);
    }
    case "merge-scout": {
      const refs = input.refs;
      if (!Array.isArray(refs) || refs.length === 0)
        return refuse("refs must hold at least one non-blank ref.");
      if (!refs.every((ref) => typeof ref === "string" && validRef(ref)))
        return refuse(
          "every ref must be a non-blank ref without whitespace, a comma, .. or a leading -.",
        );
      return ok([`--merge-scout=${refs.join(",")}`]);
    }
    case "plan-lanes": {
      const lanes = input.lanes;
      if (lanes === undefined || !Number.isInteger(lanes) || lanes < 2 || lanes > 16)
        return refuse("lanes must be an integer from 2 to 16.");
      const task = input.task?.trim();
      if (task === undefined || task === "") return refuse("task must be non-blank.");
      return ok([`--plan-lanes=${lanes}`, `--task=${task}`]);
    }
    case "report":
      return ok(["--report"]);
    case "mermaid":
      return ok(["--mermaid"]);
    case "communities":
      return ok(["--communities"]);
    case "zoom": {
      if (input.depth === undefined) return ok(["--zoom"]);
      if (!Number.isInteger(input.depth) || input.depth < 1)
        return refuse("depth must be an integer of at least 1.");
      return ok([`--zoom=${input.depth}`]);
    }
    case "owners": {
      if (input.symbol === undefined) return ok(["--owners"]);
      if (input.symbol.includes("\n") || input.symbol.includes("\r"))
        return refuse("symbol must not contain a newline.");
      const symbol = input.symbol.trim();
      if (symbol === "") return refuse("symbol must be non-blank.");
      return ok([`--owners=${symbol}`]);
    }
    case "tree":
      return ok(["--tree"]);
  }
};

export const capUtf8 = (text: string, limit: number = TRUNCATE_BYTES) => truncateUtf8(text, limit);

const ViewFields = {
  verb: Schema.optionalKey(Schema.Literals(VIEW_VERBS)),
  status: Schema.Literals(["ok", "partial", "absent", "refused"]),
  bytes: Schema.Number,
  truncated: Schema.optionalKey(Schema.Boolean),
  answer: Schema.String,
  commands: Schema.Array(Schema.String),
  summary: Schema.String,
};

export const ReviewResult = Schema.Struct({
  action: Schema.Literals(["review"]),
  ...ViewFields,
});

export const MapResult = Schema.Struct({
  action: Schema.Literals(["map"]),
  ...ViewFields,
});

export type ReviewOutput = typeof ReviewResult.Type;
export type MapOutput = typeof MapResult.Type;

export interface ViewSpawnOutcome {
  readonly ok: boolean;
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
}

export interface ViewOutcomeParams {
  readonly action: "review" | "map";
  readonly verb: ViewVerb;
  readonly outcome: ViewSpawnOutcome;
  readonly command: string;
  readonly limit?: number;
  readonly absent?: string;
}

const resultOf = (
  action: "review" | "map",
  fields: {
    readonly verb: ViewVerb;
    readonly status: "ok" | "partial" | "absent" | "refused";
    readonly bytes: number;
    readonly truncated: boolean;
    readonly answer: string;
    readonly commands: Array<string>;
    readonly summary: string;
  },
): ReviewOutput | MapOutput => {
  const base = {
    verb: fields.verb,
    status: fields.status,
    bytes: fields.bytes,
    ...(fields.truncated ? { truncated: true } : {}),
    answer: fields.answer,
    commands: fields.commands,
    summary: fields.summary,
  };
  return action === "review" ? { action: "review", ...base } : { action: "map", ...base };
};

export const viewOutcomeOf = (params: ViewOutcomeParams): ReviewOutput | MapOutput => {
  const { action, verb, outcome, command } = params;
  const label = `ripwire ${action} ${verb}`;
  if (params.absent !== undefined) {
    return resultOf(action, {
      verb,
      status: "absent",
      bytes: 0,
      truncated: false,
      answer: "",
      commands: [],
      summary: params.absent,
    });
  }
  const commands = command === "" ? [] : [command];
  if (!outcome.ok) {
    if (outcome.timedOut) {
      const detail = `${label} did not answer within 20000ms.`;
      return resultOf(action, {
        verb,
        status: "partial",
        bytes: 0,
        truncated: false,
        answer: "",
        commands,
        summary: `${label} (partial): bytes=0 ${detail}`,
      });
    }
    const detail =
      outcome.stderr.trim() === "" ? `${label} could not be started.` : outcome.stderr.trim();
    return resultOf(action, {
      verb,
      status: "refused",
      bytes: 0,
      truncated: false,
      answer: "",
      commands,
      summary: `${label} (refused): bytes=0 ${detail}`,
    });
  }
  if (outcome.code !== 0) {
    const detail =
      outcome.stderr.trim() === "" ? `${label} exited ${outcome.code}.` : outcome.stderr.trim();
    return resultOf(action, {
      verb,
      status: "refused",
      bytes: 0,
      truncated: false,
      answer: "",
      commands,
      summary: `${label} (refused): bytes=0 ${detail}`,
    });
  }
  if (outcome.stdout.trim() === "") {
    return resultOf(action, {
      verb,
      status: "partial",
      bytes: 0,
      truncated: false,
      answer: "",
      commands,
      summary: `${label} (partial): bytes=0 returned no answer`,
    });
  }
  const capped = capUtf8(outcome.stdout, params.limit);
  if (capped.truncated) {
    return resultOf(action, {
      verb,
      status: "partial",
      bytes: capped.bytes,
      truncated: true,
      answer: capped.answer,
      commands,
      summary: `${label} (partial): bytes=${capped.bytes} truncated from ${capped.totalBytes}`,
    });
  }
  return resultOf(action, {
    verb,
    status: "ok",
    bytes: capped.bytes,
    truncated: false,
    answer: capped.answer,
    commands,
    summary: `${label} (ok): bytes=${capped.bytes}`,
  });
};
