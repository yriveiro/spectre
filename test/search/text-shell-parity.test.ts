import { describe, expect, test } from "bun:test";
import {
  decide,
  type Env,
  type Health,
  type Memory,
  type Verdict,
} from "../../tools/definitions/search/policy";

/**
 * The text and shell surfaces decide a text search once: the same
 * pattern, path, and include reach the same pass/reroute answer on
 * both surfaces, so a filename search never routes on one and passes
 * on the other.
 */

const ready: Health = { kind: "ready", binary: "/bin/ripwire", version: "0.7.2" };

const held = (): Memory => ({
  search: true,
  touched: 0,
  asked: new Map(),
  reads: 0,
  edited: new Set(),
  editedCode: new Set(),
  mutation: 0,
  measured: { coversSession: false },
  spent: new Set(),
  subagents: 0,
  spawns: 0,
  packed: 0,
});

const env = (): Env => ({ health: ready });

const summarize = (verdict: Verdict): string => {
  if (verdict.kind === "pass") return `pass:${verdict.why}`;
  return "reroute";
};

const rows: ReadonlyArray<{
  readonly name: string;
  readonly pattern: string;
  readonly include?: string;
}> = [
  { name: "a filename with a plain extension", pattern: "README.md" },
  { name: "a short string", pattern: "ab" },
  { name: "a code-shaped pattern", pattern: "re.*" },
  { name: "a pattern with a newline", pattern: "line one\nline two" },
  { name: "one with an extension in include", pattern: "TODO", include: "*.md" },
];

describe("the text and shell surfaces agree on a text search", () => {
  for (const row of rows) {
    test(row.name, () => {
      const text = decide(
        {
          surface: "text",
          id: "ripgrep",
          ask: { pattern: row.pattern, include: row.include },
        },
        held(),
        env(),
      ).verdict;
      const shellish = decide(
        {
          surface: "shell",
          command: "rg",
          parsed: { kind: "search", pattern: row.pattern, include: row.include },
        },
        held(),
        env(),
      ).verdict;
      expect(`${row.name}: text=${summarize(text)} shell=${summarize(shellish)}`).toBe(
        `${row.name}: text=${summarize(shellish)} shell=${summarize(shellish)}`,
      );
    });
  }
});
