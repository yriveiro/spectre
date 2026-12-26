import { describe, expect, test } from "bun:test";
import { setProjectField as setProjectFieldEffect } from "#tools/definitions/issues/project";
import { ask, type FakeSpawn } from "../stub-process";

const setProjectField = (
  repo: string,
  input: Parameters<typeof setProjectFieldEffect>[2],
  run: FakeSpawn,
) => ask(setProjectFieldEffect("/repo", repo, input), run);

type Reply = { readonly out?: string; readonly err?: string; readonly code?: number };

const scripted = (
  table: ReadonlyArray<readonly [(program: string, args: ReadonlyArray<string>) => boolean, Reply]>,
) => {
  const calls: Array<{ readonly program: string; readonly args: ReadonlyArray<string> }> = [];
  const run: FakeSpawn = async (program, args) => {
    calls.push({ program, args });
    for (const [matches, reply] of table) {
      if (!matches(program, args)) continue;
      return { ran: true, out: reply.out ?? "", err: reply.err ?? "", code: reply.code ?? 0 };
    }
    return { ran: false, err: `unexpected ${program} ${args.join(" ")}` };
  };
  return { run, calls };
};

const SUB = (sub: string) => (program: string, args: ReadonlyArray<string>) =>
  program === "gh" && args[0] === "project" && args[1] === sub;

const projectJson = JSON.stringify({ id: "PVT_project", number: 4, title: "Roadmap" });

const fieldsJson = JSON.stringify({
  fields: [
    { id: "PVTF_title", name: "Title", type: "ProjectV2Field" },
    {
      id: "PVTSSF_status",
      name: "Status",
      type: "ProjectV2SingleSelectField",
      options: [
        { id: "opt_todo", name: "Todo" },
        { id: "opt_progress", name: "In Progress" },
        { id: "opt_done", name: "Done" },
      ],
    },
  ],
  totalCount: 2,
});

const itemsJson = (status: string, number = 7) =>
  JSON.stringify({
    items: [
      {
        id: "PVTI_item",
        status,
        content: {
          type: "Issue",
          number,
          repository: "o/r",
          title: "Task",
          body: "body",
          url: `https://github.com/o/r/issues/${number}`,
        },
      },
    ],
    totalCount: 1,
  });

const happy = (currentStatus = "In Progress") =>
  scripted([
    [SUB("view"), { out: projectJson }],
    [SUB("field-list"), { out: fieldsJson }],
    [SUB("item-list"), { out: itemsJson(currentStatus) }],
    [SUB("item-edit"), { out: "" }],
  ]);

const input = {
  action: "project" as const,
  number: 7,
  project: 4,
  value: "Done",
};

describe("setProjectField", () => {
  test("resolves project, field, option, and item ids before editing", async () => {
    const { run, calls } = happy();

    const updated = await setProjectField("o/r", input, run);
    expect(updated).toEqual({
      ok: true,
      output: {
        status: "updated",
        repo: "o/r",
        number: 7,
        project: 4,
        owner: "o",
        field: "Status",
        value: "Done",
      },
    });

    const subcommands = calls.map((call) => call.args[1]);
    expect(subcommands).toEqual(["view", "field-list", "item-list", "item-edit"]);
    expect(calls[0]?.args).toEqual(["project", "view", "4", "--owner", "o", "--format", "json"]);
    expect(calls[3]?.args).toEqual([
      "project",
      "item-edit",
      "--id",
      "PVTI_item",
      "--project-id",
      "PVT_project",
      "--field-id",
      "PVTSSF_status",
      "--single-select-option-id",
      "opt_done",
    ]);
  });

  test("skips the edit when the item already holds the option", async () => {
    const { run, calls } = happy("Done");

    const updated = await setProjectField("o/r", input, run);
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.output.status).toBe("unchanged");
    expect(calls.map((call) => call.args[1])).toEqual(["view", "field-list", "item-list"]);
  });

  test("matches the field and option without regard to case and uses an explicit owner", async () => {
    const { run, calls } = scripted([
      [SUB("view"), { out: projectJson }],
      [SUB("field-list"), { out: fieldsJson }],
      [SUB("item-list"), { out: itemsJson("Todo") }],
      [SUB("item-edit"), { out: "" }],
    ]);

    const updated = await setProjectField(
      "o/r",
      { action: "project", number: 7, project: 4, owner: "org", field: "status", value: "done" },
      run,
    );
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.output.field).toBe("Status");
    expect(updated.output.value).toBe("Done");
    expect(updated.output.owner).toBe("org");
    expect(calls[1]?.args).toContain("org");
  });

  test("matches a multi-word field value whatever casing gh wrote for the key", async () => {
    const pointsField = JSON.stringify({
      fields: [
        {
          id: "PVTSSF_points",
          name: "Story Points",
          type: "ProjectV2SingleSelectField",
          options: [{ id: "opt_five", name: "Five" }],
        },
      ],
      totalCount: 1,
    });
    const items = JSON.stringify({
      items: [
        {
          id: "PVTI_item",
          storyPoints: "Five",
          content: { type: "Issue", number: 7, repository: "o/r" },
        },
      ],
      totalCount: 1,
    });
    const { run, calls } = scripted([
      [SUB("view"), { out: projectJson }],
      [SUB("field-list"), { out: pointsField }],
      [SUB("item-list"), { out: items }],
    ]);

    const updated = await setProjectField(
      "o/r",
      { action: "project", number: 7, project: 4, field: "Story Points", value: "Five" },
      run,
    );
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.output.status).toBe("unchanged");
    expect(calls.map((call) => call.args[1])).toEqual(["view", "field-list", "item-list"]);
  });

  test("reports a malformed Issue item instead of a misleading missing item", async () => {
    const { run } = scripted([
      [SUB("view"), { out: projectJson }],
      [SUB("field-list"), { out: fieldsJson }],
      [
        SUB("item-list"),
        {
          out: JSON.stringify({
            items: [{ id: "PVTI_item", content: { type: "Issue", repository: "o/r" } }],
            totalCount: 1,
          }),
        },
      ],
    ]);

    const updated = await setProjectField("o/r", input, run);
    expect(updated.ok).toBe(false);
    if (updated.ok) return;
    expect(updated.problems).toContain("malformed Issue item");
  });

  test("reports an unknown field with the available field names", async () => {
    const { run } = scripted([
      [SUB("view"), { out: projectJson }],
      [SUB("field-list"), { out: fieldsJson }],
    ]);

    const updated = await setProjectField("o/r", { ...input, field: "Priority" }, run);
    expect(updated.ok).toBe(false);
    if (updated.ok) return;
    expect(updated.problems).toContain('no field "Priority"');
    expect(updated.problems).toContain("Title, Status");
  });

  test("reports an unknown option with the available option names", async () => {
    const { run } = scripted([
      [SUB("view"), { out: projectJson }],
      [SUB("field-list"), { out: fieldsJson }],
    ]);

    const updated = await setProjectField("o/r", { ...input, value: "Blocked" }, run);
    expect(updated.ok).toBe(false);
    if (updated.ok) return;
    expect(updated.problems).toContain('no option "Blocked"');
    expect(updated.problems).toContain("Todo, In Progress, Done");
  });

  test("refuses a field that is not single-select", async () => {
    const { run } = scripted([
      [SUB("view"), { out: projectJson }],
      [SUB("field-list"), { out: fieldsJson }],
    ]);

    const updated = await setProjectField("o/r", { ...input, field: "Title" }, run);
    expect(updated.ok).toBe(false);
    if (updated.ok) return;
    expect(updated.problems).toContain("not a single-select field");
  });

  test("reports an issue that is not in the project", async () => {
    const { run } = scripted([
      [SUB("view"), { out: projectJson }],
      [SUB("field-list"), { out: fieldsJson }],
      [SUB("item-list"), { out: itemsJson("Todo", 7) }],
    ]);

    const updated = await setProjectField("o/r", { ...input, number: 8 }, run);
    expect(updated.ok).toBe(false);
    if (updated.ok) return;
    expect(updated.problems).toContain("issue #8 in o/r is not an item in project #4");
  });

  test("relays a missing-scope failure from gh", async () => {
    const { run } = scripted([
      [
        SUB("view"),
        {
          code: 1,
          err: "error: your authentication token is missing required scopes [project]\nTo request it, run: gh auth refresh -s project",
        },
      ],
    ]);

    const updated = await setProjectField("o/r", input, run);
    expect(updated.ok).toBe(false);
    if (updated.ok) return;
    expect(updated.problems).toContain("missing required scopes [project]");
    expect(updated.problems).toContain("gh auth refresh -s project");
  });

  test("reports malformed project, field, and item output", async () => {
    const malformed: ReadonlyArray<{
      readonly expected: string;
      readonly table: ReadonlyArray<
        readonly [(program: string, args: ReadonlyArray<string>) => boolean, Reply]
      >;
    }> = [
      { expected: "not JSON", table: [[SUB("view"), { out: "{" }]] },
      {
        expected: "without an id",
        table: [[SUB("view"), { out: JSON.stringify({ number: 4 }) }]],
      },
      {
        expected: "without a fields list",
        table: [
          [SUB("view"), { out: projectJson }],
          [SUB("field-list"), { out: JSON.stringify({}) }],
        ],
      },
      {
        expected: "without an items list",
        table: [
          [SUB("view"), { out: projectJson }],
          [SUB("field-list"), { out: fieldsJson }],
          [SUB("item-list"), { out: JSON.stringify({}) }],
        ],
      },
    ];

    for (const entry of malformed) {
      const { run } = scripted(entry.table);
      const updated = await setProjectField("o/r", input, run);
      expect(updated.ok, entry.expected).toBe(false);
      if (updated.ok) continue;
      expect(updated.problems).toContain(entry.expected);
    }
  });

  test("reports a failed item edit", async () => {
    const { run } = scripted([
      [SUB("view"), { out: projectJson }],
      [SUB("field-list"), { out: fieldsJson }],
      [SUB("item-list"), { out: itemsJson("Todo") }],
      [SUB("item-edit"), { code: 1, err: "GraphQL: something went wrong" }],
    ]);

    const updated = await setProjectField("o/r", input, run);
    expect(updated.ok).toBe(false);
    if (updated.ok) return;
    expect(updated.problems).toContain("something went wrong");
  });
});
