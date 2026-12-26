import { describe, expect, test } from "bun:test";
import { Schema } from "effect";
import {
  CommentOutput,
  FileOutput,
  Finding,
  Input,
  LabelOutput,
  SearchOutput,
} from "#tools/definitions/issues/fields";

const finding = {
  key: "k",
  title: "t",
  severity: "high",
  category: "tooling",
  symptom: "s",
  rootCause: "r",
  fix: "f",
};

describe("optionalKey wire boundary", () => {
  test("finding optionals: absent decodes, explicit undefined refuses", () => {
    expect(Schema.decodeUnknownOption(Finding)(finding)._tag).toBe("Some");
    for (const field of ["required", "proof", "evidence"]) {
      expect(Schema.decodeUnknownOption(Finding)({ ...finding, [field]: undefined })._tag).toBe(
        "None",
      );
    }
    const encoded = Schema.encodeSync(Finding)(finding as never);
    for (const field of ["required", "proof", "evidence"]) expect(field in encoded).toBe(false);
  });

  test("input optionals: absent decodes and encodes, explicit undefined refuses when the action owns the key", () => {
    expect(Schema.decodeUnknownOption(Input)({})._tag).toBe("Some");
    const refused = [
      { repo: undefined },
      { issues: undefined },
      { action: undefined },
      { action: "file", repo: undefined },
      { action: "search", query: undefined },
      { action: "search", withBody: undefined },
      { action: "view", number: 1, cwd: undefined },
      { action: "edit", number: 1, body: undefined },
      { action: "comment", number: 1, body: undefined },
      { action: "close", number: 1, comment: undefined },
      { action: "project", number: 1, project: 1, value: "Done", owner: undefined },
    ];
    for (const payload of refused) {
      expect(Schema.decodeUnknownOption(Input)(payload)._tag).toBe("None");
    }
    expect(Schema.encodeSync(Input)({})).toEqual({});

    const accepted: ReadonlyArray<unknown> = [
      { action: "search" },
      { action: "view", number: 1 },
      { action: "edit", number: 1, check: ["item"] },
      { action: "comment", number: 1, body: "done" },
      { action: "close", number: 1, reason: "not-planned" },
      { action: "project", number: 1, project: 2, value: "Done" },
    ];
    for (const payload of accepted) {
      expect(Schema.decodeUnknownOption(Input)(payload)._tag).toBe("Some");
      expect(JSON.stringify(Schema.encodeSync(Input)(payload as never))).toBe(
        JSON.stringify(payload),
      );
    }
  });

  test("input refuses an action missing its required fields", () => {
    expect(Schema.decodeUnknownOption(Input)({ action: "view" })._tag).toBe("None");
    expect(Schema.decodeUnknownOption(Input)({ action: "edit", number: 1 })._tag).toBe("Some");
    expect(Schema.decodeUnknownOption(Input)({ action: "close", number: 0 })._tag).toBe("None");
    expect(
      Schema.decodeUnknownOption(Input)({ action: "project", number: 1, project: 1 })._tag,
    ).toBe("None");
    expect(Schema.decodeUnknownOption(Input)({ action: "other" })._tag).toBe("None");
  });

  test("output optionals encode absent and refuse explicit undefined", () => {
    const filed = { status: "filed", repo: "o/r", created: [], skipped: [] };
    expect(() => Schema.encodeSync(FileOutput)(filed as never)).not.toThrow();
    for (const field of ["rendered", "artifact", "problems"]) {
      expect(() =>
        Schema.encodeSync(FileOutput)({ ...filed, [field]: undefined } as never),
      ).toThrow();
    }
    const searched = { status: "searched", repo: "o/r", rows: [] };
    expect(() => Schema.encodeSync(SearchOutput)(searched as never)).not.toThrow();
    expect(() =>
      Schema.encodeSync(SearchOutput)({ ...searched, problems: undefined } as never),
    ).toThrow();
    const listed = { status: "listed", repo: "o/r", labels: [] };
    expect(() => Schema.encodeSync(LabelOutput)(listed as never)).not.toThrow();
    expect(() =>
      Schema.encodeSync(LabelOutput)({ ...listed, problems: undefined } as never),
    ).toThrow();
    const commented = { status: "commented", repo: "o/r", number: 1 };
    expect(() => Schema.encodeSync(CommentOutput)(commented as never)).not.toThrow();
    expect(() =>
      Schema.encodeSync(CommentOutput)({ ...commented, url: undefined } as never),
    ).toThrow();
  });
});
