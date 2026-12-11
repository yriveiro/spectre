import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Fields, FileOutput, Finding } from "./fields";
import { resolveRepo } from "./repo";
import { answered, type Spawn, spawn, why } from "./spawn";

const SESSION = /\bses_[A-Za-z0-9]+/g;
const POSIX_HOME = /(^|[\s"'`(<])(?:\/Users|\/home)\/[^/\s"'`<>]+(?:\/[^\s"'`<>]*)?/g;
const WINDOWS_HOME = /\b[A-Za-z]:\\Users\\[^\s"'`<>]+/g;

/** Session IDs and absolute home paths stay local; a public issue carries neither. */
export const sanitize = (text: string): string =>
  text
    .replace(SESSION, "ses_…")
    .replace(POSIX_HOME, "$1[REDACTED_PATH]")
    .replace(WINDOWS_HOME, "[REDACTED_PATH]");

export const fingerprint = (key: string): string =>
  new Bun.CryptoHasher("sha256").update(key.trim().toLowerCase()).digest("hex").slice(0, 16);

const MARKER = /<!--\s*nocturna-key:\s*([0-9a-f]{16})\s*-->/g;

export const LABELS = [
  {
    name: "nocturna",
    color: "6f42c1",
    description: "Finding from the rolling Nocturna session audit.",
  },
  {
    name: "severity:high",
    color: "b60205",
    description: "A rule is dropped, the host contract is wrong, or measured repeated waste.",
  },
  {
    name: "severity:medium",
    color: "fbca04",
    description: "Recurring waste with a concrete fix.",
  },
] as const;

const TITLE_MAX = 72;

export const titleFor = (finding: Finding): string => {
  const prefix = "[nocturna] ";
  const body = finding.title.replace(/^\[nocturna\]\s*/i, "").trim();
  const clean = sanitize(body === "" ? "Untitled finding" : body);
  const room = TITLE_MAX - prefix.length;
  return `${prefix}${clean.length > room ? `${clean.slice(0, room - 1).trimEnd()}…` : clean}`;
};

export const labelsFor = (finding: Finding): ReadonlyArray<string> => [
  "nocturna",
  `severity:${finding.severity}`,
];

const section = (heading: string, text: string): string => `## ${heading}\n\n${sanitize(text)}\n`;

export const bodyFor = (finding: Finding, hash: string, runAt: string): string => {
  const evidence = (finding.evidence ?? [])
    .filter((line) => line.trim() !== "")
    .map((line) => `- ${sanitize(line.trim())}`)
    .join("\n");
  return [
    section("Symptom", finding.symptom),
    section("Root cause", finding.rootCause),
    section("Proposed fix", finding.fix),
    ...(evidence === "" ? [] : [`## Evidence\n\n${evidence}\n`]),
    `---\n<sub>Filed by the Nocturna audit automation on ${runAt}.</sub>\n`,
    `<!-- nocturna-key: ${hash} -->\n`,
  ].join("\n");
};

type Created = { readonly key: string; readonly number: number; readonly url: string };
type Skipped = {
  readonly key: string;
  readonly reason: "exists-open" | "exists-closed" | "duplicate" | "cap";
};
type Rendered = {
  readonly key: string;
  readonly title: string;
  readonly labels: ReadonlyArray<string>;
  readonly body: string;
};
type Existing = Map<string, { readonly state: string }>;

const ensureLabels = async (cwd: string, repo: string, run: Spawn): Promise<string | undefined> => {
  const listed = await run(cwd, "gh", [
    "label",
    "list",
    "--repo",
    repo,
    "--limit",
    "500",
    "--json",
    "name",
  ]);
  if (!answered(listed)) return `\`gh label list\` failed: ${why(listed)}`;

  let rows: unknown;
  try {
    rows = JSON.parse(listed.out);
  } catch {
    return "`gh label list` returned output that is not JSON";
  }
  if (!Array.isArray(rows)) return "`gh label list` returned JSON that is not a list";

  const names = new Set(
    rows.flatMap((row) => {
      if (row === null || typeof row !== "object" || !("name" in row)) return [];
      return typeof row.name === "string" ? [row.name] : [];
    }),
  );

  for (const label of LABELS) {
    if (names.has(label.name)) continue;
    const made = await run(cwd, "gh", [
      "label",
      "create",
      label.name,
      "--repo",
      repo,
      "--color",
      label.color,
      "--description",
      label.description,
    ]);
    if (!answered(made)) {
      if (/already[_ ]exists/i.test(made.err)) continue;
      return `\`gh label create ${label.name}\` failed: ${why(made)}`;
    }
  }

  return undefined;
};

const parseExisting = (rows: unknown): Existing | string => {
  if (!Array.isArray(rows)) return "`gh issue list` returned JSON that is not a list";

  const found: Existing = new Map();
  for (const row of rows) {
    if (row === null || typeof row !== "object") continue;
    if (typeof row.body !== "string") continue;
    const state = typeof row.state === "string" ? row.state : "";
    for (const match of row.body.matchAll(MARKER)) {
      const hash = match[1];
      if (hash !== undefined) found.set(hash, { state });
    }
  }
  return found;
};

const listExisting = async (cwd: string, repo: string, run: Spawn): Promise<Existing | string> => {
  const listed = await run(cwd, "gh", [
    "issue",
    "list",
    "--repo",
    repo,
    "--state",
    "all",
    "--label",
    "nocturna",
    "--limit",
    "500",
    "--json",
    "state,body",
  ]);
  if (!answered(listed)) return `\`gh issue list\` failed: ${why(listed)}`;

  try {
    return parseExisting(JSON.parse(listed.out));
  } catch {
    return "`gh issue list` returned output that is not JSON";
  }
};

export const MAX_ISSUES = 5;

const artifactRoot = (home: string | undefined): string | undefined => {
  const base = home ?? Bun.env.HOME ?? Bun.env.USERPROFILE;
  if (base === undefined || base === "") return undefined;
  return join(base, ".local", "share", "spectre", "nocturna", "findings");
};

const writeArtifact = async (
  repo: string,
  cwd: string,
  runAt: string,
  findings: ReadonlyArray<Finding>,
  home: string | undefined,
): Promise<{ readonly artifact?: string; readonly problems?: string }> => {
  const directory = artifactRoot(home);
  if (directory === undefined)
    return { problems: "HOME is not set, so the Nocturna findings artifact was not written." };

  try {
    await mkdir(directory, { recursive: true });
    const artifact = join(directory, `${runAt.replaceAll(":", "-")}.json`);
    await Bun.write(artifact, JSON.stringify({ repo, cwd, runAt, findings }, null, 2));
    return { artifact };
  } catch (cause) {
    return {
      problems: `The Nocturna findings artifact was not written: ${
        cause instanceof Error ? cause.message : String(cause)
      }`,
    };
  }
};

const createOne = async (
  cwd: string,
  repo: string,
  finding: Finding,
  hash: string,
  runAt: string,
  action: "file" | "dry-run",
  run: Spawn,
): Promise<
  | { readonly kind: "created"; readonly value: Created }
  | { readonly kind: "rendered"; readonly value: Rendered }
  | { readonly kind: "failed"; readonly problems: string }
> => {
  const title = titleFor(finding);
  const labels = labelsFor(finding);
  const body = bodyFor(finding, hash, runAt);

  if (action === "dry-run")
    return { kind: "rendered", value: { key: finding.key, title, labels, body } };

  const made = await run(cwd, "gh", [
    "issue",
    "create",
    "--repo",
    repo,
    "--title",
    title,
    "--body",
    body,
    ...labels.flatMap((label) => ["--label", label]),
  ]);
  if (!answered(made))
    return {
      kind: "failed",
      problems: `\`gh issue create\` failed for ${finding.key}: ${why(made)}`,
    };

  const url = made.out.match(/https:\/\/\S+/)?.[0];
  const number = url?.match(/\/issues\/(\d+)/)?.[1];
  if (url === undefined || number === undefined)
    return {
      kind: "failed",
      problems: `\`gh issue create\` reported success without an issue URL for ${finding.key}`,
    };

  return { kind: "created", value: { key: finding.key, number: Number(number), url } };
};

const prior = (existing: Existing, hash: string): Skipped["reason"] | undefined => {
  const found = existing.get(hash);
  if (found === undefined) return undefined;
  return found.state === "CLOSED" ? "exists-closed" : "exists-open";
};

export type Options = {
  readonly home?: string;
  readonly now?: Date;
};

export type Filed =
  | { readonly ok: true; readonly output: FileOutput }
  | { readonly ok: false; readonly problems: string };

const failure = (problems: string, created: ReadonlyArray<Created>): Filed => {
  const urls = created.map((one) => one.url).join(", ");
  return {
    ok: false,
    problems: `${problems}${urls === "" ? "" : ` Created before the failure: ${urls}.`}`,
  };
};

export const fileIssues = async (
  cwd: string,
  input: Fields,
  run: Spawn = spawn,
  options: Options = {},
): Promise<Filed> => {
  const runAt = (options.now ?? new Date()).toISOString();
  const action: "file" | "dry-run" = input.action === "dry-run" ? "dry-run" : "file";
  const findings = input.issues ?? [];
  if (findings.length === 0) {
    return { ok: false, problems: `\`${action}\` needs at least one finding` };
  }

  const repo = await resolveRepo(cwd, input.repo, run);
  if (!repo.ok) return { ok: false, problems: repo.problems };

  const unlabeled = action === "dry-run" ? undefined : await ensureLabels(cwd, repo.repo, run);
  if (unlabeled !== undefined) return { ok: false, problems: unlabeled };

  const existing = await listExisting(cwd, repo.repo, run);
  if (typeof existing === "string") return { ok: false, problems: existing };

  const artifact = await writeArtifact(repo.repo, cwd, runAt, findings, options.home);

  const created: Created[] = [];
  const skipped: Skipped[] = [];
  const rendered: Rendered[] = [];
  const seen = new Set<string>();

  for (const finding of findings) {
    const hash = fingerprint(finding.key);
    if (seen.has(hash)) {
      skipped.push({ key: finding.key, reason: "duplicate" });
      continue;
    }
    seen.add(hash);

    const known = prior(existing, hash);
    if (known !== undefined) {
      skipped.push({ key: finding.key, reason: known });
      continue;
    }

    if (created.length + rendered.length >= MAX_ISSUES) {
      skipped.push({ key: finding.key, reason: "cap" });
      continue;
    }

    const made = await createOne(cwd, repo.repo, finding, hash, runAt, action, run);
    if (made.kind === "failed") return failure(made.problems, created);
    if (made.kind === "created") created.push(made.value);
    else rendered.push(made.value);
  }

  return {
    ok: true,
    output: {
      status: action === "dry-run" ? "dry-run" : "filed",
      repo: repo.repo,
      created,
      skipped,
      ...(action === "dry-run" ? { rendered } : {}),
      ...(artifact.artifact === undefined ? {} : { artifact: artifact.artifact }),
      ...(artifact.problems === undefined ? {} : { problems: artifact.problems }),
    },
  };
};
