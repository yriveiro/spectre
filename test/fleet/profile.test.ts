import { describe, expect, test } from "bun:test";
import { parseProfile, ROLE_IDS } from "../../tools/definitions/fleet/profile";
import { clone, KNOWN_SKILLS } from "./fixture";

const role = (skill: string) => ({
  skills: [{ skill, reason: "Shapes this role's decisions." }],
  sources: [{ path: "AGENTS.md", reason: "Repository rules." }],
});

const validProfile = () => ({
  version: 1,
  project: { paths: ["src", "test"] },
  verify: [{ name: "test", command: "bun test" }],
  toolchain: { name: "bun", version: "1.4.4", probe: "bun --version" },
  board: { backend: "local" },
  roles: {
    "fleet-manager": role("playbook-orchestrate"),
    "technical-product-owner": role("architect"),
    "software-architect": role("architect"),
    "engineer-worker": role("tdd"),
    "engineer-refactor": role("tdd"),
    "security-blue": role("principle-evidence"),
    "security-red": role("principle-verification"),
  },
});

type RoleShape = {
  skills: Array<{ skill: string; reason: string }>;
  sources: Array<{ path: string; reason: string }>;
};

type MutableProfile = {
  version: number;
  project: { paths: string[] };
  verify: Array<{ name: string; command: string }>;
  toolchain: { name: string; version: string; probe: string };
  board: { backend: string };
  roles: {
    "fleet-manager": RoleShape;
    "technical-product-owner": RoleShape;
    "software-architect": RoleShape;
    "engineer-worker": RoleShape;
    "engineer-refactor": RoleShape;
    "security-blue": RoleShape;
    "security-red": RoleShape;
  } & Record<string, RoleShape>;
  [key: string]: unknown;
};

describe("fleet profile", () => {
  test("valid profile parses and role order is fixed", () => {
    const parsed = parseProfile(validProfile(), KNOWN_SKILLS);
    expect(parsed.problems).toEqual([]);
    expect(parsed.profile?.roles["engineer-worker"]?.skills[0]?.skill).toBe("tdd");
    expect(ROLE_IDS).toEqual([
      "fleet-manager",
      "technical-product-owner",
      "software-architect",
      "engineer-worker",
      "engineer-refactor",
      "security-blue",
      "security-red",
    ]);
  });

  test("board defaults to local when omitted", () => {
    const raw: Record<string, unknown> = clone(validProfile());
    delete raw.board;
    const parsed = parseProfile(raw, KNOWN_SKILLS);
    expect(parsed.problems).toEqual([]);
    expect(parsed.profile?.board.backend).toBe("local");
  });

  test("missing or extra role keys are rejected", () => {
    const missing: MutableProfile = clone(validProfile());
    delete (missing.roles as Partial<Record<string, RoleShape>>)["engineer-worker"];
    expect(parseProfile(missing, KNOWN_SKILLS).problems.join(" ")).toContain("engineer-worker");

    const extra: MutableProfile = clone(validProfile());
    extra.roles.architect = role("architect");
    expect(parseProfile(extra, KNOWN_SKILLS).problems.length).toBeGreaterThan(0);
  });

  test("role skills and sources must be non-empty, unique, and valid", () => {
    const cases: Array<[string, (p: MutableProfile) => void]> = [
      ["empty skills", (p) => (p.roles["engineer-worker"].skills = [])],
      ["empty sources", (p) => (p.roles["engineer-worker"].sources = [])],
      [
        "unknown skill",
        (p) => (p.roles["engineer-worker"].skills = [{ skill: "made-up", reason: "Bad." }]),
      ],
      [
        "duplicate skill",
        (p) =>
          (p.roles["engineer-worker"].skills = [
            { skill: "tdd", reason: "One." },
            { skill: "tdd", reason: "Two." },
          ]),
      ],
      [
        "empty reason",
        (p) => (p.roles["engineer-worker"].skills = [{ skill: "tdd", reason: " " }]),
      ],
      [
        "multiline reason",
        (p) => (p.roles["engineer-worker"].skills = [{ skill: "tdd", reason: "a\nb" }]),
      ],
      [
        "duplicate source",
        (p) =>
          (p.roles["engineer-worker"].sources = [
            { path: "AGENTS.md", reason: "One." },
            { path: "AGENTS.md", reason: "Two." },
          ]),
      ],
    ];
    for (const [label, mutate] of cases) {
      const raw: MutableProfile = clone(validProfile());
      mutate(raw);
      expect(parseProfile(raw, KNOWN_SKILLS).problems.length, label).toBeGreaterThan(0);
    }
  });

  test("paths and commands reject escapes and malformed values", () => {
    const cases: Array<[string, (p: MutableProfile) => void]> = [
      [
        "absolute source",
        (p) => (p.roles["engineer-worker"].sources = [{ path: "/etc/passwd", reason: "Bad." }]),
      ],
      [
        "traversal source",
        (p) => (p.roles["engineer-worker"].sources = [{ path: "../outside", reason: "Bad." }]),
      ],
      ["absolute project path", (p) => (p.project.paths = ["/src"])],
      ["traversal project path", (p) => (p.project.paths = ["../src"])],
      ["empty project paths", (p) => (p.project.paths = [])],
      ["bad toolchain version", (p) => (p.toolchain.version = "^1.0.0")],
      ["empty probe", (p) => (p.toolchain.probe = " ")],
      ["bad verify name", (p) => (p.verify = [{ name: "Bad Name", command: "bun test" }])],
      ["duplicate verify name", (p) => p.verify.push({ name: "test", command: "bun test" })],
      ["empty verify", (p) => (p.verify = [])],
      ["unknown backend", (p) => (p.board.backend = "github-projects")],
      ["unknown top key", (p) => (p.extra = true)],
      ["bad version", (p) => (p.version = 2)],
    ];
    for (const [label, mutate] of cases) {
      const raw: MutableProfile = clone(validProfile());
      mutate(raw);
      expect(parseProfile(raw, KNOWN_SKILLS).problems.length, label).toBeGreaterThan(0);
    }
  });

  test("applies default role routing profiles and accepts per-role overrides", () => {
    const defaults = parseProfile(validProfile(), KNOWN_SKILLS);
    expect(defaults.problems).toEqual([]);
    expect(defaults.profile?.roles["fleet-manager"].profile).toBe("judgment");
    expect(defaults.profile?.roles["technical-product-owner"].profile).toBe("judgment");
    expect(defaults.profile?.roles["software-architect"].profile).toBe("deep");
    expect(defaults.profile?.roles["engineer-worker"].profile).toBe("worker");
    expect(defaults.profile?.roles["engineer-refactor"].profile).toBe("refactor");
    expect(defaults.profile?.roles["security-blue"].profile).toBe("thinking");
    expect(defaults.profile?.roles["security-red"].profile).toBe("thinking");

    const custom: MutableProfile = clone(validProfile());
    (custom.roles["engineer-worker"] as Record<string, unknown>).profile = "deep";
    const parsed = parseProfile(custom, KNOWN_SKILLS);
    expect(parsed.problems).toEqual([]);
    expect(parsed.profile?.roles["engineer-worker"].profile).toBe("deep");

    const invalid: MutableProfile = clone(validProfile());
    (invalid.roles["engineer-refactor"] as Record<string, unknown>).profile = "   ";
    expect(parseProfile(invalid, KNOWN_SKILLS).problems.join(" ")).toContain(
      "roles.engineer-refactor.profile",
    );
  });
});
