import { describe, expect, test } from "bun:test";
import { gateMetrics } from "../gate-metrics";

describe("gate metrics", () => {
  test("an unreadable verdict is not agreement", () => {
    const metrics = gateMetrics([{ prompt: "a", verdict: "unreadable" }], new Map([["a", false]]));
    expect(metrics).toEqual({
      compared: 0,
      agreement: 0,
      precision: 0,
      recall: 0,
      unreadable: 1,
    });
  });

  test("keep and reject count against the oracle", () => {
    const metrics = gateMetrics(
      [
        { prompt: "a", verdict: "keep" },
        { prompt: "b", verdict: "reject" },
        { prompt: "c", verdict: "reject" },
        { prompt: "d", verdict: "error: timeout" },
      ],
      new Map([
        ["a", true],
        ["b", false],
        ["c", true],
      ]),
    );
    expect(metrics).toEqual({
      compared: 3,
      agreement: 2,
      precision: 1,
      recall: 0.5,
      unreadable: 1,
    });
  });
});
