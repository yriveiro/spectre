import { describe, expect, test } from "bun:test";
import { canvasPlan, rawPlan, renderPlan } from "../../tools/definitions/canvas/document";
import { problemMessage } from "../../tools/definitions/canvas/problem";
import { DESIGN_SYSTEM_ID } from "../../tools/definitions/canvas/render/design";
import { verifyPlan } from "../../tools/definitions/canvas/verify";

describe("document plan", () => {
  test("renders a canvas plan through the shared shell", () => {
    const plan = canvasPlan({ title: "Ledger review", body: "<p>Two findings.</p>" });
    const html = renderPlan(plan);

    expect(plan.frame).toBe("canvas");
    expect(plan.mode).toBe("designed");
    expect(html).toContain("<!doctype html>");
    expect(html).toContain(`data-design-system="${DESIGN_SYSTEM_ID}"`);
    expect(html).toContain("<title>Ledger review</title>");
    expect(html).toContain("<p>Two findings.</p>");
  });

  test("renders a raw page plan as authored", () => {
    const html =
      '<!doctype html><html lang="en"><head><title>Custom</title></head><body><p>x</p></body></html>';
    const plan = rawPlan({ title: "Custom", html });

    expect(plan.frame).toBe("raw");
    expect(plan.mode).toBe("freeform");
    expect(renderPlan(plan)).toBe(html);
  });
});

describe("verify plan", () => {
  test("seals a valid designed page and reports a receipt", () => {
    const plan = canvasPlan({ title: "Ledger review", body: "<p>Two findings.</p>" });
    const files = { "index.html": renderPlan(plan) };
    const checked = verifyPlan(plan, files);

    expect(checked._tag).toBe("Success");
    if (checked._tag === "Failure") throw new Error(problemMessage(checked.failure));
    expect(checked.success.entry).toBe("index.html");
    expect(checked.success.files).toBe(files);
    expect(checked.success.receipt.checked).toContain("entry");
    expect(checked.success.receipt.checked).not.toContain("doctype");
    expect(checked.success.receipt.checked).not.toContain("title");
    expect(checked.success.receipt.bytes).toBe(Buffer.byteLength(files["index.html"]!, "utf8"));
  });

  test("refuses an unsafe link in a designed page", () => {
    const plan = canvasPlan({
      title: "Unsafe",
      body: '<a href="javascript:alert(1)">bad</a>',
    });
    const files = { "index.html": renderPlan(plan) };
    const checked = verifyPlan(plan, files);

    expect(checked._tag).toBe("Failure");
    if (checked._tag === "Success") throw new Error("expected refusal");
    expect(checked.failure.diagnostics[0]?.code).toBe("canvas/unsafe-link");
    expect(checked.failure.diagnostics[0]?.message).toContain("javascript:alert(1)");
  });

  test("refuses a designed page that drifts from the design system", () => {
    const plan = canvasPlan({
      title: "Drift",
      body: '<p style="color: #ff0000">red</p>',
    });
    const files = { "index.html": renderPlan(plan) };
    const checked = verifyPlan(plan, files);

    expect(checked._tag).toBe("Failure");
    if (checked._tag === "Success") throw new Error("expected refusal");
    expect(checked.failure.diagnostics[0]?.message).toContain(
      "the page breaks the Spectre canvas design system",
    );
  });

  test("warns about a dead in-page anchor in a raw page", () => {
    const html =
      '<!doctype html><html lang="en"><head><title>Raw</title></head><body><a href="#nope">x</a></body></html>';
    const plan = rawPlan({ title: "Raw", html });
    const files = { "index.html": html };
    const checked = verifyPlan(plan, files);

    expect(checked._tag).toBe("Success");
    if (checked._tag === "Failure") throw new Error(problemMessage(checked.failure));
    expect(checked.success.receipt.warnings.some((one) => one.message.includes("#nope"))).toBe(
      true,
    );
    expect(checked.success.receipt.checked).toContain("doctype");
    expect(checked.success.receipt.checked).toContain("title");
  });

  test("refuses a missing local asset", () => {
    const html =
      '<!doctype html><html lang="en"><head><title>Raw</title><link rel="stylesheet" href="vendor/missing.css"></head><body></body></html>';
    const plan = rawPlan({ title: "Raw", html });
    const checked = verifyPlan(plan, { "index.html": html });

    expect(checked._tag).toBe("Failure");
    if (checked._tag === "Success") throw new Error("expected refusal");
    expect(checked.failure.diagnostics[0]?.code).toBe("canvas/asset-missing");
    expect(checked.failure.diagnostics[0]?.message).toContain("vendor/missing.css");
  });
});
