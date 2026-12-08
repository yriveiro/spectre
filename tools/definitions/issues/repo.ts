import { answered, type Spawn, spawn, why } from "./spawn";

const VALID_REPO = /^[A-Za-z0-9][\w.-]*\/[A-Za-z0-9][\w.-]*$/;

export const resolveRepo = async (
  cwd: string,
  repo: string | undefined,
  run: Spawn = spawn,
): Promise<
  { readonly ok: true; readonly repo: string } | { readonly ok: false; readonly problems: string }
> => {
  const explicit = repo?.trim();
  if (explicit !== undefined && explicit !== "") {
    return VALID_REPO.test(explicit)
      ? { ok: true, repo: explicit }
      : { ok: false, problems: `"${explicit}" is not a GitHub repository in owner/name form` };
  }

  const read = await run(cwd, "gh", [
    "repo",
    "view",
    "--json",
    "nameWithOwner",
    "--jq",
    ".nameWithOwner",
  ]);
  if (!answered(read)) return { ok: false, problems: `\`gh repo view\` failed: ${why(read)}` };

  const found = read.out.trim();
  return VALID_REPO.test(found)
    ? { ok: true, repo: found }
    : { ok: false, problems: "`gh repo view` returned a name that is not owner/name" };
};
