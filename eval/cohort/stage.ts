import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { preparePlugin } from "../container";

export type CueArm = "cues" | "no-cues";

export interface StagedEditRecord {
  readonly file: string;
  readonly label: string;
}

export interface StagedCueArm {
  readonly arm: CueArm;
  readonly bundleDir: string;
  readonly pluginDir: string;
  readonly edits: ReadonlyArray<StagedEditRecord>;
}

export interface CueArmAudit {
  readonly ok: boolean;
  readonly arm: CueArm;
  readonly cue: boolean | undefined;
  readonly rule: string;
  readonly findings: ReadonlyArray<string>;
}

export const POLICY_PATH = "tools/definitions/search/policy.ts";

const TICK = "`";
const DOLLAR = "$";
const READY_ANCHOR = `${TICK}${DOLLAR}{CONTRACT.rule}\\n\\n${DOLLAR}{MOMENTS}${TICK}`;
const BARE_RULE = "CONTRACT.rule";

const replaceExactAnchor = async (
  pluginDir: string,
  relPath: string,
  anchor: string,
  replacement: string,
  label: string,
  edits: Array<StagedEditRecord>,
): Promise<void> => {
  const fullPath = join(pluginDir, relPath);
  const current = await Bun.file(fullPath).text();
  const first = current.indexOf(anchor);
  if (first === -1) {
    throw new Error(`staged edit anchor missing in ${relPath} (${label})`);
  }
  if (current.indexOf(anchor, first + anchor.length) !== -1) {
    throw new Error(`staged edit anchor matched multiple times in ${relPath} (${label})`);
  }
  const updated = `${current.slice(0, first)}${replacement}${current.slice(first + anchor.length)}`;
  await Bun.write(fullPath, updated);
  edits.push({ file: relPath, label });
};

export const stageCueArm = async (input: {
  readonly baseDir: string;
  readonly arm: CueArm;
}): Promise<StagedCueArm> => {
  const bundleDir = join(input.baseDir, `bundle-${crypto.randomUUID().slice(0, 8)}`);
  await mkdir(bundleDir, { recursive: true });
  const pluginDir = await preparePlugin(bundleDir, "live");
  const edits: Array<StagedEditRecord> = [];
  if (input.arm === "no-cues") {
    await replaceExactAnchor(
      pluginDir,
      POLICY_PATH,
      READY_ANCHOR,
      BARE_RULE,
      "drop MOMENTS from the ready context rule",
      edits,
    );
  }
  return { arm: input.arm, bundleDir, pluginDir, edits };
};

export const auditCueArm = async (staged: StagedCueArm): Promise<CueArmAudit> => {
  const probePath = join(import.meta.dir, "probe.ts");
  const payload = JSON.stringify({ arm: staged.arm, pluginDir: staged.pluginDir });
  const proc = Bun.spawn([process.execPath, "run", probePath, payload], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (exitCode !== 0) {
    throw new Error(`cue arm probe failed (exit ${exitCode}):\n${stderr || stdout}`);
  }
  return JSON.parse(stdout) as CueArmAudit;
};
