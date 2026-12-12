import { describe, expect, test } from "bun:test";
import { Effect, Option, Schema } from "effect";
import { Input, Output } from "../../tools/definitions/goal";
import { parseContract } from "../../tools/definitions/goal/contract";
import { ensureHeader } from "../../tools/definitions/goal/ledger";

const decode = Schema.decodeUnknownOption(Input);

describe("the goal tool's input schema", () => {
  test("a complete arm call decodes", () => {
    const decoded = decode({
      action: "arm",
      objective: "Make the queue pass",
      predicate: "bun test returns zero failures",
      check: "bun test",
    });
    expect(Option.isSome(decoded)).toBe(true);
  });

  test("an arm call without a check is refused before execute", () => {
    const decoded = decode({
      action: "arm",
      objective: "Make the queue pass",
      predicate: "bun test returns zero failures",
    });
    expect(Option.isNone(decoded)).toBe(true);
  });

  test("an arm call without a predicate is refused before execute", () => {
    const decoded = decode({
      action: "arm",
      objective: "Make the queue pass",
      check: "bun test",
    });
    expect(Option.isNone(decoded)).toBe(true);
  });

  test("a status call carries no arm fields", () => {
    expect(Option.isSome(decode({ action: "status" }))).toBe(true);
    expect(Option.isSome(decode({ action: "status", check: "bun test" }))).toBe(true);
  });

  test("an unknown action is refused", () => {
    expect(Option.isNone(decode({ action: "pause" }))).toBe(true);
  });
});

describe("optionalKey wire boundary", () => {
  const arm = {
    action: "arm",
    objective: "Make the queue pass",
    predicate: "bun test returns zero failures",
    check: "bun test",
  };

  test("input optionals: absent decodes and encodes, explicit undefined refuses both ways", () => {
    expect(decode(arm)._tag).toBe("Some");
    for (const field of ["evidence", "playbook"]) {
      expect(decode({ ...arm, [field]: undefined })._tag).toBe("None");
    }
    const encoded = Schema.encodeSync(Input)(arm as never) as Record<string, unknown>;
    expect("evidence" in encoded).toBe(false);
    expect("playbook" in encoded).toBe(false);
    expect(() => Schema.encodeSync(Input)({ ...arm, evidence: undefined } as never)).toThrow();
    expect(() => Schema.encodeSync(Input)({ ...arm, playbook: undefined } as never)).toThrow();
  });

  test("output optionals encode absent and refuse explicit undefined", () => {
    const armed = {
      status: "armed",
      goal: {
        id: "g1",
        objective: "o",
        status: "active",
        rounds: 0,
        maxRounds: 10,
        updatedAt: 1,
      },
      ledger: "/repo/.spectre/run.md",
    };
    expect(() => Schema.encodeSync(Output)(armed as never)).not.toThrow();
    expect(() => Schema.encodeSync(Output)({ ...armed, problems: undefined } as never)).toThrow();
    expect(() =>
      Schema.encodeSync(Output)({
        ...armed,
        goal: { ...armed.goal, reason: undefined },
      } as never),
    ).toThrow();
    expect(() =>
      Schema.encodeSync(Output)({
        ...armed,
        goal: { ...armed.goal, stalls: undefined },
      } as never),
    ).toThrow();
  });
});

describe("ensureHeader totality", () => {
  test("a NaN goal timestamp degrades to failed-why instead of defecting", async () => {
    const contract = parseContract({
      objective: "Make the queue pass",
      predicate: "bun test returns zero failures",
      check: "bun test",
    });
    if (!contract.ok) throw new Error("contract must parse");
    const written = await Effect.runPromise(
      ensureHeader(
        {
          id: "g1",
          objective: "o",
          status: "active",
          rounds: 0,
          maxRounds: 1,
          updatedAt: Number.NaN,
        },
        contract.value,
        { kind: "feature", directory: "/tmp", branch: "feat" },
        "ses_x",
      ),
    );
    expect(written.status).toBe("failed");
    if (written.status === "failed") expect(written.why.length).toBeGreaterThan(0);
  });
});
