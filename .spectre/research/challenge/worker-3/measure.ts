import { Effect } from "effect";
import { stack } from "/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive/tools/definitions/stack/index.ts";
import { worktrees } from "/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive/tools/definitions/worktrees/index.ts";

const root = "/Users/yriveiro/Development/github/spectre-worktrees/opencode-v2-deep-dive";
const ctx = {
  location: { directory: root, project: { id: "project", directory: root } },
} as never;

const listed = await Effect.runPromise(worktrees(ctx).execute({}, undefined as never));
console.log("WORKTREES_LIST");
console.log(JSON.stringify(listed.output, null, 2));

const stackOut = await Effect.runPromise(stack(root).execute({}, undefined as never));
console.log("STACK");
console.log(JSON.stringify(stackOut.output, null, 2));
