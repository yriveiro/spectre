import { Effect } from "effect";
import { answered, spawn, why } from "./spawn";

export type Forge = "github" | "gitlab";

export type Target = {
  readonly forge: Forge;
  readonly repo: string;
};

export type Resolved =
  | { readonly ok: true; readonly target: Target }
  | { readonly ok: false; readonly problems: string };

const URL_REMOTE = /^[a-z0-9+.~-]+:\/\/(?:[^@/]+@)?([^/]+)\/(.+)$/i;
const SCP_REMOTE = /^(?:[^@/]+@)?([^:/]+):(.+)$/;
const GITHUB_SLUG = /^[A-Za-z0-9][\w.-]*\/[A-Za-z0-9][\w.-]*$/;
const GITLAB_SLUG = /^[A-Za-z0-9][\w.-]*(\/[A-Za-z0-9][\w.-]*)+$/;

const forgeOf = (host: string): Forge | undefined => {
  const name = host.toLowerCase().replace(/:\d+$/, "");
  if (name === "github.com" || name.endsWith(".github.com") || name.startsWith("github.")) {
    return "github";
  }
  if (name === "gitlab.com" || name.endsWith(".gitlab.com") || name.startsWith("gitlab.")) {
    return "gitlab";
  }
  return undefined;
};

const slug = (value: string): string =>
  value
    .replace(/^\/+/, "")
    .replace(/\/+$/, "")
    .replace(/\.git$/i, "");

const redact = (remote: string): string => remote.replace(/\/\/[^@\s]+@/, "//");

export const parseRemote = (remote: string): Target | undefined => {
  const cleaned = remote.trim();
  const url = URL_REMOTE.exec(cleaned);
  const scp = url === null ? SCP_REMOTE.exec(cleaned) : null;
  const host = url?.[1] ?? scp?.[1];
  const path = url?.[2] ?? scp?.[2];
  if (host === undefined || path === undefined) return undefined;

  const forge = forgeOf(host);
  if (forge === undefined) return undefined;

  const repo = slug(path);
  const valid = forge === "github" ? GITHUB_SLUG.test(repo) : GITLAB_SLUG.test(repo);
  return valid ? { forge, repo } : undefined;
};

export const resolveTarget = Effect.fn("spectre.issues.resolveTarget")(function* (
  cwd: string,
  repo: string | undefined,
) {
  const read = yield* spawn(cwd, "git", ["remote", "get-url", "origin"]);
  if (!answered(read)) {
    return { ok: false as const, problems: `\`git remote get-url origin\` failed: ${why(read)}` };
  }

  const origin = parseRemote(read.out);
  if (origin === undefined) {
    return { ok: false as const, problems: `origin is not GitHub or GitLab: ${redact(read.out)}` };
  }

  const explicit = slug(repo?.trim() ?? "");
  if (explicit === "") return { ok: true as const, target: origin };

  const valid = origin.forge === "github" ? GITHUB_SLUG.test(explicit) : GITLAB_SLUG.test(explicit);
  if (!valid) {
    return {
      ok: false as const,
      problems: `"${explicit}" is not a ${origin.forge === "github" ? "GitHub owner/name" : "GitLab group/namespace/project"} repository`,
    };
  }

  return { ok: true as const, target: { forge: origin.forge, repo: explicit } };
});
