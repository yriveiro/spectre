import { describe, expect, test } from "bun:test";
import { Schema } from "effect";
import { Config } from "../../tools/definitions/routing/types";

const decode = (payload: unknown) => Schema.decodeUnknownOption(Config)(payload)._tag;

describe("routing config schema", () => {
  test("judge.timeout is a non-negative integer", () => {
    expect(decode({ judge: { timeout: 0 } })).toBe("Some");
    expect(decode({ judge: { timeout: 2_000 } })).toBe("Some");
    expect(decode({ judge: { timeout: -1 } })).toBe("None");
    expect(decode({ judge: { timeout: 1.5 } })).toBe("None");
  });

  test("judge.threshold is a probability in 0..1", () => {
    expect(decode({ judge: { threshold: 0 } })).toBe("Some");
    expect(decode({ judge: { threshold: 0.7 } })).toBe("Some");
    expect(decode({ judge: { threshold: 1 } })).toBe("Some");
    expect(decode({ judge: { threshold: -0.1 } })).toBe("None");
    expect(decode({ judge: { threshold: 1.1 } })).toBe("None");
    expect(decode({ judge: { threshold: Number.NaN } })).toBe("None");
  });

  test("keeps a full judge, an absent judge, and judge null decoding", () => {
    expect(decode({})).toBe("Some");
    expect(decode({ judge: null })).toBe("Some");
    expect(
      decode({ judge: { kind: "jev", model: "acme/jev-1", timeout: 2_000, threshold: 0.7 } }),
    ).toBe("Some");
  });
});
