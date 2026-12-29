import { Schema } from "effect";

const ItemKind = Schema.Literals(["initiative", "epic", "task"]);
const ItemState = Schema.Literals(["open", "claimed", "done", "cancelled"]);
const QualityLevel = Schema.Literals(["initiative", "epic", "task"]);

const QualityEntry = Schema.Struct({
  skill: Schema.String,
  reason: Schema.String,
});

const ValidateInput = Schema.Struct({
  action: Schema.Literals(["validate"]),
  target: Schema.optionalKey(Schema.Literals(["all", "profile", "board", "agents"])),
});

const QualityInput = Schema.Struct({
  action: Schema.Literals(["quality"]),
  item: Schema.String,
});

const ReadinessInput = Schema.Struct({
  action: Schema.Literals(["readiness"]),
  item: Schema.optionalKey(Schema.String),
});

const QueryInput = Schema.Struct({
  action: Schema.Literals(["query"]),
  kind: Schema.optionalKey(ItemKind),
  state: Schema.optionalKey(ItemState),
  parent: Schema.optionalKey(Schema.String),
  dependsOn: Schema.optionalKey(Schema.String),
  ready: Schema.optionalKey(Schema.Boolean),
  limit: Schema.optionalKey(Schema.Number),
});

const AddBase = {
  action: Schema.Literals(["add"]),
  id: Schema.String,
  title: Schema.String,
  outcome: Schema.String,
  acceptanceCriteria: Schema.Array(Schema.String),
  dependsOn: Schema.optionalKey(Schema.Array(Schema.String)),
  scope: Schema.String,
  deliverable: Schema.String,
  quality: Schema.Array(QualityEntry),
};

const AddInitiative = Schema.Struct({ ...AddBase, kind: Schema.Literals(["initiative"]) });
const AddEpic = Schema.Struct({
  ...AddBase,
  kind: Schema.Literals(["epic"]),
  initiative: Schema.String,
});
const AddTask = Schema.Struct({
  ...AddBase,
  kind: Schema.Literals(["task"]),
  epic: Schema.String,
});

const EditPatch = Schema.Struct({
  title: Schema.optionalKey(Schema.String),
  outcome: Schema.optionalKey(Schema.String),
  acceptanceCriteria: Schema.optionalKey(Schema.Array(Schema.String)),
  dependsOn: Schema.optionalKey(Schema.Array(Schema.String)),
  scope: Schema.optionalKey(Schema.String),
  deliverable: Schema.optionalKey(Schema.String),
  quality: Schema.optionalKey(Schema.Array(QualityEntry)),
});

const EditInput = Schema.Struct({
  action: Schema.Literals(["edit"]),
  id: Schema.String,
  patch: EditPatch,
});

const DashboardInput = Schema.Struct({ action: Schema.Literals(["dashboard"]) });

const RenderInput = Schema.Struct({ action: Schema.Literals(["render"]) });

export const Input = Schema.Union([
  ValidateInput,
  QualityInput,
  ReadinessInput,
  QueryInput,
  AddInitiative,
  AddEpic,
  AddTask,
  EditInput,
  DashboardInput,
  RenderInput,
]);

export type FleetInput = typeof Input.Type;

const Layout = Schema.Struct({
  worktreeRoot: Schema.String,
  boardRoot: Schema.String,
  profilePath: Schema.String,
  agentsDir: Schema.String,
  backend: Schema.Literals(["local"]),
});

const Counts = Schema.Struct({
  initiatives: Schema.Number,
  epics: Schema.Number,
  tasks: Schema.Number,
});

const ProfileSection = Schema.Struct({
  status: Schema.Literals(["valid", "invalid", "skipped"]),
  path: Schema.String,
  problems: Schema.Array(Schema.String),
});

const BoardSection = Schema.Struct({
  status: Schema.Literals(["valid", "invalid", "skipped"]),
  path: Schema.String,
  problems: Schema.Array(Schema.String),
});

const AgentFile = Schema.Struct({
  role: Schema.String,
  path: Schema.String,
  state: Schema.Literals(["current", "stale", "missing", "unowned"]),
});

const AgentsSection = Schema.Struct({
  status: Schema.Literals(["clean", "drift", "skipped"]),
  files: Schema.Array(AgentFile),
  problems: Schema.Array(Schema.String),
});

const ValidateOutput = Schema.Struct({
  action: Schema.Literals(["validate"]),
  status: Schema.Literals(["valid", "invalid", "failed"]),
  target: Schema.Literals(["all", "profile", "board", "agents"]),
  layout: Layout,
  counts: Counts,
  profile: ProfileSection,
  board: BoardSection,
  agents: AgentsSection,
  problems: Schema.Array(Schema.String),
});

const QualityContribution = Schema.Struct({
  level: QualityLevel,
  item: Schema.String,
  entries: Schema.Array(QualityEntry),
});

const QualityReason = Schema.Struct({
  level: QualityLevel,
  item: Schema.String,
  reason: Schema.String,
});

const QualityRow = Schema.Struct({
  skill: Schema.String,
  reasons: Schema.Array(QualityReason),
});

const QualityOutput = Schema.Struct({
  action: Schema.Literals(["quality"]),
  status: Schema.Literals(["ok", "missing", "invalid", "failed"]),
  item: Schema.String,
  contributions: Schema.Array(QualityContribution),
  effective: Schema.Array(QualityRow),
  problems: Schema.Array(Schema.String),
});

const ReadinessRowSchema = Schema.Struct({
  id: Schema.String,
  kind: ItemKind,
  state: ItemState,
  ready: Schema.Boolean,
  reasons: Schema.Array(Schema.String),
});

const ReadinessOutput = Schema.Struct({
  action: Schema.Literals(["readiness"]),
  status: Schema.Literals(["ok", "missing", "failed"]),
  item: Schema.optionalKey(Schema.String),
  rows: Schema.Array(ReadinessRowSchema),
  problems: Schema.Array(Schema.String),
});

const QueryRow = Schema.Struct({
  id: Schema.String,
  kind: ItemKind,
  title: Schema.String,
  state: ItemState,
  parent: Schema.optionalKey(Schema.String),
  ready: Schema.Boolean,
  dependsOn: Schema.Array(Schema.String),
  skills: Schema.Array(Schema.String),
});

const QueryOutput = Schema.Struct({
  action: Schema.Literals(["query"]),
  status: Schema.Literals(["ok", "failed"]),
  total: Schema.Number,
  rows: Schema.Array(QueryRow),
  problems: Schema.Array(Schema.String),
});

const AddOutput = Schema.Struct({
  action: Schema.Literals(["add"]),
  status: Schema.Literals(["added", "rejected", "failed"]),
  id: Schema.optionalKey(Schema.String),
  path: Schema.optionalKey(Schema.String),
  problems: Schema.Array(Schema.String),
});

const EditOutput = Schema.Struct({
  action: Schema.Literals(["edit"]),
  status: Schema.Literals(["updated", "rejected", "missing", "failed"]),
  id: Schema.String,
  path: Schema.optionalKey(Schema.String),
  problems: Schema.Array(Schema.String),
});

const DashboardTotals = Schema.Struct({
  initiatives: Schema.Number,
  epics: Schema.Number,
  tasks: Schema.Number,
  done: Schema.Number,
  cancelled: Schema.Number,
  ready: Schema.Number,
});

const BlockedTask = Schema.Struct({
  id: Schema.String,
  reasons: Schema.Array(Schema.String),
});

const InitiativeProgress = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  state: ItemState,
  percent: Schema.Number,
  epicsTotal: Schema.Number,
  epicsDone: Schema.Number,
  tasksTotal: Schema.Number,
  tasksDone: Schema.Number,
  ready: Schema.Array(Schema.String),
  blocked: Schema.Array(BlockedTask),
});

const DashboardOutput = Schema.Struct({
  action: Schema.Literals(["dashboard"]),
  status: Schema.Literals(["ok", "degraded"]),
  totals: DashboardTotals,
  initiatives: Schema.Array(InitiativeProgress),
  ready: Schema.Array(ReadinessRowSchema),
  problems: Schema.Array(Schema.String),
});

const RenderFile = Schema.Struct({
  role: Schema.String,
  path: Schema.String,
  changed: Schema.Boolean,
});

const RenderOutput = Schema.Struct({
  action: Schema.Literals(["render"]),
  status: Schema.Literals(["written", "unchanged", "rejected", "failed"]),
  files: Schema.Array(RenderFile),
  problems: Schema.Array(Schema.String),
});

export const Output = Schema.Union([
  ValidateOutput,
  QualityOutput,
  ReadinessOutput,
  QueryOutput,
  AddOutput,
  EditOutput,
  DashboardOutput,
  RenderOutput,
]);

export type FleetOutput = typeof Output.Type;
