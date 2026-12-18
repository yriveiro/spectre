import { relative } from "node:path";
import type { Plugin, Tool } from "@opencode/plugin/effect";
import { Duration, Effect, Option, Schema } from "effect";
import { Process } from "#tools/process";
import { isShuntAgent, type ToolAfter } from "./apply";
import { probeWith } from "./probe";
import { sessionScopeOf } from "./root";
import { scope } from "./run";
import { codePath, isControlPlanePath } from "./signals";
import { memoryOf, remember } from "./state";
import { parseAt, receiptLine } from "./wire";

export const MAX_RECEIPTS = 16;
const PROBE_TIMEOUT_MS = 2_000;

export const EditReceiptInput = Schema.Struct({
  path: Schema.String,
  newString: Schema.String,
});

const decodeEditReceipt = Schema.decodeUnknownOption(EditReceiptInput);

export const lineOfNewString = (text: string, newString: string): number | undefined => {
  if (newString === "") return undefined;
  const direct = text.indexOf(newString);
  if (direct !== -1) return lineAt(text, direct);
  const normalizedText = text.replaceAll("\r\n", "\n");
  const normalizedNew = newString.replaceAll("\r\n", "\n");
  const normalized = normalizedText.indexOf(normalizedNew);
  if (normalized !== -1) return lineAt(normalizedText, normalized);
  const firstLine = normalizedNew
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line !== "");
  if (firstLine === undefined) return undefined;
  const lines = normalizedText.split("\n");
  const index = lines.findIndex((line) => line.trim() === firstLine);
  return index === -1 ? undefined : index + 1;
};

const lineAt = (text: string, index: number): number => text.slice(0, index).split("\n").length;

const readText = (resolved: string): Effect.Effect<string | undefined> =>
  Effect.tryPromise({ try: () => Bun.file(resolved).text(), catch: (cause) => cause }).pipe(
    Effect.result,
    Effect.map((outcome) => (outcome._tag === "Success" ? outcome.success : undefined)),
  );

const runProbe = (
  binary: string,
  root: string,
  arg: string,
): Effect.Effect<string | undefined, never, Process> =>
  Effect.gen(function* () {
    const process = yield* Process;
    const raced = yield* Effect.result(
      process
        .run({ command: binary, args: [root, arg], cwd: root, env: { ...Bun.env, PWD: root } })
        .pipe(
          Effect.timeoutOrElse({
            duration: Duration.millis(PROBE_TIMEOUT_MS),
            orElse: () => Effect.succeed(undefined),
          }),
        ),
    );
    if (raced._tag === "Failure") return undefined;
    const result = raced.success;
    if (result === undefined || result.code !== 0) return undefined;
    return result.out;
  });

const appendReceipt = (result: Tool.Result, line: string): void => {
  const suffix = `\n${line}`;
  const content = result.content;
  if (Array.isArray(content)) {
    Object.assign(result, { content: [...content, { type: "text" as const, text: suffix }] });
  } else if (typeof content === "string") {
    Object.assign(result, { content: `${content}${suffix}` });
  } else if (typeof result.output === "string") {
    Object.assign(result, {
      content: [{ type: "text" as const, text: `${result.output}${suffix}` }],
    });
  }
  if (typeof result.output === "string") {
    Object.assign(result, { output: `${result.output}${suffix}` });
  }
};

export const receiptAfter = (
  ctx: Plugin.Context,
  event: ToolAfter,
): Effect.Effect<void, never, Process> =>
  Effect.gen(function* () {
    if (event.status !== "completed") return;
    if (event.tool !== "edit") return;
    if (event.codemode === true) return;
    if (!isShuntAgent(event.agent)) return;
    const input = Option.getOrUndefined(decodeEditReceipt(event.input));
    if (input === undefined) return;
    if (input.newString.trim() === "") return;
    if (!codePath(input.path)) return;
    const sessionScope = yield* sessionScopeOf(ctx, event.sessionID);
    const root = sessionScope.directory;
    const resolved = scope(root, input.path);
    if (resolved === undefined) return;
    if (isControlPlanePath(input.path, resolved, root)) return;
    if ((memoryOf(ctx, event.sessionID).receipts ?? 0) >= MAX_RECEIPTS) return;
    const text = yield* readText(resolved);
    if (text === undefined) return;
    const lineNumber = lineOfNewString(text, input.newString);
    if (lineNumber === undefined) return;
    const health = yield* probeWith(ctx);
    if (health.kind !== "ready") return;
    const latest = memoryOf(ctx, event.sessionID);
    const used = latest.receipts ?? 0;
    if (used >= MAX_RECEIPTS) return;
    remember(ctx, event.sessionID, { ...latest, receipts: used + 1 });
    const relPath = relative(root, resolved);
    const at = yield* runProbe(health.binary, root, `--at=${relPath}:${lineNumber}`);
    if (at === undefined) return;
    const target = parseAt(at);
    if (target === undefined) return;
    const checked = yield* runProbe(health.binary, root, `--edit-check=${target.p}:${target.sym}`);
    if (checked === undefined) return;
    const line = receiptLine(checked);
    if (line === undefined) return;
    appendReceipt(event.result, line);
  }).pipe(Effect.catchCause(() => Effect.void));
