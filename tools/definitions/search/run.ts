import { isAbsolute, relative, resolve } from "node:path";
import { binaryOf } from "./binary";

/**
 * The process runner behind `spectre_search`. It spawns the ripwire binary
 * the probe resolved, never a shell, and reads the answer back as data.
 */

export type RunStatus = "answered" | "empty" | "partial" | "absent" | "refused";

export interface RunResult {
  status: RunStatus;
  command: string;
  answer: string;
  note?: string;
}

const EMPTY_NOTE =
  "No hits in the indexed tree. That is not proof of absence. Re-issue the text search with a path or include for raw text.";

const TRUNCATE_BYTES = 32_000;
const HEADER_AT = 8_192;

const expandHome = (path: string): string | undefined => {
  if (path !== "~" && !path.startsWith("~/") && !path.startsWith("~\\")) return path;
  const home = Bun.env.HOME ?? Bun.env.USERPROFILE;
  if (home === undefined || home === "") return undefined;
  return path.length === 1 ? home : resolve(home, path.slice(2).replace(/^[/\\]+/, ""));
};

/**
 * Resolve `path` against `root` for the spawn. `undefined` means no path was
 * given or the path escapes the root; the caller branches on the path first.
 */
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

/**
 * Run the argv the policy built, with the binary prepended and `--no-cache`
 * appended when `fresh` is true. `command` is the full argv joined, which is
 * what the answer says ran.
 *
 * A binary that is not there is `absent`. A non-zero exit is `refused` with
 * the stderr in `note`. Empty stdout is `empty`: the tree was read and held
 * nothing, which is not proof of absence. Output past 32,000 characters is
 * truncated with a note. A non-zero `graph_unresolved=` or `unresolved=` in
 * the header is `partial`: the graph left entries unplaced.
 */
export const run = (
  root: string,
  argv: readonly string[],
  options?: { fresh?: boolean; timeoutMs?: number },
): Promise<RunResult> => {
  const binary = binaryOf();
  const args = [...argv, ...(options?.fresh === true ? ["--no-cache"] : [])];
  const command = (binary === null ? [...argv] : [binary, ...args]).join(" ");
  if (binary === null)
    return Promise.resolve({
      status: "absent",
      command,
      answer: "",
      note: "ripwire is not installed: SPECTRE_RIPWIRE is unset and no ripwire is on PATH, so no code index was read.",
    });

  const runSpawn = async (): Promise<RunResult> => {
    const timeoutMs = options?.timeoutMs ?? 20_000;
    const signal = AbortSignal.timeout(timeoutMs);
    let out: string;
    let err: string;
    let code: number;
    try {
      const proc = Bun.spawn([binary, ...args], {
        cwd: root,
        stdout: "pipe",
        stderr: "pipe",
        signal,
      });
      [out, err, code] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ]);
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError")
        return {
          status: "refused",
          command,
          answer: "",
          note: `ripwire did not answer within ${timeoutMs}ms.`,
        };
      return {
        status: "absent",
        command,
        answer: "",
        note: `${binary} could not be started, so no code index was read.`,
      };
    }

    if (signal.aborted)
      return {
        status: "refused",
        command,
        answer: out.trim(),
        note: `ripwire did not answer within ${timeoutMs}ms.`,
      };

    if (code !== 0)
      return {
        status: "refused",
        command,
        answer: out.trim(),
        note: err.trim() === "" ? `ripwire exited ${code}.` : err.trim(),
      };

    if (out.trim() === "") return { status: "empty", command, answer: "", note: EMPTY_NOTE };

    let answer = out;
    let note: string | undefined;
    const encoded = new TextEncoder().encode(answer);
    if (encoded.length > TRUNCATE_BYTES) {
      // Back off over a cut multi-byte sequence so the slice stays valid
      // UTF-8. Only the last character can be cut: the encoder never emits
      // anything else incomplete.
      let end = TRUNCATE_BYTES;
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
      answer = new TextDecoder().decode(encoded.slice(0, end));
      note = `Output exceeded ${TRUNCATE_BYTES} bytes and was truncated.`;
    }

    const unresolved = /(?:graph_unresolved|unresolved)\s*=\s*"?(0|[1-9][0-9]*)"?/.exec(
      answer.slice(0, HEADER_AT),
    );
    if (unresolved !== null && unresolved[1] !== "0") {
      const partial = "The call graph left entries unresolved.";
      return {
        status: "partial",
        command,
        answer,
        note: note === undefined ? partial : `${note} ${partial}`,
      };
    }

    return note === undefined
      ? { status: "answered", command, answer }
      : { status: "answered", command, answer, note };
  };

  return runSpawn();
};
