import { afterEach, describe, expect, test } from "bun:test";
import { Effect, type Schema } from "effect";
import {
  type After,
  afterEvent,
  captureAfter,
  cleanupDirs,
  makeBin,
  PROJECT,
  tempDir,
  withBinary,
} from "./host";

const FIXTURES = `${import.meta.dir}/fixtures`;
const contractFixture = () => `${FIXTURES}/edit-check-contract.xml`;
const unchangedFixture = () => `${FIXTURES}/edit-check-unchanged.xml`;
const ambiguousFixture = () => `${FIXTURES}/edit-check-ambiguous.xml`;

const HELPER_NEW = "export function helper(x: number, y: number): number {";
const HELPER_SOURCE = ["// helper", HELPER_NEW, "  return x + y;", "}", ""].join("\n");
const ORIGINAL = "Edited src/helper.ts (1 replacement)";
const CONTRACT_RECEIPT =
  "edit-check: contract-change sym=helper callers=1 incompatible=1 sites=a.ts:3 g=0/0/2 floor=1";
const HELPER_AT =
  '<at schema="ripwire.at/v1" p="src/helper.ts" l="2" sym="helper" chain="1" root="."><s n="helper" t="fn" l="2" el="4"/></at>';
const SAME_AT =
  '<at schema="ripwire.at/v1" p="src/a.ts" l="1" sym="same" chain="1" root="."><s n="same" t="fn" l="1" el="3"/></at>';
const SAME_CHECK =
  '<edit-check schema="ripwire.edit-check/v1" sym="same" t="fn" p="src/a.ts:1" status="contract-change" callers="1" incompatible="1" at="abc" graph_ambiguous="0" graph_unresolved="0" graph_unindexed="0" counts_floor="1"><c n="caller" p="src/b.ts:4" incompatible="1"/></edit-check>';
const SAME_RECEIPT =
  "edit-check: contract-change sym=same callers=1 incompatible=1 sites=src/b.ts:4 g=0/0/0 floor=1";
const DUPLICATED_NEW = "  if (x) return 1;";
const DUPLICATED_SOURCE = [
  "export function helper(x: number): number {",
  "  if (x) return 1;",
  "  const gap = 0;",
  "  const other = 1;",
  "  if (x) return 1;",
  "  return x;",
  "}",
  "",
].join("\n");
const DUPLICATED_PATCH = [
  "@@ -1,7 +1,7 @@",
  " export function helper(x: number): number {",
  "   if (x) return 1;",
  "   const gap = 0;",
  "   const other = 1;",
  "-  if (y) return 2;",
  "+  if (x) return 1;",
  "   return x;",
  " }",
].join("\n");
const DELETE_ONLY_PATCH = [
  "@@ -1,2 +1,1 @@",
  " export function helper(x: number): number {",
  "-  if (y) return 2;",
].join("\n");

afterEach(cleanupDirs);

interface StubSpec {
  readonly log?: string;
  readonly atXml?: string;
  readonly checkXml?: string;
  readonly checkFixture?: string;
  readonly atCode?: number;
  readonly checkCode?: number;
  readonly atTimeout?: boolean;
}

const stubRipwire = async (spec: StubSpec): Promise<string> => {
  const responseDir = tempDir();
  const atFile = `${responseDir}/at.xml`;
  await Bun.write(atFile, spec.atXml ?? HELPER_AT);
  let checkFile = spec.checkFixture ?? contractFixture();
  if (spec.checkXml !== undefined) {
    checkFile = `${responseDir}/check.xml`;
    await Bun.write(checkFile, spec.checkXml);
  }
  const logLine = spec.log === undefined ? "" : `printf '%s\\n' "$PWD|$*" >> '${spec.log}'\n`;
  const atBranch =
    spec.atTimeout === true ? "exec sleep 3" : `cat '${atFile}'\nexit ${spec.atCode ?? 0}`;
  const checkBranch = `cat '${checkFile}'\nexit ${spec.checkCode ?? 0}`;
  return makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.2 (Release, built_from=test)"
  exit 0
fi
${logLine}case "$*" in
  *"--at="*)
    ${atBranch}
    ;;
  *"--edit-check="*)
    ${checkBranch}
    ;;
esac
exit 1
`);
};

interface ReceiptEvent {
  result: {
    output?: unknown;
    content?: unknown;
    metadata?: Record<string, unknown>;
  };
}

interface RunOptions {
  readonly agent?: string;
  readonly codemode?: boolean;
  readonly metadata?: Record<string, unknown>;
}

const runEvent = async (
  after: After,
  tool: string,
  input: unknown,
  session: string,
  id: string,
  options?: RunOptions,
): Promise<ReceiptEvent> => {
  const event = afterEvent(tool, input, session, id, ORIGINAL, options?.agent ?? "spectre", {
    content: [{ type: "text", text: ORIGINAL }],
    ...(options?.codemode === undefined ? {} : { codemode: options.codemode }),
    ...(options?.metadata === undefined ? {} : { metadata: options.metadata }),
  }) as ReceiptEvent;
  await Effect.runPromise(after.callback(event));
  return event;
};

const rootWith = async (files: Record<string, string>): Promise<string> => {
  const root = tempDir();
  for (const [path, content] of Object.entries(files)) {
    const parent = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : ".";
    await Bun.spawn(["mkdir", "-p", `${root}/${parent}`]).exited;
    await Bun.write(`${root}/${path}`, content);
  }
  return root;
};

const callsOf = async (log: string): Promise<Array<string>> => {
  const file = Bun.file(log);
  if (!(await file.exists())) return [];
  return (await file.text()).split("\n").filter((line) => line !== "");
};

const expectUntouched = (event: ReceiptEvent): void => {
  expect(event.result.content).toEqual([{ type: "text", text: ORIGINAL }]);
  expect(event.result.output).toBe(ORIGINAL);
};

const appendedOf = (event: ReceiptEvent): unknown => {
  const content = event.result.content;
  if (!Array.isArray(content) || content.length < 2) return undefined;
  const last = content[content.length - 1];
  if (typeof last !== "object" || last === null || !("text" in last)) return undefined;
  return last.text;
};

const afterIn = (root: string): Promise<After> =>
  captureAfter(PROJECT, new Map<string, Schema.Json>(), undefined, root);

describe("post-edit contract receipt", () => {
  test("a contract-change edit appends one receipt line and runs the qualified probes", async () => {
    const root = await rootWith({ "src/helper.ts": HELPER_SOURCE });
    const log = `${tempDir()}/calls.log`;
    const bin = await stubRipwire({ log, checkFixture: contractFixture() });
    await withBinary(bin, async () => {
      const after = await afterIn(root);
      const event = await runEvent(
        after,
        "edit",
        { path: "src/helper.ts", newString: HELPER_NEW },
        "ses_receipt_success",
        "call_receipt_success",
      );

      expect(event.result.content).toEqual([
        { type: "text", text: ORIGINAL },
        { type: "text", text: `\n${CONTRACT_RECEIPT}` },
      ]);
      expect(event.result.output).toBe(`${ORIGINAL}\n${CONTRACT_RECEIPT}`);
      const calls = await callsOf(log);
      expect(calls).toEqual([
        `${root}|${root} --at=src/helper.ts:2`,
        `${root}|${root} --edit-check=src/helper.ts:helper`,
      ]);
      const raw = calls.join("\n");
      expect(raw).not.toContain("--edit-target-file");
      expect(raw).not.toContain("--json");
    });
  });

  test("a duplicated newString uses the host edit patch line and not the first occurrence", async () => {
    const root = await rootWith({ "src/helper.ts": DUPLICATED_SOURCE });
    const log = `${tempDir()}/calls.log`;
    const bin = await stubRipwire({ log, checkFixture: contractFixture() });
    await withBinary(bin, async () => {
      const after = await afterIn(root);
      const event = await runEvent(
        after,
        "edit",
        { path: "src/helper.ts", newString: DUPLICATED_NEW },
        "ses_receipt_patch",
        "call_receipt_patch",
        { metadata: { files: [{ patch: DUPLICATED_PATCH }] } },
      );

      expect(appendedOf(event)).toBe(`\n${CONTRACT_RECEIPT}`);
      expect(await callsOf(log)).toEqual([
        `${root}|${root} --at=src/helper.ts:5`,
        `${root}|${root} --edit-check=src/helper.ts:helper`,
      ]);
    });
  });

  test("metadata without a usable added patch line falls back to the first newString occurrence", async () => {
    const root = await rootWith({ "src/helper.ts": DUPLICATED_SOURCE });
    const log = `${tempDir()}/calls.log`;
    const bin = await stubRipwire({ log, checkFixture: contractFixture() });
    await withBinary(bin, async () => {
      const after = await afterIn(root);
      const event = await runEvent(
        after,
        "edit",
        { path: "src/helper.ts", newString: DUPLICATED_NEW },
        "ses_receipt_patch_fallback",
        "call_receipt_patch_fallback",
        { metadata: { files: [{ patch: DELETE_ONLY_PATCH }] } },
      );

      expect(appendedOf(event)).toBe(`\n${CONTRACT_RECEIPT}`);
      expect(await callsOf(log)).toEqual([
        `${root}|${root} --at=src/helper.ts:2`,
        `${root}|${root} --edit-check=src/helper.ts:helper`,
      ]);
    });
  });

  test("an unchanged symbol appends nothing", async () => {
    const root = await rootWith({ "src/helper.ts": HELPER_SOURCE });
    const log = `${tempDir()}/calls.log`;
    const bin = await stubRipwire({ log, checkFixture: unchangedFixture() });
    await withBinary(bin, async () => {
      const after = await afterIn(root);
      const event = await runEvent(
        after,
        "edit",
        { path: "src/helper.ts", newString: HELPER_NEW },
        "ses_receipt_unchanged",
        "call_receipt_unchanged",
      );

      expectUntouched(event);
      expect(await callsOf(log)).toEqual([
        `${root}|${root} --at=src/helper.ts:2`,
        `${root}|${root} --edit-check=src/helper.ts:helper`,
      ]);
    });
  });

  test("missing or unreadable newString inputs skip before spawning", async () => {
    const root = await rootWith({ "src/helper.ts": HELPER_SOURCE });
    const log = `${tempDir()}/calls.log`;
    const bin = await stubRipwire({ log, checkFixture: contractFixture() });
    await withBinary(bin, async () => {
      const after = await afterIn(root);
      const cases = [
        {
          input: { path: "src/helper.ts" },
          session: "ses_receipt_missing_new",
          id: "call_receipt_missing_new",
        },
        {
          input: { path: "src/gone.ts", newString: HELPER_NEW },
          session: "ses_receipt_unreadable",
          id: "call_receipt_unreadable",
        },
        {
          input: { path: "src/helper.ts", newString: "const absent = true;" },
          session: "ses_receipt_absent",
          id: "call_receipt_absent",
        },
      ];
      for (const one of cases) {
        const event = await runEvent(after, "edit", one.input, one.session, one.id);
        expectUntouched(event);
      }
      expect(await callsOf(log)).toEqual([]);
    });
  });

  test("write skips", async () => {
    const root = await rootWith({ "src/helper.ts": HELPER_SOURCE });
    const log = `${tempDir()}/calls.log`;
    const bin = await stubRipwire({ log, checkFixture: contractFixture() });
    await withBinary(bin, async () => {
      const after = await afterIn(root);
      const event = await runEvent(
        after,
        "write",
        { path: "src/helper.ts", newString: HELPER_NEW, content: HELPER_SOURCE },
        "ses_receipt_write",
        "call_receipt_write",
      );

      expectUntouched(event);
      expect(await callsOf(log)).toEqual([]);
    });
  });

  test("non-code and control-plane paths skip", async () => {
    const root = await rootWith({
      "README.md": "# Docs\nhello\n",
      ".opencode/x.ts": "export const x = 1;\n",
    });
    const log = `${tempDir()}/calls.log`;
    const bin = await stubRipwire({ log, checkFixture: contractFixture() });
    await withBinary(bin, async () => {
      const after = await afterIn(root);
      const doc = await runEvent(
        after,
        "edit",
        { path: "README.md", newString: "hello" },
        "ses_receipt_doc",
        "call_receipt_doc",
      );
      expectUntouched(doc);
      const controlPlane = await runEvent(
        after,
        "edit",
        { path: ".opencode/x.ts", newString: "export const x = 1;" },
        "ses_receipt_control",
        "call_receipt_control",
      );
      expectUntouched(controlPlane);
      expect(await callsOf(log)).toEqual([]);
    });
  });

  test("a same-name symbol resolves via the qualified src/a.ts:same selector", async () => {
    const root = await rootWith({
      "src/a.ts": "export function same(x: number): number {\n  return x;\n}\n",
      "src/b.ts": "export function same(x: number): number {\n  return x + 1;\n}\n",
    });
    const log = `${tempDir()}/calls.log`;
    const bin = await stubRipwire({ log, atXml: SAME_AT, checkXml: SAME_CHECK });
    await withBinary(bin, async () => {
      const after = await afterIn(root);
      const event = await runEvent(
        after,
        "edit",
        { path: "src/a.ts", newString: "export function same(x: number): number {" },
        "ses_receipt_same",
        "call_receipt_same",
      );

      expect(appendedOf(event)).toBe(`\n${SAME_RECEIPT}`);
      const calls = await callsOf(log);
      expect(calls).toEqual([
        `${root}|${root} --at=src/a.ts:1`,
        `${root}|${root} --edit-check=src/a.ts:same`,
      ]);
      const raw = calls.join("\n");
      expect(raw).not.toContain("--edit-target-file");
      expect(raw).not.toContain("--json");
    });
  });

  test("an --at timeout stops before --edit-check and appends nothing", async () => {
    const root = await rootWith({ "src/helper.ts": HELPER_SOURCE });
    const log = `${tempDir()}/calls.log`;
    const bin = await stubRipwire({ log, checkFixture: contractFixture(), atTimeout: true });
    await withBinary(bin, async () => {
      const after = await afterIn(root);
      const event = await runEvent(
        after,
        "edit",
        { path: "src/helper.ts", newString: HELPER_NEW },
        "ses_receipt_timeout",
        "call_receipt_timeout",
      );

      expectUntouched(event);
      expect(await callsOf(log)).toEqual([`${root}|${root} --at=src/helper.ts:2`]);
    });
  });

  test("an --at exit 1 is silent and skips --edit-check", async () => {
    const root = await rootWith({ "src/helper.ts": HELPER_SOURCE });
    const log = `${tempDir()}/calls.log`;
    const bin = await stubRipwire({ log, checkFixture: contractFixture(), atCode: 1 });
    await withBinary(bin, async () => {
      const after = await afterIn(root);
      const event = await runEvent(
        after,
        "edit",
        { path: "src/helper.ts", newString: HELPER_NEW },
        "ses_receipt_at_fail",
        "call_receipt_at_fail",
      );

      expectUntouched(event);
      expect(await callsOf(log)).toEqual([`${root}|${root} --at=src/helper.ts:2`]);
    });
  });

  test("an --edit-check exit 1 is silent and appends nothing", async () => {
    const root = await rootWith({ "src/helper.ts": HELPER_SOURCE });
    const log = `${tempDir()}/calls.log`;
    const bin = await stubRipwire({
      log,
      checkFixture: ambiguousFixture(),
      checkCode: 1,
    });
    await withBinary(bin, async () => {
      const after = await afterIn(root);
      const event = await runEvent(
        after,
        "edit",
        { path: "src/helper.ts", newString: HELPER_NEW },
        "ses_receipt_check_fail",
        "call_receipt_check_fail",
      );

      expectUntouched(event);
      expect(await callsOf(log)).toEqual([
        `${root}|${root} --at=src/helper.ts:2`,
        `${root}|${root} --edit-check=src/helper.ts:helper`,
      ]);
    });
  });

  test("16 receipts cap the session, the 17th spawns no --at, and a fresh session appends", async () => {
    const root = await rootWith({ "src/helper.ts": HELPER_SOURCE });
    const log = `${tempDir()}/calls.log`;
    const bin = await stubRipwire({ log, checkFixture: contractFixture() });
    await withBinary(bin, async () => {
      const after = await afterIn(root);
      for (let index = 0; index < 16; index += 1) {
        const event = await runEvent(
          after,
          "edit",
          { path: "src/helper.ts", newString: HELPER_NEW },
          "ses_receipt_cap",
          `call_receipt_cap_${index}`,
        );
        expect(appendedOf(event)).toBe(`\n${CONTRACT_RECEIPT}`);
      }
      const before = await callsOf(log);
      expect(before).toHaveLength(32);

      const seventeenth = await runEvent(
        after,
        "edit",
        { path: "src/helper.ts", newString: HELPER_NEW },
        "ses_receipt_cap",
        "call_receipt_cap_16",
      );
      expectUntouched(seventeenth);
      expect(await callsOf(log)).toEqual(before);

      const fresh = await runEvent(
        after,
        "edit",
        { path: "src/helper.ts", newString: HELPER_NEW },
        "ses_receipt_cap_fresh",
        "call_receipt_cap_fresh_0",
      );
      expect(appendedOf(fresh)).toBe(`\n${CONTRACT_RECEIPT}`);
      const afterFresh = await callsOf(log);
      expect(afterFresh).toHaveLength(34);
      expect(afterFresh.slice(32)).toEqual([
        `${root}|${root} --at=src/helper.ts:2`,
        `${root}|${root} --edit-check=src/helper.ts:helper`,
      ]);
    });
  });

  test("non-spectre, nocturna and sicko agents skip", async () => {
    const root = await rootWith({ "src/helper.ts": HELPER_SOURCE });
    const log = `${tempDir()}/calls.log`;
    const bin = await stubRipwire({ log, checkFixture: contractFixture() });
    await withBinary(bin, async () => {
      const after = await afterIn(root);
      const agents = ["build", "nocturna", "sicko"] as const;
      for (const [index, agent] of agents.entries()) {
        const event = await runEvent(
          after,
          "edit",
          { path: "src/helper.ts", newString: HELPER_NEW },
          `ses_receipt_agent_${agent}`,
          `call_receipt_agent_${index}`,
          { agent },
        );
        expectUntouched(event);
      }
      expect(await callsOf(log)).toEqual([]);
    });
  });

  test("codemode skips", async () => {
    const root = await rootWith({ "src/helper.ts": HELPER_SOURCE });
    const log = `${tempDir()}/calls.log`;
    const bin = await stubRipwire({ log, checkFixture: contractFixture() });
    await withBinary(bin, async () => {
      const after = await afterIn(root);
      const event = await runEvent(
        after,
        "edit",
        { path: "src/helper.ts", newString: HELPER_NEW },
        "ses_receipt_codemode",
        "call_receipt_codemode",
        { codemode: true },
      );

      expectUntouched(event);
      expect(await callsOf(log)).toEqual([]);
    });
  });
});
