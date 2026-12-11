import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { rows, tsv } from "../../eval/fixture";
import { rivalIds, writeMirror } from "../../eval/mirror";
import { load } from "../../skills/definitions";

const RIPWIRE = Bun.which("ripwire");

if (RIPWIRE === null && Bun.env.SPECTRE_REQUIRE_RIPWIRE === "1")
  throw new Error(
    "ripwire is required in CI: SPECTRE_REQUIRE_RIPWIRE=1 is set and ripwire is not on PATH",
  );

const TMP = Bun.env.TMPDIR ?? "/tmp";
const CHANCE = 0.5;

const roots: Array<string> = [];
let seq = 0;

const scratch = () => {
  const root = `${TMP}/spectre-skills-${process.pid}-${seq++}`;
  roots.push(root);
  return { mirror: `${root}/skills`, file: `${root}/eval.tsv` };
};

afterAll(async () => {
  for (const root of roots) await Bun.$`rm -rf ${root}`.quiet();
});

let result: { mirrored: Awaited<ReturnType<typeof writeMirror>>; output: string } | undefined;

const once = async () => {
  if (result) return result;
  const { mirror, file } = scratch();
  const mirrored = await writeMirror(mirror);
  await Bun.write(file, tsv(rows));
  const proc = Bun.spawnSync([RIPWIRE!, mirror, `--eval-skills=${file}`], {
    stdout: "pipe",
    stderr: "pipe",
  });
  result = { mirrored, output: `${proc.stdout.toString()}${proc.stderr.toString()}` };
  return result;
};

const auc = (output: string, arm: string) => {
  const body = output.replace(/<!--[\s\S]*?-->/, "");
  const row = body.match(new RegExp(`^ *${arm} +\\S+ +\\S+ +\\S+ +([0-9.]+)`, "m"));
  return row?.[1] === undefined ? undefined : Number(row[1]);
};

describe("skill descriptions", () => {
  test("every definition states one", async () => {
    const skills = await Effect.runPromise(load());
    const blank = skills
      .filter((skill) => (skill.description ?? "").trim() === "")
      .map((skill) => skill.id);
    expect(blank).toEqual([]);
  });
});

describe.skipIf(!RIPWIRE)("skill routing", () => {
  beforeAll(once);

  test("the mirror carries every definition", async () => {
    const { mirrored } = await once();
    const skills = await Effect.runPromise(load());
    expect(mirrored.ours).toEqual(skills.map((skill) => skill.id).toSorted());
  });

  test("the mirror carries ripwire's skills as rivals", async () => {
    const { mirrored } = await once();
    for (const id of await rivalIds()) expect(mirrored.rivals).toContain(id);
  });

  test("a frontmatter reader sees every description", async () => {
    const { output } = await once();
    expect(output).not.toContain("empty description");
  });

  test("routing on descriptions beats chance", async () => {
    const { output } = await once();
    expect(auc(output, "bm25-desc")).toBeGreaterThan(CHANCE);
  });

  test("routing on full text beats chance", async () => {
    const { output } = await once();
    expect(auc(output, "bm25-full")).toBeGreaterThan(CHANCE);
  });
});
