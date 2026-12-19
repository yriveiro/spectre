import { afterAll, describe, expect, test } from "bun:test";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { CONTRACT } from "../../../tools/definitions/search/contract";
import { auditCueArm, stageCueArm } from "../stage";

const scratchRoots: Array<string> = [];

const makeScratch = async (tag: string): Promise<string> => {
  const dir = join(
    Bun.env.TMPDIR ?? "/tmp",
    `spectre-cohort-stage-${tag}-${crypto.randomUUID().slice(0, 8)}`,
  );
  await mkdir(dir, { recursive: true });
  scratchRoots.push(dir);
  return dir;
};

afterAll(async () => {
  while (scratchRoots.length > 0) {
    const dir = scratchRoots.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
}, 30_000);

const DOLLAR = "$";
const READY_ANCHOR = `\`${DOLLAR}{CONTRACT.rule}\\n\\n${DOLLAR}{MOMENTS}\``;
const STAGED_BRANCH = 'health.kind === "ready" ? CONTRACT.rule :';
const READY_BRANCH = `health.kind === "ready" ? \`${DOLLAR}{CONTRACT.rule}\\n\\n${DOLLAR}{MOMENTS}\` :`;

describe("stageCueArm", () => {
  test("stages cues and no-cues arms, replacing the exact ready anchor once and leaving the source untouched", async () => {
    const root = await makeScratch("arms");
    const sourcePath = join(import.meta.dir, "../../../tools/definitions/search/policy.ts");
    const sourceText = await Bun.file(sourcePath).text();
    expect(sourceText).toContain(READY_ANCHOR);

    const cues = await stageCueArm({ baseDir: root, arm: "cues" });
    expect(cues.arm).toBe("cues");
    expect(cues.edits).toEqual([]);
    const cuesPolicy = join(cues.pluginDir, "tools/definitions/search/policy.ts");
    expect(await Bun.file(cuesPolicy).text()).toBe(sourceText);

    const noCues = await stageCueArm({ baseDir: root, arm: "no-cues" });
    expect(noCues.arm).toBe("no-cues");
    expect(noCues.edits).toHaveLength(1);
    expect(noCues.edits[0]?.file).toBe("tools/definitions/search/policy.ts");
    const stagedText = await Bun.file(
      join(noCues.pluginDir, "tools/definitions/search/policy.ts"),
    ).text();
    expect(stagedText).not.toContain(READY_ANCHOR);
    expect(stagedText).toContain(STAGED_BRANCH);
    expect(stagedText).toContain("const MOMENTS = [");
    expect(stagedText.replace(STAGED_BRANCH, READY_BRANCH)).toBe(sourceText);
    expect(await Bun.file(sourcePath).text()).toBe(sourceText);
  }, 60_000);

  test("probes the staged rule: cues carries the block and no-cues shapes the bare rule", async () => {
    const root = await makeScratch("probe");
    const cues = await stageCueArm({ baseDir: root, arm: "cues" });
    const cuesAudit = await auditCueArm(cues);
    expect(cuesAudit.ok).toBe(true);

    const noCues = await stageCueArm({ baseDir: root, arm: "no-cues" });
    const noCuesAudit = await auditCueArm(noCues);
    expect(noCuesAudit.ok).toBe(true);

    const stagedPolicy = join(noCues.pluginDir, "tools/definitions/search/policy.ts");
    const text = await Bun.file(stagedPolicy).text();
    const reverted = text.replace(STAGED_BRANCH, READY_BRANCH);
    expect(reverted).not.toBe(text);
    await Bun.write(stagedPolicy, reverted);
    const leaked = await auditCueArm(noCues);
    expect(leaked.ok).toBe(false);
    expect(leaked.findings.length).toBeGreaterThan(0);
    expect(CONTRACT.rule).toContain("spectre_search");
  }, 60_000);
});
