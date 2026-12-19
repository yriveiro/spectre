import type { Tool } from "@opencode/plugin/effect";
import { Effect, Schema } from "effect";
import { type LoadedSkill, load } from "../../../skills/definitions";
import {
  bodyTokensOf,
  extractHeadings,
  matchesSkillFilter,
  previewBody,
  rankSkills,
  siblingReferences,
  suggestIds,
  summaryOf,
} from "./rank";
import { ROUTE_DEFAULT_LIMIT, routeSkills, taxonomyFields } from "./route";

const Tier = Schema.Literals(["push", "hub", "pull"]);
const ListTier = Schema.Literals(["push", "hub", "pull", "all"]);
const PushGroupSchema = Schema.Literals(["leaf", "communication"]);
const PullCategorySchema = Schema.Literals([
  "playbook",
  "stack",
  "visual",
  "design",
  "verification",
  "writing",
]);

const InspectInput = Schema.Struct({
  action: Schema.optionalKey(Schema.Literals(["inspect"])).annotate({
    description:
      "Inspect one skill's full description, headings, opening lines, and reference files before calling skill({ id }).",
  }),
  id: Schema.String.annotate({
    description: "Exact skill id, such as `playbook-bug-fix`, `opencode-platform`, or `pr-canvas`.",
  }),
  previewLines: Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 80 })),
  ).annotate({
    description: "Opening lines of SKILL.md to preview (0..80). Default 24.",
  }),
});

const SearchInput = Schema.Struct({
  action: Schema.optionalKey(Schema.Literals(["search"])).annotate({
    description: "Rank skills against `query`. Default when `query` is provided.",
  }),
  query: Schema.String.annotate({
    description: "Task, stack, artifact, or symptom in plain words.",
  }),
  tier: Schema.optionalKey(Tier).annotate({
    description:
      "Restrict search to `push` (34), `hub` (3), or `pull` (57). Searches all 94 skills when omitted.",
  }),
  group: Schema.optionalKey(PushGroupSchema).annotate({
    description: "Restrict search to one push group (`leaf`, `communication`).",
  }),
  category: Schema.optionalKey(PullCategorySchema).annotate({
    description:
      "Restrict search to one pull category (`playbook`, `stack`, `visual`, `design`, `verification`, `writing`).",
  }),
  limit: Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 25 })),
  ).annotate({
    description: "Maximum ranked matches to return (1..25). Default 5.",
  }),
});

const RouteInput = Schema.Struct({
  action: Schema.optionalKey(Schema.Literals(["route"])).annotate({
    description:
      "Evaluate one task against the skill definitions and return a compact shortlist before loading bodies.",
  }),
  task: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512)).annotate({
    description:
      "Task or request in the reader's words, including the artifact, stack, or workflow it names.",
  }),
  id: Schema.optionalKey(Schema.Never),
  query: Schema.optionalKey(Schema.Never),
  previewLines: Schema.optionalKey(Schema.Never),
  group: Schema.optionalKey(Schema.Never),
  tier: Schema.optionalKey(ListTier).annotate({
    description: "Restrict route to `push`, `hub`, `pull`, or `all` (default).",
  }),
  category: Schema.optionalKey(PullCategorySchema).annotate({
    description:
      "Optional pull category filter (`playbook`, `stack`, `visual`, `design`, `verification`, `writing`).",
  }),
  limit: Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 16 })),
  ).annotate({
    description: "Maximum candidates to return (1..16). Default 6.",
  }),
});

const ListInput = Schema.Struct({
  action: Schema.optionalKey(Schema.Literals(["list"])).annotate({
    description:
      "List compact catalog entries without full descriptions. Default when neither `id` nor `query` is provided.",
  }),
  id: Schema.optionalKey(Schema.Never),
  query: Schema.optionalKey(Schema.Never),
  task: Schema.optionalKey(Schema.Never),
  previewLines: Schema.optionalKey(Schema.Never),
  limit: Schema.optionalKey(Schema.Never),
  tier: Schema.optionalKey(ListTier).annotate({
    description:
      "Which tier to list. Defaults to `pull` (the 31 playbooks and 26 domain/workflow skills not pushed inline).",
  }),
  group: Schema.optionalKey(PushGroupSchema).annotate({
    description: "Optional filter for push skills (`leaf`, `communication`).",
  }),
  category: Schema.optionalKey(PullCategorySchema).annotate({
    description:
      "Optional filter for pull skills (`playbook`, `stack`, `visual`, `design`, `verification`, `writing`).",
  }),
});

export const SkillsInput = Schema.Union([InspectInput, SearchInput, ListInput, RouteInput]);

const MatchedRow = Schema.Struct({
  id: Schema.String,
  tier: Tier,
  group: Schema.optionalKey(PushGroupSchema),
  category: Schema.optionalKey(PullCategorySchema),
  score: Schema.Number,
  summary: Schema.String,
  description: Schema.String,
  bodyTokens: Schema.Int,
});

const ListedRow = Schema.Struct({
  id: Schema.String,
  tier: Tier,
  group: Schema.optionalKey(PushGroupSchema),
  category: Schema.optionalKey(PullCategorySchema),
  summary: Schema.String,
  bodyTokens: Schema.Int,
});

const MatchedOutput = Schema.Struct({
  status: Schema.Literals(["matched"]),
  query: Schema.String,
  total: Schema.Int,
  items: Schema.Array(MatchedRow),
});

const ListedOutput = Schema.Struct({
  status: Schema.Literals(["listed"]),
  tier: ListTier,
  count: Schema.Int,
  items: Schema.Array(ListedRow),
});

const RouteRow = Schema.Struct({
  id: Schema.String,
  tier: Tier,
  group: Schema.optionalKey(PushGroupSchema),
  category: Schema.optionalKey(PullCategorySchema),
  score: Schema.Number,
  summary: Schema.String,
});

const RelatedRow = Schema.Struct({
  id: Schema.String,
  via: Schema.String,
  tier: Tier,
  group: Schema.optionalKey(PushGroupSchema),
  category: Schema.optionalKey(PullCategorySchema),
  summary: Schema.String,
});

const RoutedOutput = Schema.Struct({
  status: Schema.Literals(["routed"]),
  total: Schema.Int,
  items: Schema.Array(RouteRow),
  related: Schema.Array(RelatedRow),
});

const InspectedOutput = Schema.Struct({
  status: Schema.Literals(["inspected"]),
  id: Schema.String,
  tier: Tier,
  group: Schema.optionalKey(PushGroupSchema),
  category: Schema.optionalKey(PullCategorySchema),
  autoinvoke: Schema.Boolean,
  summary: Schema.String,
  description: Schema.String,
  headings: Schema.Array(Schema.String),
  preview: Schema.String,
  references: Schema.Array(Schema.String),
  bodyTokens: Schema.Int,
  loadWith: Schema.String,
});

const NotFoundOutput = Schema.Struct({
  status: Schema.Literals(["not-found"]),
  id: Schema.String,
  suggestions: Schema.Array(Schema.String),
});

export const SkillsOutput = Schema.Union([
  MatchedOutput,
  ListedOutput,
  RoutedOutput,
  InspectedOutput,
  NotFoundOutput,
]);

const inspectSkill = (all: ReadonlyArray<LoadedSkill>, input: typeof InspectInput.Type) =>
  Effect.gen(function* () {
    const found = all.find((skill) => skill.id === input.id);
    if (found === undefined) {
      const missing: typeof NotFoundOutput.Type = {
        status: "not-found",
        id: input.id,
        suggestions: [...suggestIds(all, input.id)],
      };
      return { output: missing, content: JSON.stringify(missing) };
    }
    const references = yield* siblingReferences(found);
    const inspected: typeof InspectedOutput.Type = {
      status: "inspected",
      id: found.id,
      ...taxonomyFields(found),
      autoinvoke: Boolean(found.autoinvoke),
      summary: summaryOf(found),
      description: found.description,
      headings: [...extractHeadings(found.content)],
      preview: previewBody(found.content, input.previewLines ?? 24),
      references: [...references],
      bodyTokens: bodyTokensOf(found),
      loadWith: `skill({ id: ${JSON.stringify(found.id)} })`,
    };
    return { output: inspected, content: JSON.stringify(inspected) };
  });

const searchSkills = (all: ReadonlyArray<LoadedSkill>, input: typeof SearchInput.Type) => {
  const ranked = rankSkills(all, {
    query: input.query,
    tier: input.tier,
    group: input.group,
    category: input.category,
    limit: input.limit ?? 5,
  });
  const output: typeof MatchedOutput.Type = {
    status: "matched",
    query: input.query,
    total: ranked.total,
    items: ranked.hits.map(({ skill, score }) => ({
      id: skill.id,
      ...taxonomyFields(skill),
      score,
      summary: summaryOf(skill),
      description: skill.description,
      bodyTokens: bodyTokensOf(skill),
    })),
  };
  return { output, content: JSON.stringify(output) };
};

const routeSkillsPage = (all: ReadonlyArray<LoadedSkill>, input: typeof RouteInput.Type) => {
  const decision = routeSkills(all, {
    task: input.task,
    tier: input.tier ?? "all",
    category: input.category,
    limit: input.limit ?? ROUTE_DEFAULT_LIMIT,
  });
  const output: typeof RoutedOutput.Type = {
    status: "routed",
    ...decision,
  };
  return { output, content: JSON.stringify(output) };
};

const listSkills = (all: ReadonlyArray<LoadedSkill>, input: typeof ListInput.Type) => {
  const requestedTier = input.tier ?? (input.group !== undefined ? "push" : "pull");
  const items = all
    .filter((skill) =>
      matchesSkillFilter(skill, {
        tier: requestedTier,
        group: input.group,
        category: input.category,
      }),
    )
    .toSorted((left, right) => left.id.localeCompare(right.id))
    .map((skill) => ({
      id: skill.id,
      ...taxonomyFields(skill),
      summary: summaryOf(skill),
      bodyTokens: bodyTokensOf(skill),
    }));

  const output: typeof ListedOutput.Type = {
    status: "listed",
    tier: requestedTier,
    count: items.length,
    items,
  };
  return { output, content: JSON.stringify(output) };
};

type Result = Tool.Result<typeof SkillsOutput>;

export const executeSkills = Effect.fn("spectre.skills.execute")(function* (
  input: typeof SkillsInput.Type,
) {
  const all = yield* load();
  if ("id" in input && input.id !== undefined) return yield* inspectSkill(all, input);
  if ("query" in input && input.query !== undefined) return searchSkills(all, input);
  if ("task" in input && input.task !== undefined) return routeSkillsPage(all, input);
  return listSkills(all, input);
}) satisfies (input: typeof SkillsInput.Type) => Effect.Effect<Result>;
