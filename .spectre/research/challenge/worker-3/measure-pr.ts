import { Effect } from "effect";
import { pr } from "/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive/tools/definitions/pr/index.ts";

const root = "/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive";
const ctx = {
  location: { directory: root, project: { id: "project", directory: root } },
} as never;

const out = await Effect.runPromise(
  pr(ctx).execute(
    {
      action: "compose",
      type: "feat",
      scope: "worktrees",
      subject: "refuse a start that leaves the caller behind",
      summary:
        "A start call moves the session only after the host confirms the directory and the branch. A refused call creates nothing, so the caller stays where it was.",
      review: "Is the readback strict enough to catch a wrong head without rejecting a valid start?",
      scopeItems: ["tools/definitions/worktrees/index.ts"],
      validation: [{ check: "bun test test/worktrees", result: "93 pass, 0 fail" }, { check: "ripwire . --quality-delta", result: "no new defects" }, { check: "ripwire . --affected=tools/definitions/worktrees/index.ts", result: "3 tests affected" }],
      risk: "Affects the worktree start path. Revert the commit to restore the previous start behavior.",
    } as never,
    undefined as never,
  ),
);
console.log(JSON.stringify(out.output, null, 2));
