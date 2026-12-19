import { isAbsolute, relative, resolve } from "node:path";
import { Duration, Effect } from "effect";
import { Process } from "#tools/process";
import { binaryOf } from "./binary";

export type RunStatus = "answered" | "empty" | "partial" | "absent" | "refused";

export interface RunResult {
  status: RunStatus;
  command: string;
  answer: string;
  note?: string;
}

const EMPTY_NOTE =
  "No hits in the indexed tree. That is not proof of absence. Re-issue the text search with a path or include for raw text.";

export const TRUNCATE_BYTES = 32_000;
const HEADER_AT = 8_192;

export interface TruncatedText {
  readonly answer: string;
  readonly bytes: number;
  readonly truncated: boolean;
  readonly totalBytes: number;
}

/**
 * Keep the first `limit` encoded bytes of `text`, backing off over a cut
 * multi-byte sequence so the slice stays valid UTF-8. Only the last character
 * can be cut: the encoder never emits anything else incomplete.
 */
export const truncateUtf8 = (text: string, limit: number = TRUNCATE_BYTES): TruncatedText => {
  const encoded = new TextEncoder().encode(text);
  const totalBytes = encoded.length;
  if (totalBytes <= limit) {
    return { answer: text, bytes: totalBytes, truncated: false, totalBytes };
  }
  let end = Math.max(0, Math.min(limit, totalBytes));
  while (end > 0) {
    let start = end - 1;
    let lead = encoded[start];
    while (start > 0 && lead !== undefined && (lead & 0xc0) === 0x80) {
      start -= 1;
      lead = encoded[start];
    }
    if (lead === undefined) break;
    const width = lead < 0x80 ? 1 : lead < 0xe0 ? 2 : lead < 0xf0 ? 3 : 4;
    if (start + width <= end) break;
    end = start;
  }
  const answer = new TextDecoder().decode(encoded.slice(0, end));
  return { answer, bytes: end, truncated: true, totalBytes };
};

const expandHome = (path: string): string | undefined => {
  if (path !== "~" && !path.startsWith("~/") && !path.startsWith("~\\")) return path;
  const home = Bun.env.HOME ?? Bun.env.USERPROFILE;
  if (home === undefined || home === "") return undefined;
  return path.length === 1 ? home : resolve(home, path.slice(2).replace(/^[/\\]+/, ""));
};

export const scope = (root: string, path?: string): string | undefined => {
  if (path === undefined) return undefined;
  const expanded = expandHome(path);
  if (expanded === undefined) return undefined;
  const base = resolve(root);
  const resolved = isAbsolute(expanded) ? resolve(expanded) : resolve(base, expanded);
  const rel = relative(base, resolved);
  if (
    rel === "" ||
    (!isAbsolute(rel) && rel !== ".." && !rel.startsWith("../") && !rel.startsWith("..\\"))
  ) {
    return resolved;
  }
  return undefined;
};

export const relativeScope = (root: string, path?: string): string | undefined => {
  const resolved = scope(root, path);
  if (resolved === undefined) return undefined;
  return relative(resolve(root), resolved) || undefined;
};

/**
 * Run the argv the policy built, with the binary prepended and `--no-cache`
 * appended when `fresh` is true. `command` is the full argv joined, which is
 * what the answer says ran.
 *
 * A binary that is not there is `absent`. A spawn that cannot start is
 * `absent`. A non-zero exit is `refused` with the stderr in `note`. Empty
 * stdout is `empty`: the tree was read and held nothing, which is not proof
 * of absence. Output past 32,000 characters is truncated with a note. A
 * non-zero `graph_unresolved=` or `unresolved=` in the header is `partial`:
 * the graph left entries unplaced. A timeout is `refused` with no answer.
 */
export const run = Effect.fn("spectre.search.run")(function* (
  root: string,
  argv: readonly string[],
  options?: { fresh?: boolean; timeoutMs?: number },
) {
  const binary = binaryOf();
  const args = [...argv, ...(options?.fresh === true ? ["--no-cache"] : [])];
  const command = (binary === null ? [...argv] : [binary, ...args]).join(" ");
  if (binary === null)
    return {
      status: "absent" as const,
      command,
      answer: "",
      note: "ripwire is not installed: SPECTRE_RIPWIRE is unset and no ripwire is on PATH, so no code index was read.",
    };

  const timeoutMs = options?.timeoutMs ?? 20_000;
  const process = yield* Process;
  const raced = yield* Effect.result(
    process.run({ command: binary, args, cwd: root }).pipe(
      Effect.timeoutOrElse({
        duration: Duration.millis(timeoutMs),
        orElse: () => Effect.succeed(undefined),
      }),
    ),
  );
  if (raced._tag === "Failure")
    return {
      status: "absent" as const,
      command,
      answer: "",
      note: `${binary} could not be started, so no code index was read.`,
    };
  if (raced.success === undefined)
    return {
      status: "refused" as const,
      command,
      answer: "",
      note: `ripwire did not answer within ${timeoutMs}ms.`,
    };

  const { out, err, code } = raced.success;
  if (code !== 0)
    return {
      status: "refused" as const,
      command,
      answer: out.trim(),
      note: err.trim() === "" ? `ripwire exited ${code}.` : err.trim(),
    };

  if (out.trim() === "") return { status: "empty" as const, command, answer: "", note: EMPTY_NOTE };

  const capped = truncateUtf8(out);
  const answer = capped.answer;
  const note = capped.truncated
    ? `Output exceeded ${TRUNCATE_BYTES} bytes and was truncated.`
    : undefined;

  const unresolved = /(?:graph_unresolved|unresolved)\s*=\s*"?(0|[1-9][0-9]*)"?/.exec(
    answer.slice(0, HEADER_AT),
  );
  if (unresolved !== null && unresolved[1] !== "0") {
    const partial = "The call graph left entries unresolved.";
    return {
      status: "partial" as const,
      command,
      answer,
      note: note === undefined ? partial : `${note} ${partial}`,
    };
  }

  return note === undefined
    ? { status: "answered" as const, command, answer }
    : { status: "answered" as const, command, answer, note };
});
