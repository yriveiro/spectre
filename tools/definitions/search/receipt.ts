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

export const lineOfPatch = (patch: string, newString: string): number | undefined => {
  const firstLine = newString
    .replaceAll("\r\n", "\n")
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line !== "");
  let newLine = 0;
  let firstAdded: number | undefined;
  let matching: number | undefined;
  for (const raw of patch.split("\n")) {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    const header = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (header !== null) {
      newLine = Number(header[1]);
      continue;
    }
    if (line.startsWith("+++")) continue;
    if (line.startsWith("+")) {
      if (firstAdded === undefined) firstAdded = newLine;
      if (matching === undefined && firstLine !== undefined && line.slice(1).trim() === firstLine) {
        matching = newLine;
      }
      newLine += 1;
      continue;
    }
    if (line.startsWith("-") || line.startsWith("\\")) continue;
    if (line.startsWith(" ")) newLine += 1;
  }
  return matching ?? firstAdded;
};

const patchOfFile = (metadata: unknown, relPath: string): string | undefined => {
  if (typeof metadata !== "object" || metadata === null || !("files" in metadata)) return undefined;
  const entries: ReadonlyArray<unknown> = Array.isArray(metadata.files) ? metadata.files : [];
  for (const item of entries) {
    if (typeof item !== "object" || item === null || !("patch" in item)) continue;
    if (typeof item.patch !== "string") continue;
    if ("file" in item && typeof item.file === "string") {
      if (item.file !== relPath && !item.file.endsWith(`/${relPath}`)) continue;
    }
    return item.patch;
  }
  return undefined;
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
    const relPath = relative(root, resolved);
    const metadata = "metadata" in event.result ? event.result.metadata : undefined;
    const patch = patchOfFile(metadata, relPath);
    const patchLine = patch === undefined ? undefined : lineOfPatch(patch, input.newString);
    const lineNumber = patchLine ?? lineOfNewString(text, input.newString);
    if (lineNumber === undefined) return;
    const health = yield* probeWith(ctx);
    if (health.kind !== "ready") return;
    const latest = memoryOf(ctx, event.sessionID);
    const used = latest.receipts ?? 0;
    if (used >= MAX_RECEIPTS) return;
    remember(ctx, event.sessionID, { ...latest, receipts: used + 1 });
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
