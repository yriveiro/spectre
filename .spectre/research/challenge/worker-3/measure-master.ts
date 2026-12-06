import { refusal } from "/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive/tools/definitions/worktrees/classify.ts";

const rows = [
  { directory: "/repo", branch: "master", head: "a".repeat(40), bare: false },
  { directory: "/repo-feature", branch: "fix", head: "b".repeat(40), bare: false },
];

const out = refusal({
  name: "next",
  branch: "next",
  root: "/repo-worktrees",
  base: "origin/master",
  requestedBase: undefined,
  branchState: { kind: "new" },
  sessionDirectory: "/repo",
  rows,
});
console.log("MASTER_TRUNK_REFUSAL");
console.log(JSON.stringify(out, null, 2));
