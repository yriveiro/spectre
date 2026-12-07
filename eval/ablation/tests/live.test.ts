import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { buildLiveEnv, hasModel, waitForLiveModel } from "../../resume/live";
import { trialServerEnv } from "../runner";

describe("live ablation environment isolation", () => {
  test("the allowlist drops a host OPENCODE_CONFIG and keeps explicit env", () => {
    const before = Bun.env.OPENCODE_CONFIG;
    Bun.env.OPENCODE_CONFIG = "/Users/tester/custom.json";
    try {
      const root = "/tmp/live-root";
      const trial = "/tmp/ablation/run-a";
      const env = buildLiveEnv({
        root,
        password: "pw",
        env: {
          OPENCODE_DB: join(trial, "opencode.db"),
          ANTHROPIC_API_KEY: "secret-key",
        },
      });

      expect("OPENCODE_CONFIG" in env).toBe(false);
      expect(env.OPENCODE_DB).toBe(join(trial, "opencode.db"));
      expect(env.ANTHROPIC_API_KEY).toBe("secret-key");
      expect(env.HOME).toBe(join(root, "home"));
      expect(env.XDG_DATA_HOME).toBe(join(root, "data"));
    } finally {
      if (before === undefined) delete Bun.env.OPENCODE_CONFIG;
      else Bun.env.OPENCODE_CONFIG = before;
    }
  });

  test("each live trial env receives a distinct trial-scoped OPENCODE_DB path", () => {
    const trialA = "/tmp/ablation/run-a";
    const trialB = "/tmp/ablation/run-b";
    const envA = buildLiveEnv({
      root: join(trialA, "live"),
      password: "pw-a",
      env: trialServerEnv(trialA),
    });
    const envB = buildLiveEnv({
      root: join(trialB, "live"),
      password: "pw-b",
      env: trialServerEnv(trialB),
    });

    expect(envA.OPENCODE_DB).toBe(join(trialA, "opencode.db"));
    expect(envB.OPENCODE_DB).toBe(join(trialB, "opencode.db"));
    expect(envA.OPENCODE_DB).not.toBe(envB.OPENCODE_DB);
    expect(envA.HOME).toBe(join(trialA, "live", "home"));
    expect(envB.HOME).toBe(join(trialB, "live", "home"));
    expect(envA.XDG_DATA_HOME).toBe(join(trialA, "live", "data"));
    expect(envB.XDG_DATA_HOME).toBe(join(trialB, "live", "data"));
  });
});

describe("live server model catalogue readiness polling", () => {
  test("hasModel matches provider/id and optional variant including nested ids", () => {
    const catalogue = [
      { providerID: "opencode", id: "big-pickle", variants: [] },
      { providerID: "mock", id: "ablation", variants: [{ id: "high" }] },
      { providerID: "openrouter", id: "anthropic/claude-sonnet", variants: [{ id: "fast" }] },
    ];

    expect(hasModel(catalogue, "mock/ablation")).toBe(true);
    expect(hasModel(catalogue, "mock/ablation#high")).toBe(true);
    expect(hasModel(catalogue, "mock/ablation#missing")).toBe(false);
    expect(hasModel(catalogue, "openrouter/anthropic/claude-sonnet#fast")).toBe(true);
    expect(hasModel(catalogue, "mock/other")).toBe(false);
    expect(hasModel(catalogue, "invalid-ref")).toBe(false);
  });

  test("keeps polling past early HTTP 200 catalogues until custom provider registers", async () => {
    const sleeps: Array<number> = [];
    let calls = 0;
    const result = await waitForLiveModel({
      model: "mock/ablation",
      maxAttempts: 10,
      delayMs: 300,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      fetchModels: async () => {
        calls += 1;
        if (calls === 1) throw new Error("ECONNREFUSED");
        if (calls <= 3) {
          return [{ providerID: "opencode", id: "big-pickle", variants: [] }];
        }
        return [
          { providerID: "opencode", id: "big-pickle", variants: [] },
          { providerID: "mock", id: "ablation", variants: [] },
        ];
      },
    });

    expect(result.ok).toBe(true);
    expect(calls).toBe(4);
    expect(sleeps).toEqual([300, 300, 300]);
  });

  test("fails with missing-model only after exhausting maxAttempts", async () => {
    const sleeps: Array<number> = [];
    let calls = 0;
    const result = await waitForLiveModel({
      model: "mock/ablation",
      maxAttempts: 4,
      delayMs: 300,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      fetchModels: async () => {
        calls += 1;
        return [{ providerID: "opencode", id: "big-pickle", variants: [] }];
      },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("missing-model");
    }
    expect(calls).toBe(4);
    expect(sleeps).toEqual([300, 300, 300]);
  });

  test("fails with unreachable when fetchModels never succeeds", async () => {
    let calls = 0;
    const result = await waitForLiveModel({
      model: "mock/ablation",
      maxAttempts: 3,
      delayMs: 300,
      sleep: async () => {},
      fetchModels: async () => {
        calls += 1;
        throw new Error("still booting");
      },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe("unreachable");
    }
    expect(calls).toBe(3);
  });
});
