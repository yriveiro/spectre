import { describe, expect, test } from "bun:test";
import { applied, isJevAvailable } from "../../tui/routing/controls.tsx";
import { type Draft, selectionMethodOf } from "../../tui/routing/data.ts";

const draft = (judge: Draft["judge"]): Draft => ({
  directory: "/repo",
  source: undefined,
  problems: [],
  provider: undefined,
  models: [],
  crosscheck: [],
  profiles: [],
  judge,
});

describe("the Jev toggle reads availability from the host's decision models", () => {
  const listed = new Set(["opencode/jev-1.13-free"]);

  test("no explicit judge model is not available and does not synthesize a default", () => {
    expect(isJevAvailable(draft(undefined), listed)).toBe(false);
    expect(isJevAvailable(draft({ kind: "jev" }), listed)).toBe(false);
    expect(isJevAvailable(draft({ kind: "jev", model: "" }), listed)).toBe(false);
  });

  test("a bare id from an older file names the same opencode model", () => {
    expect(isJevAvailable(draft({ kind: "jev", model: "jev-1.13-free" }), listed)).toBe(true);
  });

  test("a model the host does not list is not available", () => {
    expect(isJevAvailable(draft({ kind: "jev", model: "acme/jev-9" }), listed)).toBe(false);
    expect(isJevAvailable(draft(undefined), new Set())).toBe(false);
  });
});

describe("enabling the judge does not synthesize a model", () => {
  test("a judge enabled from no model keeps the model absent", () => {
    const next = applied(draft(undefined), { kind: "judge", enabled: true });
    expect(next.judge?.kind).toBe("jev");
    expect(next.judge?.model).toBeUndefined();
    expect(JSON.stringify(next.judge)).not.toContain("jev-1.13-free");
  });

  test("an explicit judge model is preserved when the judge stays on", () => {
    const next = applied(draft({ kind: "jev", model: "acme/judge-1" }), {
      kind: "judge",
      enabled: true,
    });
    expect(next.judge?.model).toBe("acme/judge-1");
  });
});

describe("selectionMethodOf reports the active profile selection method", () => {
  test("returns Session with the session model when JEV is off, unpinned, or unavailable", () => {
    expect(
      selectionMethodOf({
        draft: draft(undefined),
        jevAvailable: true,
        sessionModel: "github-copilot/gemini-4-carbon",
      }),
    ).toEqual({
      kind: "session",
      badge: "Session",
      model: "github-copilot/gemini-4-carbon",
    });

    expect(
      selectionMethodOf({
        draft: draft({ kind: "jev" }),
        jevAvailable: true,
        sessionModel: "github-copilot/gemini-4-carbon",
      }),
    ).toEqual({
      kind: "session",
      badge: "Session",
      model: "github-copilot/gemini-4-carbon",
    });

    expect(
      selectionMethodOf({
        draft: draft({ kind: "jev", model: "opencode/jev-1.13-free" }),
        jevAvailable: false,
        sessionModel: "github-copilot/gemini-4-carbon",
      }),
    ).toEqual({
      kind: "session",
      badge: "Session",
      model: "github-copilot/gemini-4-carbon",
    });
  });

  test("returns JEV only when an explicit judge model is enabled and available", () => {
    expect(
      selectionMethodOf({
        draft: draft({ kind: "jev", model: "acme/jev-custom" }),
        jevAvailable: true,
      }),
    ).toEqual({
      kind: "jev",
      badge: "JEV",
      model: "acme/jev-custom",
    });
  });
});
