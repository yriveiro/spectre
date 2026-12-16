import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import type { Review } from "../../tools/definitions/canvas/contract";
import type { Evidence } from "../../tools/definitions/canvas/diff/evidence";
import { prPlan } from "../../tools/definitions/canvas/producers/pr";

const pr = (evidence: Parameters<typeof prPlan>[0], review: Review): ComposedPlan => {
  const planned = prPlan(evidence, review);
  if (planned._tag === "Failure") return { ok: false, problem: primaryMessage(planned.failure) };
  return composePlan(planned.success);
};

import { attachAssets, type D3Resolver } from "../../tools/definitions/canvas/assets";
import type {
  DiagramContent,
  DiagramDocument,
  PageContent,
  ReportContent,
  ReportDocument,
} from "../../tools/definitions/canvas/contract";
import { renderPlan } from "../../tools/definitions/canvas/document";
import { primaryMessage } from "../../tools/definitions/canvas/problem";
import { diagramPlan, pagePlan, reportPlan } from "../../tools/definitions/canvas/render/documents";
import { verifyPlan } from "../../tools/definitions/canvas/verify";
import { type ComposedPlan, composePlan, normalized } from "./helpers";

const report = (content: ReportContent): ComposedPlan => {
  const planned = reportPlan(normalized<ReportDocument>(content));
  return planned._tag === "Failure"
    ? { ok: false, problem: primaryMessage(planned.failure) }
    : composePlan(planned.success);
};

const diagram = (content: DiagramContent): ComposedPlan => {
  const planned = diagramPlan(normalized<DiagramDocument>(content));
  return planned._tag === "Failure"
    ? { ok: false, problem: primaryMessage(planned.failure) }
    : composePlan(planned.success);
};

const pageEffect = (content: PageContent, d3: D3Resolver) =>
  Effect.gen(function* () {
    const doc = normalized<PageContent>(content);
    const planned = pagePlan(doc as never);
    if (planned._tag === "Failure")
      return { ok: false as const, problem: primaryMessage(planned.failure) };
    const html = renderPlan(planned.success);
    const attached = yield* attachAssets(planned.success, { "index.html": html }, d3);
    if (attached._tag === "Failure")
      return { ok: false as const, problem: primaryMessage(attached.failure) };
    const checked = verifyPlan(planned.success, attached.success.files, {
      notices: attached.success.notices,
      attached: attached.success.attached,
    });
    if (checked._tag === "Failure")
      return { ok: false as const, problem: primaryMessage(checked.failure) };
    return {
      ok: true as const,
      title: String(planned.success.title),
      files: checked.success.files,
      warnings: checked.success.warnings.map((one) => one.message),
    };
  });

import { designViolations } from "../../tools/definitions/canvas/render/design";
import {
  linkRfcsInMarkdown,
  linkRfcsInText,
  rfcUrl,
  unlinkedRfcReferences,
} from "../../tools/definitions/canvas/render/rfc";

const LINK_9113 = "https://www.rfc-editor.org/rfc/rfc9113.html";
const LINK_7541 = "https://www.rfc-editor.org/rfc/rfc7541.html";

describe("rfc links", () => {
  test("linkRfcsInText links bare mentions and escapes the rest", () => {
    expect(linkRfcsInText("HTTP/2 (RFC 9113) with <TLS>")).toBe(
      `HTTP/2 (<a href="${LINK_9113}">RFC 9113</a>) with &lt;TLS&gt;`,
    );
    expect(linkRfcsInText("RFC7541 and rfc 9113")).toBe(
      `<a href="${LINK_7541}">RFC 7541</a> and <a href="${LINK_9113}">RFC 9113</a>`,
    );
    expect(rfcUrl("9113")).toBe(LINK_9113);
  });

  test("linkRfcsInMarkdown links prose and skips code and existing links", () => {
    const source = [
      "HTTP/2 (RFC 9113) uses [HPACK](https://example.test/hpack).",
      "",
      "Inline `RFC 7541` stays code.",
      "",
      "```text",
      "RFC 7541",
      "```",
      "",
      "Already [RFC 9113](https://www.rfc-editor.org/rfc/rfc9113.html).",
    ].join("\n");
    const linked = linkRfcsInMarkdown(source);
    expect(linked).toContain(`[RFC 9113](${LINK_9113})`);
    expect(linked).toContain("Inline `RFC 7541` stays code.");
    expect(linked).toContain("```text\nRFC 7541\n```");
    expect(linked.match(/rfc9113\.html/g)?.length).toBe(2);
    expect(linked).not.toContain("[RFC 7541]");
  });

  test("unlinkedRfcReferences ignores links, code, scripts, and SVG", () => {
    const linked = `<p>See <a href="${LINK_9113}">RFC 9113</a></p><code>RFC 7541</code><script>const x = "RFC 9113";</script>`;
    expect(unlinkedRfcReferences(linked)).toEqual([]);
    expect(unlinkedRfcReferences("<p>HTTP/2 RFC 9113 and RFC7541</p>")).toEqual([
      "RFC 9113",
      "RFC 7541",
    ]);
  });
});

describe("canvas RFC citations", () => {
  test("a report links an RFC mention and passes the design check", () => {
    const result = report({
      kind: "report",
      title: "HTTP/2 framing",
      markdown: "## Framing\n\nHTTP/2 (RFC 9113) sends binary frames. HPACK comes from RFC 7541.",
    });
    if (!result.ok) throw new Error(result.problem);
    const html = result.files["index.html"] ?? "";
    expect(html).toContain(`<a href="${LINK_9113}">RFC 9113</a>`);
    expect(html).toContain(`<a href="${LINK_7541}">RFC 7541</a>`);
    expect(designViolations(html)).toEqual([]);
  });

  test("a diagram takeaway and caption link an RFC mention", () => {
    const result = diagram({
      kind: "diagram",
      title: "HTTP/2 stack",
      takeaway: "HTTP/2 (RFC 9113) runs over TLS with ALPN.",
      mermaid: "flowchart LR\n  A --> B",
      caption: "Header compression follows RFC 7541.",
    });
    if (!result.ok) throw new Error(result.problem);
    const html = result.files["index.html"] ?? "";
    expect(html).toContain(`<a href="${LINK_9113}">RFC 9113</a>`);
    expect(html).toContain(`<a href="${LINK_7541}">RFC 7541</a>`);
    expect(designViolations(html)).toEqual([]);
  });

  test("a composed page with an unlinked RFC refuses", () => {
    const html = `<!doctype html><html lang="en" data-design-system="spectre-canvas"><head><title>T</title></head><body><p>See RFC 9113.</p></body></html>`;
    expect(designViolations(html).some((one) => one.rule === "canvas/rfc-link")).toBe(true);
  });

  test("a freeform page warns about an unlinked RFC", async () => {
    const source = `<!doctype html><html lang="en"><head><title>T</title></head><body><p>See RFC 9113.</p></body></html>`;
    const result = await Effect.runPromise(
      pageEffect({ kind: "page", title: "T", html: source }, () =>
        Effect.succeed({ ok: true as const, value: { version: "7.9.2", content: "" } }),
      ),
    );
    if (!result.ok) throw new Error(result.problem);
    expect(result.warnings.some((one) => one.includes("canvas/rfc-link"))).toBe(true);
  });

  test("a PR point text links an RFC mention and passes the design check", () => {
    const evidence: Evidence = {
      token: "pr-7-c002efd-abcdef",
      directory: "/tmp/evidence",
      subject: {
        kind: "pull-request",
        number: 7,
        repository: "yriveiro/spectre",
        url: "https://github.com/yriveiro/spectre/pull/7",
        title: "RFC links",
        author: "yriveiro",
        state: "open",
        headSha: "c002efd",
        baseRef: "main",
        headRef: "rfc-links",
        additions: 1,
        deletions: 0,
        changedFiles: 1,
        isDraft: false,
        body: "",
      },
      files: [
        {
          status: "read",
          index: 1,
          path: "src/a.ts",
          additions: 1,
          deletions: 0,
          rows: [
            { kind: "hunk", header: "@@ -1,1 +1,2 @@" },
            { kind: "context", old: 1, new: 1, text: "one" },
            { kind: "added", new: 2, text: "two" },
          ],
        },
      ],
      cross: {
        kind: "matched",
        parsed: { files: 1, additions: 1, deletions: 0 },
        reported: { files: 1, additions: 1, deletions: 0 },
      },
      problems: [],
      rows: [],
    };
    const review: Review = {
      summary: "The page links RFC 9113 in prose.",
      groups: [{ heading: "Core", paths: ["src/a.ts"] }],
      points: [
        {
          kind: "change",
          text: "Links RFC 9113 in the point text.",
          at: { path: "src/a.ts", side: "head", line: 2 },
        },
      ],
    };
    const result = pr(evidence, review);
    if (!result.ok) throw new Error(result.problem);
    const html = result.files["index.html"] ?? "";
    expect(html).toContain(`<a href="${LINK_9113}">RFC 9113</a>`);
    expect(designViolations(html)).toEqual([]);
  });
});
