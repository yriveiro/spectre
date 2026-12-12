import { Effect } from "effect";
import { answered, spawn, why } from "./spawn";

const VALID_REPO = /^[A-Za-z0-9][\w.-]*\/[A-Za-z0-9][\w.-]*$/;

export const resolveRepo = Effect.fn("spectre.issues.resolveRepo")(function* (
  cwd: string,
  repo: string | undefined,
) {
  const explicit = repo?.trim();
  if (explicit !== undefined && explicit !== "") {
    return VALID_REPO.test(explicit)
      ? { ok: true as const, repo: explicit }
      : {
          ok: false as const,
          problems: `"${explicit}" is not a GitHub repository in owner/name form`,
        };
  }

  const read = yield* spawn(cwd, "gh", [
    "repo",
    "view",
    "--json",
    "nameWithOwner",
    "--jq",
    ".nameWithOwner",
  ]);
  if (!answered(read))
    return { ok: false as const, problems: `\`gh repo view\` failed: ${why(read)}` };

  const found = read.out.trim();
  return VALID_REPO.test(found)
    ? { ok: true as const, repo: found }
    : { ok: false as const, problems: "`gh repo view` returned a name that is not owner/name" };
});
