import { describe, expect, test } from "bun:test";
import { Schema } from "effect";
import {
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

  test("input optionals: absent decodes and encodes, explicit undefined refuses both ways", () => {
    const optionalInput = ["action", "repo", "cwd", "source", "query", "state", "limit", "issues"];
    expect(Schema.decodeUnknownOption(Input)({})._tag).toBe("Some");
    for (const field of optionalInput) {
      expect(Schema.decodeUnknownOption(Input)({ [field]: undefined })._tag).toBe("None");
    }
    const encoded = Schema.encodeSync(Input)({});
    for (const field of optionalInput) expect(field in encoded).toBe(false);
    expect(() => Schema.encodeSync(Input)({ repo: undefined } as never)).toThrow();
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
  });
});
