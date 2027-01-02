import { isAbsolute } from "node:path";
import { isPlainRecord } from "./checks";
import type { QualityEntry } from "./quality";

export const ROLE_IDS = [
  "fleet-manager",
  "technical-product-owner",
  "software-architect",
  "engineer-worker",
  "engineer-refactor",
  "security-blue",
  "security-red",
] as const;

export type RoleId = (typeof ROLE_IDS)[number];

export const DEFAULT_ROLE_PROFILES: Record<RoleId, string> = {
  "fleet-manager": "judgment",
  "technical-product-owner": "judgment",
  "software-architect": "deep",
  "engineer-worker": "worker",
  "engineer-refactor": "refactor",
  "security-blue": "thinking",
  "security-red": "thinking",
};

export type ProfileSource = {
  readonly path: string;
  readonly reason: string;
};

export type RoleExpertise = {
  readonly profile: string;
  readonly skills: ReadonlyArray<QualityEntry>;
  readonly sources: ReadonlyArray<ProfileSource>;
};

export type VerifyCommand = {
  readonly name: string;
  readonly command: string;
};

export type Toolchain = {
  readonly name: string;
  readonly version: string;
  readonly probe: string;
};

export type Profile = {
  readonly version: 1;
  readonly project: { readonly paths: ReadonlyArray<string> };
  readonly verify: ReadonlyArray<VerifyCommand>;
  readonly toolchain: Toolchain;
  readonly board: { readonly backend: "local" };
  readonly roles: Record<RoleId, RoleExpertise>;
};

const isOneLine = (value: string): boolean => !value.includes("\n") && !value.includes("\r");

const isTrimmedNonEmpty = (value: unknown, max: number): value is string =>
  typeof value === "string" &&
  isOneLine(value) &&
  value.trim().length > 0 &&
  value.trim().length <= max;

const relativePathProblem = (value: unknown): string | undefined => {
  if (typeof value !== "string" || value.trim().length === 0) return "must be a non-empty string";
  if (!isOneLine(value)) return "must be one line";
  if (isAbsolute(value) || value.startsWith("/") || value.startsWith("\\")) {
    return "must be repository-relative";
  }
  if (value.includes("\\")) return "must use forward slashes";
  if (value.split("/").some((part) => part === "..")) return "must not traverse upward";
  return undefined;
};

const parseQualityEntries = (
  raw: unknown,
  path: string,
  knownSkills: ReadonlySet<string>,
  problems: string[],
): QualityEntry[] => {
  if (!Array.isArray(raw) || raw.length === 0) {
    problems.push(`${path}: must be a non-empty array`);
    return [];
  }
  const entries: QualityEntry[] = [];
  const seen = new Set<string>();
  for (const [index, entry] of raw.entries()) {
    if (!isPlainRecord(entry)) {
      problems.push(`${path}[${index}]: must be an object`);
      continue;
    }
    const unknown = Object.keys(entry).filter((key) => key !== "skill" && key !== "reason");
    if (unknown.length > 0) {
      problems.push(`${path}[${index}]: unknown key ${unknown.join(", ")}`);
      continue;
    }
    if (!isTrimmedNonEmpty(entry.skill, 120)) {
      problems.push(`${path}[${index}].skill: must be a non-empty skill id`);
      continue;
    }
    if (!knownSkills.has(entry.skill)) {
      problems.push(`${path}[${index}].skill: not a registered skill id`);
    }
    if (seen.has(entry.skill)) {
      problems.push(`${path}[${index}].skill: duplicate skill ${entry.skill}`);
    }
    seen.add(entry.skill);
    if (!isTrimmedNonEmpty(entry.reason, 240)) {
      problems.push(`${path}[${index}].reason: must be one non-empty line up to 240 chars`);
      continue;
    }
    entries.push({ skill: entry.skill, reason: entry.reason.trim() });
  }
  return entries;
};

const parseSources = (raw: unknown, path: string, problems: string[]): ProfileSource[] => {
  if (!Array.isArray(raw) || raw.length === 0) {
    problems.push(`${path}: must be a non-empty array`);
    return [];
  }
  const sources: ProfileSource[] = [];
  const seen = new Set<string>();
  for (const [index, source] of raw.entries()) {
    if (!isPlainRecord(source)) {
      problems.push(`${path}[${index}]: must be an object`);
      continue;
    }
    const unknown = Object.keys(source).filter((key) => key !== "path" && key !== "reason");
    if (unknown.length > 0) {
      problems.push(`${path}[${index}]: unknown key ${unknown.join(", ")}`);
      continue;
    }
    const pathProblem = relativePathProblem(source.path);
    if (pathProblem !== undefined) {
      problems.push(`${path}[${index}].path: ${pathProblem}`);
      continue;
    }
    if (seen.has(source.path as string)) {
      problems.push(`${path}[${index}].path: duplicate source ${source.path}`);
    }
    seen.add(source.path as string);
    if (!isTrimmedNonEmpty(source.reason, 240)) {
      problems.push(`${path}[${index}].reason: must be one non-empty line up to 240 chars`);
      continue;
    }
    sources.push({ path: source.path as string, reason: (source.reason as string).trim() });
  }
  return sources;
};

const parseProject = (raw: unknown, problems: string[]): string[] => {
  if (!isPlainRecord(raw)) {
    problems.push("project: must be an object");
    return [];
  }
  for (const key of Object.keys(raw)) {
    if (key !== "paths") problems.push(`project: unknown key ${key}`);
  }
  if (!Array.isArray(raw.paths) || raw.paths.length === 0) {
    problems.push("project.paths: must be a non-empty array");
    return [];
  }
  const paths: string[] = [];
  const seen = new Set<string>();
  for (const [index, path] of raw.paths.entries()) {
    const pathProblem = relativePathProblem(path);
    if (pathProblem !== undefined) problems.push(`project.paths[${index}]: ${pathProblem}`);
    else if (seen.has(path as string)) problems.push(`project.paths[${index}]: duplicate path`);
    else paths.push(path as string);
    seen.add(String(path));
  }
  return paths;
};

const parseVerify = (raw: unknown, problems: string[]): VerifyCommand[] => {
  if (!Array.isArray(raw) || raw.length === 0) {
    problems.push("verify: must be a non-empty array");
    return [];
  }
  const verify: VerifyCommand[] = [];
  const names = new Set<string>();
  for (const [index, entry] of raw.entries()) {
    if (!isPlainRecord(entry)) {
      problems.push(`verify[${index}]: must be an object`);
      continue;
    }
    for (const key of Object.keys(entry)) {
      if (key !== "name" && key !== "command")
        problems.push(`verify[${index}]: unknown key ${key}`);
    }
    if (typeof entry.name !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entry.name)) {
      problems.push(`verify[${index}].name: must be a lowercase slug`);
    } else if (names.has(entry.name)) {
      problems.push(`verify[${index}].name: duplicate name ${entry.name}`);
    } else {
      names.add(entry.name);
    }
    if (!isTrimmedNonEmpty(entry.command, 500)) {
      problems.push(`verify[${index}].command: must be one non-empty line up to 500 chars`);
      continue;
    }
    if (typeof entry.name === "string")
      verify.push({ name: entry.name, command: entry.command.trim() });
  }
  return verify;
};

const parseToolchain = (raw: unknown, problems: string[]): Toolchain => {
  if (!isPlainRecord(raw)) {
    problems.push("toolchain: must be an object");
    return { name: "", version: "", probe: "" };
  }
  for (const key of Object.keys(raw)) {
    if (key !== "name" && key !== "version" && key !== "probe") {
      problems.push(`toolchain: unknown key ${key}`);
    }
  }
  if (!isTrimmedNonEmpty(raw.name, 120))
    problems.push("toolchain.name: must be one non-empty line");
  if (
    typeof raw.version !== "string" ||
    !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(raw.version)
  ) {
    problems.push("toolchain.version: must be an exact version pin");
  }
  if (!isTrimmedNonEmpty(raw.probe, 300))
    problems.push("toolchain.probe: must be one non-empty line");
  return {
    name: typeof raw.name === "string" ? raw.name.trim() : "",
    version: typeof raw.version === "string" ? raw.version : "",
    probe: typeof raw.probe === "string" ? raw.probe.trim() : "",
  };
};

const parseBoard = (raw: unknown, problems: string[]): "local" => {
  if (raw === undefined) return "local";
  if (!isPlainRecord(raw)) {
    problems.push("board: must be an object");
    return "local";
  }
  for (const key of Object.keys(raw)) {
    if (key !== "backend") problems.push(`board: unknown key ${key}`);
  }
  if (raw.backend !== "local") {
    problems.push('board.backend: only "local" is supported in this version');
  }
  return "local";
};

const parseRoles = (
  raw: unknown,
  knownSkills: ReadonlySet<string>,
  problems: string[],
): Record<RoleId, RoleExpertise> => {
  const roles = {} as Record<RoleId, RoleExpertise>;
  if (!isPlainRecord(raw)) {
    problems.push("roles: must be an object");
    return roles;
  }
  for (const key of Object.keys(raw)) {
    if (!ROLE_IDS.includes(key as RoleId)) problems.push(`roles: unknown role ${key}`);
  }
  for (const role of ROLE_IDS) {
    const value = raw[role];
    if (!isPlainRecord(value)) {
      problems.push(`roles.${role}: must be an object`);
      continue;
    }
    for (const key of Object.keys(value)) {
      if (key !== "skills" && key !== "sources" && key !== "profile") {
        problems.push(`roles.${role}: unknown key ${key}`);
      }
    }
    let routingProfile = DEFAULT_ROLE_PROFILES[role];
    if (value.profile !== undefined) {
      if (!isTrimmedNonEmpty(value.profile, 60)) {
        problems.push(`roles.${role}.profile: must be one non-empty line up to 60 chars`);
      } else {
        routingProfile = value.profile.trim();
      }
    }
    roles[role] = {
      profile: routingProfile,
      skills: parseQualityEntries(value.skills, `roles.${role}.skills`, knownSkills, problems),
      sources: parseSources(value.sources, `roles.${role}.sources`, problems),
    };
  }
  return roles;
};

export const parseProfile = (
  raw: unknown,
  knownSkills: ReadonlySet<string>,
): { readonly profile?: Profile; readonly problems: ReadonlyArray<string> } => {
  if (!isPlainRecord(raw)) return { problems: ["profile: must be an object"] };
  const problems: string[] = [];
  const allowedTop = new Set(["version", "project", "verify", "toolchain", "board", "roles"]);
  for (const key of Object.keys(raw)) {
    if (!allowedTop.has(key)) problems.push(`profile: unknown key ${key}`);
  }
  if (raw.version !== 1) problems.push("version: must be 1");
  const project = parseProject(raw.project, problems);
  const verify = parseVerify(raw.verify, problems);
  const toolchain = parseToolchain(raw.toolchain, problems);
  const backend = parseBoard(raw.board, problems);
  const roles = parseRoles(raw.roles, knownSkills, problems);
  if (problems.length > 0) return { problems };
  return {
    profile: {
      version: 1,
      project: { paths: project },
      verify,
      toolchain,
      board: { backend },
      roles,
    },
    problems: [],
  };
};
