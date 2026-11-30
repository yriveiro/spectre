import type { SessionMessageInfo } from "@opencode/client";
import { activeMessages, formatTokens } from "../render.ts";

export { formatTokens };

export type SavingsOutcome = "saved" | "escalated" | "pass-through";

export type SavingsHit = {
  readonly id: string;
  readonly target: string;
  readonly raw: number;
  readonly served: number;
  readonly saved: number;
  readonly outcome: SavingsOutcome;
  readonly detail: string;
};

export type ToolSavings = {
  readonly id: string;
  readonly label: string;
  readonly hits: number;
  readonly summarized: number;
  readonly escalated: number;
  readonly raw: number;
  readonly served: number;
  readonly saved: number;
  readonly events: ReadonlyArray<SavingsHit>;
};

export type SavingsReport = {
  readonly tools: ReadonlyArray<ToolSavings>;
  readonly activeTools: number;
  readonly totals: {
    readonly hits: number;
    readonly summarized: number;
    readonly escalated: number;
    readonly raw: number;
    readonly served: number;
    readonly saved: number;
  };
};

type AssistantMessage = Extract<SessionMessageInfo, { readonly type: "assistant" }>;
type ToolPart = Extract<AssistantMessage["content"][number], { readonly type: "tool" }>;
type PathState = "summarized" | "unlocked";

const SEEDED_TOOLS: ReadonlyArray<{ readonly id: string; readonly label: string }> = [
  { id: "read-shunt", label: "read shunt" },
  { id: "spectre_search", label: "spectre_search" },
  { id: "biome", label: "biome" },
  { id: "python", label: "python" },
];

const SEED_ORDER = new Map(SEEDED_TOOLS.map((one, index) => [one.id, index]));

const encoder = new TextEncoder();

const bytesToTokens = (bytes: number): number => Math.max(0, Math.round(bytes / 4));

const textBytes = (text: string): number => encoder.encode(text).byteLength;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const stringOf = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;

const finiteOf = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

const normalizePath = (value: string): string => value.replace(/^\.\//, "");

const textOf = (state: {
  readonly content: ReadonlyArray<{ readonly type: string; readonly text?: string }>;
}): string => state.content.map((one) => (one.type === "text" ? (one.text ?? "") : "")).join("");

const tryParseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const parseLeadingJson = (text: string): unknown => {
  const trimmed = text.trim();
  const closing = trimmed.startsWith("[") ? "]" : trimmed.startsWith("{") ? "}" : undefined;
  if (closing === undefined) return undefined;
  const direct = tryParseJson(trimmed);
  if (direct !== undefined) return direct;
  const cuts = [trimmed.indexOf("\nWarnings:"), trimmed.indexOf("\nLogs:")].filter((at) => at >= 0);
  if (cuts.length === 0) return undefined;
  const candidate = trimmed.slice(0, Math.min(...cuts)).trim();
  return candidate.endsWith(closing) ? tryParseJson(candidate) : undefined;
};

const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  return kb < 1024 ? `${kb.toFixed(1)} KB` : `${(kb / 1024).toFixed(1)} MB`;
};

export const savingsPercent = (raw: number, saved: number): number => {
  if (raw <= 0 || saved <= 0) return 0;
  return Math.min(100, Math.round((saved / raw) * 100));
};

export const formatSavingsPercent = (hits: number, raw: number, saved: number): string => {
  if (hits === 0) return "—";
  const pct = savingsPercent(raw, saved);
  return pct > 0 ? `-${pct}%` : "0%";
};

type Accumulator = {
  readonly id: string;
  readonly label: string;
  hits: number;
  summarized: number;
  escalated: number;
  raw: number;
  served: number;
  saved: number;
  events: Array<SavingsHit>;
};

const createBucket = (id: string, label: string): Accumulator => ({
  id,
  label,
  hits: 0,
  summarized: 0,
  escalated: 0,
  raw: 0,
  served: 0,
  saved: 0,
  events: [],
});

const recordHit = (
  buckets: Map<string, Accumulator>,
  id: string,
  label: string,
  hit: SavingsHit,
): void => {
  const bucket = buckets.get(id) ?? createBucket(id, label);
  bucket.hits += 1;
  if (hit.outcome === "saved") bucket.summarized += 1;
  if (hit.outcome === "escalated") bucket.escalated += 1;
  bucket.raw += hit.raw;
  bucket.served += hit.served;
  bucket.saved += hit.saved;
  bucket.events.push(hit);
  buckets.set(id, bucket);
};

const readShuntMeta = (
  metadata: Record<string, unknown> | undefined,
): { readonly bytesRaw: number; readonly bytesServed: number } | undefined => {
  if (!isRecord(metadata)) return undefined;
  const shunt = metadata.spectreShunt;
  if (!isRecord(shunt)) return undefined;
  const bytesRaw = finiteOf(shunt.bytesRaw);
  const bytesServed = finiteOf(shunt.bytesServed);
  if (bytesRaw === undefined || bytesServed === undefined) return undefined;
  return { bytesRaw, bytesServed };
};

const recordMutatePath = (part: ToolPart, pathStates: Map<string, PathState>): void => {
  if (part.state.status !== "completed") return;
  const input = isRecord(part.state.input) ? part.state.input : undefined;
  const path = stringOf(input?.path);
  if (path !== undefined) pathStates.set(normalizePath(path), "unlocked");
};

const recordReadPart = (
  part: ToolPart,
  buckets: Map<string, Accumulator>,
  pathStates: Map<string, PathState>,
): void => {
  if (part.state.status !== "completed") return;
  const input = isRecord(part.state.input) ? part.state.input : {};
  const rawPath = stringOf(input.path) ?? "(read)";
  const key = normalizePath(rawPath);
  const meta = readShuntMeta(part.state.metadata);
  if (meta !== undefined) {
    pathStates.set(key, "summarized");
    const raw = bytesToTokens(meta.bytesRaw);
    const served = bytesToTokens(meta.bytesServed);
    const saved = Math.max(0, raw - served);
    const savedBytes = Math.max(0, meta.bytesRaw - meta.bytesServed);
    recordHit(buckets, "read-shunt", "read shunt", {
      id: part.id,
      target: rawPath,
      raw,
      served,
      saved,
      outcome: saved > 0 ? "saved" : "pass-through",
      detail: `summarized · ${formatBytes(savedBytes)} saved (${formatSavingsPercent(1, raw, saved)})`,
    });
    return;
  }

  const sliced = input.offset !== undefined || input.limit !== undefined;
  if (!sliced && pathStates.get(key) === "summarized") {
    pathStates.set(key, "unlocked");
    const bytes = textBytes(textOf(part.state));
    const tokens = bytesToTokens(bytes);
    recordHit(buckets, "read-shunt", "read shunt", {
      id: part.id,
      target: rawPath,
      raw: tokens,
      served: tokens,
      saved: 0,
      outcome: "escalated",
      detail: `escalated (full read · ${formatBytes(bytes)})`,
    });
  }
};

const xmlAttrNumber = (head: string, name: string): number | undefined => {
  const match = new RegExp(`\\b${name}="(\\d+)"`).exec(head);
  return match?.[1] === undefined ? undefined : Number(match[1]);
};

const recordSearchPart = (part: ToolPart, buckets: Map<string, Accumulator>): void => {
  if (part.state.status !== "completed") return;
  const input = isRecord(part.state.input) ? part.state.input : {};
  const text = textOf(part.state);
  const head = text.slice(0, 1200);
  const estTokens = xmlAttrNumber(head, "est_tokens");
  const withheldBytes = xmlAttrNumber(head, "withheld_bytes") ?? 0;
  const served = estTokens ?? bytesToTokens(textBytes(text));
  const saved = bytesToTokens(withheldBytes);
  const raw = served + saved;
  const target =
    stringOf(input.query) ?? stringOf(input.pattern) ?? stringOf(input.expand) ?? "(search)";
  const rerouted = text.startsWith("[spectre_search]");
  const outcome: SavingsOutcome = saved > 0 ? "saved" : "pass-through";
  const note =
    saved > 0
      ? `${rerouted ? "rerouted · " : ""}${formatBytes(withheldBytes)} withheld (${formatSavingsPercent(1, raw, saved)})`
      : rerouted
        ? "rerouted code search · full page served"
        : "indexed search · full page served";
  recordHit(buckets, "spectre_search", "spectre_search", {
    id: part.id,
    target,
    raw,
    served,
    saved,
    outcome,
    detail: note,
  });
};

const groupFromToolName = (toolName: string): { readonly id: string; readonly label: string } => {
  const normalized = toolName.replaceAll(".", "_");
  if (normalized.startsWith("biome_")) return { id: "biome", label: "biome" };
  if (normalized.startsWith("python_")) return { id: "python", label: "python" };
  const prefix = normalized.split("_")[0];
  if (prefix !== undefined && prefix.length > 0 && normalized.includes("_")) {
    return { id: prefix, label: prefix };
  }
  return { id: normalized, label: normalized };
};

const savingsFromPayload = (
  payload: Record<string, unknown>,
  fallbackBytes: number,
): { readonly raw: number; readonly served: number; readonly saved: number } | undefined => {
  const savedTokens = finiteOf(payload.saved_tokens);
  if (savedTokens === undefined) return undefined;
  const saved = Math.max(0, Math.round(savedTokens));
  const pct = finiteOf(payload.savings_percent);
  if (pct !== undefined && pct > 0 && pct < 100 && saved > 0) {
    const raw = Math.max(saved, Math.round(saved / (pct / 100)));
    return { raw, served: Math.max(0, raw - saved), saved };
  }
  const outputText = stringOf(payload.output);
  const served = bytesToTokens(outputText === undefined ? fallbackBytes : textBytes(outputText));
  return { raw: served + saved, served, saved };
};

const targetOfInput = (toolName: string, input: Record<string, unknown> | undefined): string => {
  if (input !== undefined) {
    const paths = input.paths;
    if (Array.isArray(paths) && paths.length > 0 && typeof paths[0] === "string") {
      return paths.length === 1 ? paths[0] : `${paths[0]} (+${paths.length - 1})`;
    }
    const path = stringOf(input.path);
    if (path !== undefined) return path;
  }
  return toolName;
};

const detailOfMeasured = (
  toolName: string,
  measured: { readonly raw: number; readonly saved: number },
): string =>
  measured.saved > 0
    ? `${toolName} · ${formatTokens(measured.saved)} saved (${formatSavingsPercent(1, measured.raw, measured.saved)})`
    : `${toolName} · no reduction`;

const recordMeasuredCall = (
  buckets: Map<string, Accumulator>,
  id: string,
  toolName: string,
  input: Record<string, unknown> | undefined,
  measured: { readonly raw: number; readonly served: number; readonly saved: number },
): void => {
  const group = groupFromToolName(toolName);
  recordHit(buckets, group.id, group.label, {
    id,
    target: targetOfInput(toolName, input),
    raw: measured.raw,
    served: measured.served,
    saved: measured.saved,
    outcome: measured.saved > 0 ? "saved" : "pass-through",
    detail: detailOfMeasured(toolName, measured),
  });
};

const recordDirectSavingsTool = (part: ToolPart, buckets: Map<string, Accumulator>): void => {
  if (part.state.status !== "completed") return;
  const text = textOf(part.state);
  const parsed = parseLeadingJson(text);
  if (!isRecord(parsed)) return;
  const measured = savingsFromPayload(parsed, textBytes(text));
  if (measured === undefined) return;
  const input = isRecord(part.state.input) ? part.state.input : undefined;
  recordMeasuredCall(buckets, part.id, part.name, input, measured);
};

const collectNestedPayloads = (
  value: unknown,
  found: Array<Record<string, unknown>>,
): ReadonlyArray<Record<string, unknown>> => {
  if (Array.isArray(value)) {
    for (const item of value) collectNestedPayloads(item, found);
    return found;
  }
  if (!isRecord(value)) return found;
  if (finiteOf(value.saved_tokens) !== undefined) {
    found.push(value);
    return found;
  }
  for (const child of Object.values(value)) collectNestedPayloads(child, found);
  return found;
};

type ExecuteCall = {
  readonly tool: string;
  readonly input: Record<string, unknown> | undefined;
};

const executeCallsOf = (value: unknown): ReadonlyArray<ExecuteCall> => {
  if (!Array.isArray(value)) return [];
  return value.flatMap((one) => {
    if (!isRecord(one) || typeof one.tool !== "string") return [];
    return [{ tool: one.tool, input: isRecord(one.input) ? one.input : undefined }];
  });
};

const resolveExecuteCall = (
  calls: ReadonlyArray<ExecuteCall>,
  payloadCount: number,
  index: number,
): ExecuteCall => {
  if (calls.length === 1 && calls[0] !== undefined) return calls[0];
  const groups = new Set(calls.map((one) => groupFromToolName(one.tool).id));
  if (groups.size === 1) return calls[index] ?? calls[0] ?? { tool: "execute", input: undefined };
  if (payloadCount === calls.length && calls[index] !== undefined) return calls[index];
  return { tool: "execute", input: undefined };
};

const recordExecutePart = (part: ToolPart, buckets: Map<string, Accumulator>): void => {
  if (part.state.status !== "completed") return;
  const calls = executeCallsOf(part.state.metadata?.toolCalls);
  if (calls.length === 0) return;

  const text = textOf(part.state);
  const parsed = parseLeadingJson(text);
  if (parsed === undefined) return;
  const payloads = collectNestedPayloads(parsed, []);
  const fallbackBytes = textBytes(text);

  for (const [index, payload] of payloads.entries()) {
    const measured = savingsFromPayload(payload, fallbackBytes);
    if (measured === undefined) continue;
    const call = resolveExecuteCall(calls, payloads.length, index);
    recordMeasuredCall(buckets, `${part.id}:${index}`, call.tool, call.input, measured);
  }
};

const isReroutedSearch = (part: ToolPart): boolean =>
  part.state.status === "completed" && textOf(part.state).startsWith("[spectre_search]");

const recordPart = (
  part: ToolPart,
  buckets: Map<string, Accumulator>,
  pathStates: Map<string, PathState>,
): void => {
  if (part.name === "edit" || part.name === "write") {
    recordMutatePath(part, pathStates);
    return;
  }
  if (part.name === "read") {
    recordReadPart(part, buckets, pathStates);
    return;
  }
  if (part.name === "spectre_search" || isReroutedSearch(part)) {
    recordSearchPart(part, buckets);
    return;
  }
  if (part.name === "execute") {
    recordExecutePart(part, buckets);
    return;
  }
  recordDirectSavingsTool(part, buckets);
};

const compareTools = (a: ToolSavings, b: ToolSavings): number => {
  const aActive = a.hits > 0 ? 1 : 0;
  const bActive = b.hits > 0 ? 1 : 0;
  if (aActive !== bActive) return bActive - aActive;
  if (aActive === 1) {
    return b.saved - a.saved || b.hits - a.hits || a.label.localeCompare(b.label);
  }
  const aSeed = SEED_ORDER.get(a.id) ?? Number.MAX_SAFE_INTEGER;
  const bSeed = SEED_ORDER.get(b.id) ?? Number.MAX_SAFE_INTEGER;
  return aSeed - bSeed || a.label.localeCompare(b.label);
};

const sumTotals = (tools: ReadonlyArray<ToolSavings>): SavingsReport["totals"] =>
  tools.reduce(
    (sum, one) => ({
      hits: sum.hits + one.hits,
      summarized: sum.summarized + one.summarized,
      escalated: sum.escalated + one.escalated,
      raw: sum.raw + one.raw,
      served: sum.served + one.served,
      saved: sum.saved + one.saved,
    }),
    { hits: 0, summarized: 0, escalated: 0, raw: 0, served: 0, saved: 0 },
  );

export const savingsUsage = (
  messages: ReadonlyArray<SessionMessageInfo>,
  boundary?: string,
): SavingsReport => {
  const buckets = new Map<string, Accumulator>(
    SEEDED_TOOLS.map((one) => [one.id, createBucket(one.id, one.label)]),
  );
  const pathStates = new Map<string, PathState>();

  for (const message of activeMessages(messages, boundary)) {
    if (message.type !== "assistant") continue;
    for (const part of message.content) {
      if (part.type === "tool") recordPart(part, buckets, pathStates);
    }
  }

  const tools = [...buckets.values()].sort(compareTools);
  return {
    tools,
    activeTools: tools.filter((one) => one.hits > 0).length,
    totals: sumTotals(tools),
  };
};
