import { describe, expect, test } from "bun:test";
import { AbsolutePath } from "@opencode/schema/schema";
import { Effect } from "effect";
import { Process } from "#tools/process";
import { snapshot } from "../../tools/definitions/brain";
import { ledger } from "../../tools/definitions/brain/ledger";
import { attachAssets, bundle, type D3Resolver } from "../../tools/definitions/canvas/assets";
import type { BrainRecipe } from "../../tools/definitions/canvas/contract";
import { renderPlan } from "../../tools/definitions/canvas/document";
import { primaryMessage } from "../../tools/definitions/canvas/problem";
import { brainPlan } from "../../tools/definitions/canvas/producers/brain";
import { verifyPlan } from "../../tools/definitions/canvas/verify";
import { useTempDirs } from "../fixture";

const composeBrain = async (
  snap: Parameters<typeof brainPlan>[0],
  recipe: BrainRecipe,
  d3: D3Resolver = bundle,
) => {
  const planned = brainPlan(snap, recipe);
  if (planned._tag === "Failure")
    return { ok: false as const, problem: primaryMessage(planned.failure) };
  const plan = planned.success;
  const html = renderPlan(plan);
  const attached = await Effect.runPromise(attachAssets(plan, { "index.html": html }, d3));
  if (attached._tag === "Failure")
    return { ok: false as const, problem: primaryMessage(attached.failure) };
  const verified = verifyPlan(plan, attached.success.files, {
    notices: attached.success.notices,
    attached: attached.success.attached,
  });
  if (verified._tag === "Failure")
    return { ok: false as const, problem: primaryMessage(verified.failure) };
  return {
    ok: true as const,
    title: verified.success.title,
    files: verified.success.files,
    warnings: verified.success.warnings.map((one) => one.message),
  };
};

const temp = useTempDirs("canvas-brain");

describe("composeBrain", () => {
  test("renders the canonical Brain UI, attaches vendor/d3.min.js, and escapes untrusted script payloads", async () => {
    const dir = temp();
    await Bun.write(`${dir}/src/a.ts`, "export const a = 1;\n");
    const book = ledger(AbsolutePath.make(dir));
    const hostile = await Effect.runPromise(
      book.mint({
        kind: "gotcha",
        claim: 'Hostile </script><img src="https://evil.example/x.png" onerror="alert(1)"> claim',
        subject: ["src/a.ts"],
        body: "## Details\n\n- Safe markdown line\n- Raw <script>alert(2)</script> stays escaped",
      }),
    );

    const snap = await Effect.runPromise(snapshot(dir).pipe(Effect.provide(Process.layer)));
    const built = await composeBrain(
      snap,
      { kind: "brain", focus: hostile.id.slice(0, 8) },
      bundle,
    );
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    expect(built.title).toContain("Brain");
    expect(Object.keys(built.files).toSorted()).toEqual(["index.html", "vendor/d3.min.js"]);
    const html = built.files["index.html"] ?? "";
    expect(html).toContain('src="vendor/d3.min.js"');
    expect(html).toContain("Connectome");
    expect(html).toContain("Prompt Cortex");
    expect(html).toContain("Lineage");
    expect(html).toContain("Codebase Map");
    expect(html).not.toContain("</script><img");
    expect(html).not.toContain("<script>alert(2)</script>");
  });

  test("neutralizes markdown javascript links, data:text/html links, and remote images inside neuron bodies", async () => {
    const dir = temp();
    await Bun.write(`${dir}/src/a.ts`, "export const a = 1;\n");
    const book = ledger(AbsolutePath.make(dir));
    await Effect.runPromise(
      book.mint({
        kind: "lesson",
        claim: "Markdown link boundary check.",
        subject: ["src/a.ts"],
        body: [
          "[xss](javascript:alert(1))",
          "",
          "[payload](data:text/html,<script>alert(1)</script>)",
          "",
          "![beacon](https://evil.example/pixel.png)",
        ].join("\n"),
      }),
    );

    const snap = await Effect.runPromise(snapshot(dir).pipe(Effect.provide(Process.layer)));
    const built = await composeBrain(snap, { kind: "brain" }, bundle);
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    const html = built.files["index.html"] ?? "";
    expect(html).not.toContain('href=\\"javascript:');
    expect(html).not.toContain('href=\\"data:text/html');
    expect(html).not.toContain('src=\\"https://evil.example/pixel.png\\"');
    expect(built.warnings.some((w) => w.includes("rendered as plain text"))).toBe(true);
  });

  test("refuses an unknown focus prefix instead of silently dropping it", async () => {
    const dir = temp();
    const snap = await Effect.runPromise(snapshot(dir).pipe(Effect.provide(Process.layer)));
    const built = await composeBrain(snap, { kind: "brain", focus: "0199deadbeef" }, bundle);
    expect(built.ok).toBe(false);
    if (!built.ok) expect(built.problem).toContain("0199deadbeef");
  });
});
