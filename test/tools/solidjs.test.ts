import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { AbsolutePath } from "@opencode/schema/schema";
import { Effect, Schema } from "effect";
import { Input, Output, solidjs } from "../../tools/definitions/solidjs";
import { AUDIT_RULES, audit } from "../../tools/definitions/solidjs/audit";
import { detect } from "../../tools/definitions/solidjs/detect";
import { toolContext } from "../tool-context";

const FIXTURES = "test/fixtures/solidjs";

const fixture = (name: string) => `${FIXTURES}/${name}`;

const tool = solidjs(AbsolutePath.make(process.cwd()));

const call = async (input: Parameters<typeof tool.execute>[0]) => {
  const result = await Effect.runPromise(tool.execute(input, toolContext("ses_test")));
  if (result.output === undefined) throw new Error("the tool returned no output");
  return result.output;
};

describe("solidjs detects the line before it writes code", () => {
  test("a Solid 1.9 project is solid-1 and compatible", async () => {
    const report = await detect(fixture("v1"));
    expect(report.mode).toBe("solid-1");
    expect(report.solid.line).toBe("1");
    expect(report.compatible).toBe(true);
  });

  test("a Solid 2 project is solid-2 and compatible", async () => {
    const report = await detect(fixture("v2"));
    expect(report.mode).toBe("solid-2");
    expect(report.solid.line).toBe("2");
    expect(report.solid.prerelease).toBe(true);
    expect(report.compatible).toBe(true);
  });

  test("SolidStart 1 is a framework on Solid 1", async () => {
    const report = await detect(fixture("start-v1"));
    expect(report.mode).toBe("solid-1");
    expect(report.framework).toBe("solidstart-1");
    expect(report.config.appConfig).toBe(true);
    expect(report.compatible).toBe(true);
  });

  test("SolidStart 2 is a framework on Solid 1, not Solid 2", async () => {
    const report = await detect(fixture("start-v2"));
    expect(report.mode).toBe("solid-1");
    expect(report.framework).toBe("solidstart-2");
    expect(report.config.startPlugin).toBe(true);
    expect(report.compatible).toBe(true);
  });

  test("SolidStart 2 plus Solid 2 is refused", async () => {
    const report = await detect(fixture("start-v2-on-solid-2"));
    expect(report.mode).toBe("solid-2");
    expect(report.compatible).toBe(false);
    expect(report.incompatible.join(" ")).toContain("does not run Solid 2");
  });

  test("a v1 config in a v2 project is refused", async () => {
    const report = await detect(fixture("start-v2-wrong-config"));
    expect(report.framework).toBe("solidstart-2");
    expect(report.config.appConfig).toBe(true);
    expect(report.compatible).toBe(false);
    expect(report.incompatible.join(" ")).toContain("app.config.ts");
  });

  test("v1 and v2 imports in one tree are mixed", async () => {
    const report = await detect(fixture("mixed"));
    expect(report.mode).toBe("mixed");
    expect(report.compatible).toBe(false);
    expect(report.incompatible.join(" ")).toContain("mixes Solid 1 and Solid 2");
  });

  test("a React project is unknown, not guessed", async () => {
    const report = await detect(fixture("react"));
    expect(report.mode).toBe("unknown");
    expect(report.compatible).toBe(false);
  });

  test("an empty project is unknown, not guessed", async () => {
    const report = await detect(fixture("unknown"));
    expect(report.mode).toBe("unknown");
    expect(report.solid.line).toBe("unknown");
  });
});

describe("the solidjs tool is the agent surface", () => {
  test("detect is the default action", async () => {
    const result = await call({ target: fixture("v1") });
    expect(result.status).toBe("ok");
    if (result.status !== "ok" || result.action !== "detect") throw new Error("wrong outcome");
    expect(result.report.mode).toBe("solid-1");
  });

  test("the report directory is relative to the caller, not the server cwd", async () => {
    const away = await mkdtemp(join(tmpdir(), "spectre-solidjs-cwd-"));
    const before = process.cwd();
    try {
      process.chdir(away);
      const result = await call({ target: fixture("v1") });
      if (result.status !== "ok" || result.action !== "detect") throw new Error("wrong outcome");
      expect(result.report.directory).toBe(fixture("v1"));
      expect(result.report.directory.startsWith("..")).toBe(false);
    } finally {
      process.chdir(before);
      await rm(away, { recursive: true, force: true });
    }
  });

  test("detect names the framework and the incompatible pairing", async () => {
    const result = await call({ action: "detect", target: fixture("start-v2-on-solid-2") });
    if (result.status !== "ok" || result.action !== "detect") throw new Error("wrong outcome");
    expect(result.report.framework).toBe("solidstart-2");
    expect(result.report.compatible).toBe(false);
  });

  test("audit returns rule, severity, and fix", async () => {
    const result = await call({ action: "audit", target: fixture("v2-wrong") });
    if (result.status !== "ok" || result.action !== "audit") throw new Error("wrong outcome");
    expect(result.report.directory).toBe(fixture("v2-wrong"));
    const finding = result.findings.find((one) => one.rule === "v2-effect-arity");
    expect(finding?.severity).toBe("error");
    expect(finding?.fix).toContain("createEffect");
  });

  test("a rule filter narrows the set, and paging reports the whole set", async () => {
    const result = await call({
      action: "audit",
      target: fixture("v2-wrong"),
      rule: "v1-api-in-v2",
      limit: 1,
    });
    if (result.status !== "ok" || result.action !== "audit") throw new Error("wrong outcome");
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]?.rule).toBe("v1-api-in-v2");
    expect(result.total).toBeGreaterThan(1);
    expect(result.truncated).toBe(true);
  });

  test("both actions refuse a tree past the shared read bound and name the cap", async () => {
    const tree = await mkdtemp(join(tmpdir(), "spectre-solidjs-large-"));
    try {
      await Bun.write(
        join(tree, "package.json"),
        JSON.stringify({ dependencies: { "solid-js": "^1.9.0" } }),
      );
      for (let index = 0; index < 201; index += 1) {
        await Bun.write(join(tree, `S${index}.tsx`), "export const Thing = () => <div />;\n");
      }
      const detected = await call({ target: tree });
      expect(detected.status).toBe("refused");
      if (detected.status !== "refused") throw new Error("wrong outcome");
      expect(detected.action).toBe("detect");
      expect(detected.problems).toBe("Source files exceed preload bound (200)");

      const audited = await call({ action: "audit", target: tree });
      expect(audited.status).toBe("refused");
      if (audited.status !== "refused") throw new Error("wrong outcome");
      expect(audited.action).toBe("audit");
      expect(audited.problems).toBe("Source files exceed preload bound (200)");
    } finally {
      await rm(tree, { recursive: true, force: true });
    }
  });

  test("a target that is not a directory is refused, not reported clean", async () => {
    const result = await call({ action: "audit", target: "package.json" });
    expect(result.status).toBe("refused");
    if (result.status !== "refused") throw new Error("wrong outcome");
    expect(result.problems).toContain("Not a directory");
  });

  test("an unknown rule fails the input schema instead of reporting a clean audit", () => {
    expect(Schema.decodeUnknownOption(Input)({ action: "audit", rule: "v1-api-in-v3" })._tag).toBe(
      "None",
    );
    expect(Schema.decodeUnknownOption(Input)({ action: "audit", rule: "not-a-rule" })._tag).toBe(
      "None",
    );
    for (const rule of AUDIT_RULES) {
      expect(Schema.decodeUnknownOption(Input)({ action: "audit", rule })._tag).toBe("Some");
    }
    expect(Schema.decodeUnknownOption(Input)({ action: "audit" })._tag).toBe("Some");
  });

  test("the declared schemas carry a real call and refuse an unknown action", async () => {
    const decoded = Schema.decodeUnknownOption(Input)({
      action: "audit",
      target: fixture("v2"),
    });
    expect(decoded._tag).toBe("Some");
    expect(Schema.decodeUnknownOption(Input)({ action: "nope" })._tag).toBe("None");

    const result = await call({ action: "detect", target: fixture("v1") });
    expect(Schema.decodeUnknownOption(Output)(result)._tag).toBe("Some");
  });
});

const TMP_ROOT = process.platform === "win32" ? tmpdir() : "/tmp";

const tempProject = async (files: Record<string, string>): Promise<string> => {
  const tree = await mkdtemp(join(TMP_ROOT, "spectre-solidjs-strings-"));
  await Bun.write(
    join(tree, "package.json"),
    JSON.stringify({ name: "temp", private: true, dependencies: { "solid-js": "1.9.17" } }),
  );
  for (const [name, body] of Object.entries(files)) {
    const path = join(tree, name);
    await mkdir(dirname(path), { recursive: true });
    await Bun.write(path, body);
  }
  return tree;
};

describe("solidjs audits the API that the detector named", () => {
  test("React names inside string and template literals are not findings", async () => {
    const tree = await tempProject({
      "src/App.tsx": [
        "const a = 'className= useEffect()';",
        'const b = "React.Component";',
        "const c = `useState(0)`;",
        'export const App = () => <div class="ok">ok</div>;',
        "",
      ].join("\n"),
    });
    try {
      const result = await audit(tree);
      expect(result.findings).toHaveLength(0);
      expect(result.errors).toBe(0);
      expect(result.warnings).toBe(0);
    } finally {
      await rm(tree, { recursive: true, force: true });
    }
  });

  test("real React hooks and props in code still produce findings", async () => {
    const tree = await tempProject({
      "src/App.tsx": [
        "export const App = () => {",
        "  useEffect(() => {});",
        '  return <div className="ok">ok</div>;',
        "};",
        "",
      ].join("\n"),
    });
    try {
      const result = await audit(tree);
      const rules = new Set(result.findings.map((finding) => finding.rule));
      expect(rules.has("react-hook")).toBe(true);
      expect(rules.has("react-prop")).toBe(true);
      expect(result.errors).toBeGreaterThan(0);
    } finally {
      await rm(tree, { recursive: true, force: true });
    }
  });

  test("a clean v1 project has no findings", async () => {
    const result = await audit(fixture("v1"));
    expect(result.errors).toBe(0);
    expect(result.warnings).toBe(0);
  });

  test("a clean v2 project has no findings", async () => {
    const result = await audit(fixture("v2"));
    expect(result.errors).toBe(0);
    expect(result.warnings).toBe(0);
  });

  test("a one-argument createEffect is allowed in Solid 1.9", async () => {
    const result = await audit(fixture("v1"));
    expect(result.findings.some((finding) => finding.rule === "v2-effect-arity")).toBe(false);
  });

  test("v2 violations are named by rule", async () => {
    const result = await audit(fixture("v2-wrong"));
    const rules = new Set(result.findings.map((finding) => finding.rule));

    expect(rules.has("v2-effect-arity")).toBe(true);
    expect(rules.has("v2-store-path-setter")).toBe(true);
    expect(rules.has("v2-draft-return")).toBe(true);
    expect(rules.has("v1-api-in-v2")).toBe(true);
    expect(rules.has("a11y-img-alt")).toBe(true);
    expect(rules.has("xss-inner-html")).toBe(true);
    expect(rules.has("type-any")).toBe(true);
  });

  test("a removed v1 primitive is named, not folded into a generic warning", async () => {
    const result = await audit(fixture("v2-wrong"));
    const removed = result.findings.find(
      (finding) => finding.rule === "v1-api-in-v2" && finding.message.includes("createResource"),
    );
    expect(removed).toBeDefined();
  });

  test("v2-only APIs in a v1 project are named", async () => {
    const result = await audit(fixture("v1-wrong"));
    const rules = result.findings.map((finding) => finding.rule);
    expect(rules).toContain("v2-api-in-v1");
    expect(result.errors).toBeGreaterThan(0);
  });

  test("async effects, destructured props, and SSR hazards are named", async () => {
    const result = await audit(fixture("v2-review"));
    const rules = new Set(result.findings.map((finding) => finding.rule));

    expect(rules.has("effect-async")).toBe(true);
    expect(rules.has("props-destructured")).toBe(true);
    expect(rules.has("ssr-browser-global")).toBe(true);
    expect(rules.has("ssr-nondeterministic")).toBe(true);
  });

  test("an incompatible dependency matrix is a finding, not a silent pass", async () => {
    const result = await audit(fixture("mixed"));
    expect(result.findings.some((finding) => finding.rule === "version-mixing")).toBe(true);
    expect(result.errors).toBeGreaterThan(0);
  });

  test("React idioms are caught even when the project is not Solid", async () => {
    const result = await audit(fixture("react"));
    const rules = new Set(result.findings.map((finding) => finding.rule));

    expect(rules.has("react-import")).toBe(true);
    expect(rules.has("react-hook")).toBe(true);
    expect(rules.has("react-prop")).toBe(true);
    expect(rules.has("react-key")).toBe(true);
    expect(rules.has("react-map")).toBe(true);
  });

  test("the same rule at the same place is reported once", async () => {
    const result = await audit(fixture("v2-wrong"));
    const keys = result.findings.map(
      (finding) => `${finding.rule}:${finding.file}:${finding.line}`,
    );
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("the v2 API rule follows the solid-js import", () => {
  const project = (source: string): Promise<string> => tempProject({ "src/App.tsx": source });

  const v2Findings = async (source: string) => {
    const tree = await project(source);
    try {
      const result = await audit(tree);
      return result.findings.filter((finding) => finding.rule === "v2-api-in-v1");
    } finally {
      await rm(tree, { recursive: true, force: true });
    }
  };

  test("a local helper with a Solid 2.0 name is not a Solid 2.0 call", async () => {
    const findings = await v2Findings(
      "const flush = (): void => {};\nconst onSettled = (): void => {};\nflush();\nonSettled();\n",
    );
    expect(findings).toHaveLength(0);
  });

  test("a Solid 2.0 primitive imported from solid-js is still named", async () => {
    const findings = await v2Findings('import { flush } from "solid-js";\nflush();\n');
    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe("error");
    expect(findings[0]?.line).toBe(2);
  });

  test("an alias of a Solid 2.0 import is tracked to its local name", async () => {
    const findings = await v2Findings('import { flush as settle } from "solid-js";\nsettle();\n');
    expect(findings).toHaveLength(1);
    expect(findings[0]?.line).toBe(2);
  });
});

describe("optionalKey wire boundary", () => {
  test("input optionals: absent decodes and encodes, explicit undefined refuses both ways", () => {
    const detectInput = {};
    expect(Schema.decodeUnknownOption(Input)(detectInput)._tag).toBe("Some");
    for (const base of [{}, { action: "audit" }]) {
      for (const field of ["target", "action"]) {
        if (field === "action" && "action" in base) continue;
        expect(Schema.decodeUnknownOption(Input)({ ...base, [field]: undefined })._tag).toBe(
          "None",
        );
      }
    }
    const auditInput = { action: "audit", limit: 5 };
    expect(Schema.decodeUnknownOption(Input)(auditInput)._tag).toBe("Some");
    for (const field of ["target", "rule", "limit", "offset"]) {
      expect(Schema.decodeUnknownOption(Input)({ ...auditInput, [field]: undefined })._tag).toBe(
        "None",
      );
      expect(() =>
        Schema.encodeSync(Input)({ ...auditInput, [field]: undefined } as never),
      ).toThrow();
    }
    const encoded = Schema.encodeSync(Input)(auditInput as never) as Record<string, unknown>;
    for (const field of ["target", "rule", "offset"]) expect(field in encoded).toBe(false);
  });

  test("a real detect output encodes, absent solid keys stay absent, explicit undefined refuses", async () => {
    const out = await call({ target: fixture("v1") });
    expect(out.status).toBe("ok");
    const encoded = Schema.encodeSync(Output)(out as never) as unknown as {
      report: { solid: Record<string, unknown>; config: Record<string, unknown> };
    };
    expect(() => Schema.encodeSync(Output)(out as never)).not.toThrow();
    if (out.status === "ok" && out.action === "detect") {
      expect("declared" in encoded.report.solid).toBe(out.report.solid.declared !== undefined);
      expect("solidPlugin" in encoded.report.config).toBe(
        out.report.config.solidPlugin !== undefined,
      );
      expect(
        Schema.decodeUnknownOption(Output)({
          ...out,
          report: { ...out.report, solid: { ...out.report.solid, declared: undefined } },
        })._tag,
      ).toBe("None");
    }
  });
});

describe("failure policies at the tool edge", () => {
  test("a missing target refuses with the raw stat message", async () => {
    const result = await call({ target: "no-such-dir-spectre-probe" });
    expect(result.status).toBe("refused");
    if (result.status !== "refused") throw new Error("wrong outcome");
    expect(result.problems).toContain("Cannot read no-such-dir-spectre-probe:");
    expect(result.problems).toContain("ENOENT");
    expect(result.problems).toContain("no such file or directory");
  });

  test("a denied subdirectory inside detect defects instead of refusing", async () => {
    const tree = await mkdtemp(join(tmpdir(), "spectre-solidjs-denied-"));
    await Bun.write(
      join(tree, "package.json"),
      JSON.stringify({ dependencies: { "solid-js": "^1.9.0" } }),
    );
    await mkdir(join(tree, "denied"), { recursive: true });
    await Bun.write(join(tree, "denied", "b.ts"), "export const b = 1;\n");
    await Bun.$`chmod 000 ${join(tree, "denied")}`.quiet();
    try {
      const exit = await Effect.runPromise(
        Effect.exit(tool.execute({ action: "detect", target: tree }, toolContext("ses_test"))),
      );
      expect(exit._tag).toBe("Failure");
      if (exit._tag === "Failure") {
        expect(String(exit.cause)).toContain("EACCES");
      }
    } finally {
      await Bun.$`chmod 755 ${join(tree, "denied")}`.quiet();
      await rm(tree, { recursive: true, force: true });
    }
  });

  test("a real detect output round-trips through encode and decode", async () => {
    const out = await call({ target: fixture("v1") });
    const encoded = Schema.encodeSync(Output)(out as never);
    expect(Schema.decodeUnknownOption(Output)(encoded)._tag).toBe("Some");
  });
});
