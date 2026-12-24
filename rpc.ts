import { Rpc } from "@opencode/plugin/rpc";
import { Schema } from "effect";

const SkillTriggerCountsSchema = Schema.Struct({
  tool: Schema.Number,
  prompt: Schema.Number,
  direct: Schema.Number,
});

const SkillStatisticsRowSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.optionalKey(Schema.String),
  primary: SkillTriggerCountsSchema,
  subagent: SkillTriggerCountsSchema,
});

const SkillStatisticsSchema = Schema.Struct({
  root: Schema.String,
  skills: Schema.Array(SkillStatisticsRowSchema),
});

export type SkillTriggerCounts = typeof SkillTriggerCountsSchema.Type;
export type SkillStatisticsRow = typeof SkillStatisticsRowSchema.Type;
export type SkillStatistics = typeof SkillStatisticsSchema.Type;

const SkillStatisticsInput = Schema.Struct({ sessionID: Schema.String });

export const SpectreRpc = Rpc.define({
  id: "spectre",
  methods: {
    skillStatistics: {
      input: Schema.toStandardSchemaV1(SkillStatisticsInput),
      output: Schema.toStandardSchemaV1(SkillStatisticsSchema),
    },
  },
  events: {
    skillStatisticsChanged: {
      schema: Schema.toStandardSchemaV1(Schema.Struct({ rootSessionID: Schema.String })),
    },
  },
});
