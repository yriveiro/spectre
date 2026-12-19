import type { Fields } from "../tools/definitions/pr/fields";

export const fields = (over: Partial<Fields> = {}): Fields => ({
  type: "feat",
  scope: "spectre",
  subject: "compose the pull request title from fields",
  summary: "Agents wrote pull requests by hand, so the shape of one was whatever the run produced.",
  fix: "render.ts composes the title and body from structured fields before lint checks them.",
  scopeItems: ["tools/definitions/pr/render.ts"],
  validation: [
    { check: "bun test test/pr", result: "38 pass, 0 fail" },
    { check: "ripwire . --quality-delta", result: "regressions=0 gating=0" },
    { check: "ripwire . --test-gate=tools/definitions/pr --json", result: "tests=30 reached=168" },
  ],
  risk: "Adds a tool. Reverting the folder removes it.",
  ...over,
});
