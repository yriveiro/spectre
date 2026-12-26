import { Effect } from "effect";
import type { ProjectFields, ProjectOutput } from "./fields";
import { record } from "./parsing";
import { answered, spawn, why } from "./spawn";

const ITEM_LIMIT = 500;

const failure = (problems: string) => ({ ok: false as const, problems });

const parseObject = (out: string, command: string): Record<string, unknown> | string => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(out);
  } catch {
    return `${command} returned output that is not JSON`;
  }
  const row = record(parsed);
  return row ?? `${command} returned JSON that is not an object`;
};

type Option = { readonly id: string; readonly name: string };
type Field = {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly options: ReadonlyArray<Option>;
};

const parseOptions = (value: unknown): ReadonlyArray<Option> => {
  if (!Array.isArray(value)) return [];
  const options: Array<Option> = [];
  for (const item of value) {
    const option = record(item);
    if (option === undefined) continue;
    if (typeof option.id !== "string" || typeof option.name !== "string") continue;
    options.push({ id: option.id, name: option.name });
  }
  return options;
};

const parseFields = (parsed: Record<string, unknown>): ReadonlyArray<Field> | string => {
  if (!Array.isArray(parsed.fields))
    return "`gh project field-list` returned JSON without a fields list";
  const fields: Array<Field> = [];
  for (const item of parsed.fields) {
    const field = record(item);
    if (field === undefined) continue;
    if (typeof field.id !== "string" || typeof field.name !== "string") continue;
    fields.push({
      id: field.id,
      name: field.name,
      type: typeof field.type === "string" ? field.type : "",
      options: parseOptions(field.options),
    });
  }
  return fields;
};

type ProjectItem = {
  readonly id: string;
  readonly number: number;
  readonly repository: string;
  readonly values: Record<string, unknown>;
};

const parseItems = (parsed: Record<string, unknown>): ReadonlyArray<ProjectItem> | string => {
  if (!Array.isArray(parsed.items))
    return "`gh project item-list` returned JSON without an items list";
  const items: Array<ProjectItem> = [];
  for (const entry of parsed.items) {
    const item = record(entry);
    const content = record(item?.content);
    if (item === undefined || content === undefined) continue;
    if (content.type !== "Issue") continue;
    if (typeof item.id !== "string" || typeof content.number !== "number")
      return "`gh project item-list` returned a malformed Issue item";
    const repository = typeof content.repository === "string" ? content.repository : "";
    items.push({ id: item.id, number: content.number, repository, values: item });
  }
  return items;
};

const findItem = (
  items: ReadonlyArray<ProjectItem>,
  repo: string,
  number: number,
  project: number,
  owner: string,
): ProjectItem | string => {
  const matches = items.filter(
    (item) => item.number === number && item.repository.toLowerCase() === repo.toLowerCase(),
  );
  if (matches.length === 0)
    return `issue #${number} in ${repo} is not an item in project #${project} owned by ${owner}`;
  if (matches.length > 1)
    return `issue #${number} appears ${matches.length} times in project #${project} owned by ${owner}`;
  const item = matches[0];
  if (item === undefined) return `issue #${number} is not an item in project #${project}`;
  return item;
};

const fieldValue = (values: Record<string, unknown>, fieldName: string): unknown => {
  const target = fieldName.replace(/\s+/g, "").toLowerCase();
  for (const [key, value] of Object.entries(values)) {
    if (key.replace(/\s+/g, "").toLowerCase() === target) return value;
  }
  return undefined;
};

export const setProjectField = Effect.fn("spectre.issues.project")(function* (
  cwd: string,
  repo: string,
  input: ProjectFields,
) {
  const owner = input.owner === undefined ? repo.slice(0, repo.indexOf("/")) : input.owner.trim();
  if (owner === "") return failure("`owner` must not be blank");
  const fieldName = (input.field ?? "Status").trim();
  if (fieldName === "") return failure("`field` must not be blank");
  const wanted = input.value.trim();
  if (wanted === "") return failure("`value` must not be blank");

  const viewed = yield* spawn(cwd, "gh", [
    "project",
    "view",
    String(input.project),
    "--owner",
    owner,
    "--format",
    "json",
  ]);
  if (!answered(viewed)) return failure(`\`gh project view\` failed: ${why(viewed)}`);
  const project = parseObject(viewed.out, "`gh project view`");
  if (typeof project === "string") return failure(project);
  if (typeof project.id !== "string" || project.id === "")
    return failure(`\`gh project view\` returned project ${input.project} without an id`);

  const listed = yield* spawn(cwd, "gh", [
    "project",
    "field-list",
    String(input.project),
    "--owner",
    owner,
    "--format",
    "json",
    "--limit",
    "100",
  ]);
  if (!answered(listed)) return failure(`\`gh project field-list\` failed: ${why(listed)}`);
  const listedObject = parseObject(listed.out, "`gh project field-list`");
  if (typeof listedObject === "string") return failure(listedObject);
  const fields = parseFields(listedObject);
  if (typeof fields === "string") return failure(fields);

  const field = fields.find((one) => one.name.toLowerCase() === fieldName.toLowerCase());
  if (field === undefined) {
    const names = fields.map((one) => one.name).join(", ");
    return failure(
      `project #${input.project} has no field "${fieldName}"; ${
        names === "" ? "the project has no fields" : `fields: ${names}`
      }`,
    );
  }
  if (field.type !== "ProjectV2SingleSelectField") {
    return failure(
      `field "${field.name}" in project #${input.project} is not a single-select field; only single-select fields can be set`,
    );
  }
  const option = field.options.find((one) => one.name.toLowerCase() === wanted.toLowerCase());
  if (option === undefined) {
    const names = field.options.map((one) => one.name).join(", ");
    return failure(
      `field "${field.name}" in project #${input.project} has no option "${wanted}"; ${
        names === "" ? "the field has no options" : `options: ${names}`
      }`,
    );
  }

  const itemRun = yield* spawn(cwd, "gh", [
    "project",
    "item-list",
    String(input.project),
    "--owner",
    owner,
    "--format",
    "json",
    "--limit",
    String(ITEM_LIMIT),
  ]);
  if (!answered(itemRun)) return failure(`\`gh project item-list\` failed: ${why(itemRun)}`);
  const itemObject = parseObject(itemRun.out, "`gh project item-list`");
  if (typeof itemObject === "string") return failure(itemObject);
  const items = parseItems(itemObject);
  if (typeof items === "string") return failure(items);
  const item = findItem(items, repo, input.number, input.project, owner);
  if (typeof item === "string") return failure(item);

  const current = fieldValue(item.values, field.name);
  const unchanged =
    typeof current === "string" && current.toLowerCase() === option.name.toLowerCase();

  if (!unchanged) {
    const edited = yield* spawn(cwd, "gh", [
      "project",
      "item-edit",
      "--id",
      item.id,
      "--project-id",
      project.id,
      "--field-id",
      field.id,
      "--single-select-option-id",
      option.id,
    ]);
    if (!answered(edited)) return failure(`\`gh project item-edit\` failed: ${why(edited)}`);
  }

  return {
    ok: true as const,
    output: {
      status: unchanged ? ("unchanged" as const) : ("updated" as const),
      repo,
      number: input.number,
      project: input.project,
      owner,
      field: field.name,
      value: option.name,
    } satisfies ProjectOutput,
  };
});
