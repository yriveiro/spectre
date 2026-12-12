import { basename } from "node:path";
import type { AbsolutePath } from "@opencode/schema/schema";
import { Effect, Schema } from "effect";

export type Claim = {
  readonly id: string;
  readonly kind: "feature" | "gotcha" | "decision" | "constraint" | "lesson";
  readonly claim: string;
  readonly subject: ReadonlyArray<string>;
  readonly at: string;
  readonly path: string;
};

export class NeuronError extends Schema.TaggedError<NeuronError>()("Brain.NeuronError", {
  note: Schema.String,
  message: Schema.String,
}) {}

const SCHEMA_VERSION = 1;

const Frontmatter = Schema.Struct({
  id: Schema.optionalKey(Schema.String),
  schema_version: Schema.optionalKey(Schema.Number),
  kind: Schema.Literals(["feature", "gotcha", "decision", "constraint", "lesson"]),
  claim: Schema.String,
  subject: Schema.optionalKey(Schema.Array(Schema.String)),
  at: Schema.optionalKey(Schema.String),
});

const BLOCK = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

const refuse = (note: AbsolutePath, why: string): NeuronError =>
  new NeuronError({ note: basename(note), message: `${basename(note)}: ${why}` });

const paths = (value: unknown): ReadonlyArray<string> | undefined =>
  Array.isArray(value) && value.every((path) => typeof path === "string")
    ? (value as ReadonlyArray<string>)
    : undefined;

export const parse = (text: string, note: AbsolutePath): Effect.Effect<Claim, NeuronError> => {
  const block = text.match(BLOCK)?.[1];
  if (block === undefined) return Effect.fail(refuse(note, "no frontmatter block"));

  let raw: unknown;
  try {
    raw = Bun.YAML.parse(block);
  } catch (cause) {
    return Effect.fail(refuse(note, `frontmatter is not readable: ${cause}`));
  }

  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    return Effect.fail(refuse(note, "frontmatter is not a mapping"));

  const decoded = Schema.decodeUnknownOption(Frontmatter)(raw);
  if (decoded._tag === "Some") {
    const fm = decoded.value;
    return Effect.succeed({
      id: fm.id === undefined || fm.id.length === 0 ? basename(note, ".md") : fm.id,
      kind: fm.kind,
      claim: fm.claim,
      subject: fm.subject ?? [],
      at: fm.at ?? "",
      path: note,
    });
  }

  const fields = raw as Record<string, unknown>;
  const kind: unknown = fields.kind;
  const claim: unknown = fields.claim;
  const subject: unknown = fields.subject;

  if (
    typeof kind !== "string" ||
    !["feature", "gotcha", "decision", "constraint", "lesson"].includes(kind)
  )
    return Effect.fail(refuse(note, `kind is not one this version knows: ${JSON.stringify(kind)}`));
  if (typeof claim !== "string")
    return Effect.fail(refuse(note, `claim is missing or is ${JSON.stringify(claim)}`));

  const subjects = subject === undefined ? [] : paths(subject);
  if (subjects === undefined)
    return Effect.fail(refuse(note, `subject is not a list of paths: ${JSON.stringify(subject)}`));

  return Effect.fail(refuse(note, "frontmatter does not match the neuron shape"));
};

export const render = (claim: Claim, body?: string): string => {
  const trimmed = body?.trim().replace(/[ \t]+$/gm, "");
  const prose = trimmed !== undefined && trimmed.length > 0 ? trimmed : claim.claim;
  return [
    "---",
    Bun.YAML.stringify(
      {
        id: claim.id,
        schema_version: SCHEMA_VERSION,
        kind: claim.kind,
        claim: claim.claim,
        subject: claim.subject,
        at: claim.at,
      },
      null,
      2,
    ).replace(/[ \t]+$/gm, ""),
    "---",
    "",
    prose,
    "",
  ].join("\n");
};
