# Playbook nocturna issues

Turn a finished Nocturna audit into GitHub issues a maintainer can act on.
`tools.spectre.issues` owns the labels, the deduplication key, the five-issue cap,
the redaction, and the audit artifact. You decide which findings have a verified
root cause and a concrete fix.

## Start

1. Run the audit
2. Keep the verified findings
3. Dry-run the render
4. File the issues

## Phase A: Run the audit

Call `tools.spectre.nocturna({})`. Inspect the top five to eight sessions by
`anomalyScore`. Cross-check papercuts and source. Mark every audited session.

Confirm `sessions`, `unreadable`, and `papercuts.openGroups` in the collect
output before you file anything. If the papercut rollup fails, report the gap
and stop. If the audit tool fails, report the error and stop. Do not file from an
audit you did not read.

## Phase B: Keep the verified findings

Keep only findings with a source-verified root cause and a concrete fix. Drop
hypotheses, low-severity polish, cross-project papercuts, and anything whose
evidence is only a transcript impression. Keep at most five and rank them by
severity, then by measured waste.

Read the path or symbol you name in `rootCause` and confirm it contains the
trigger, rule, or defect. Drop the finding when the source does not match. If a
finding has no repo-relative root cause, keep it in the audit report and do not
file it.

Use one stable `key` per defect:
`<category>:<repo-relative path>#<symbol-or-rule>`.

## Phase C: Dry-run the render

Call `tools.spectre.issues({ action: "dry-run", repo, issues })`. Read
`rendered` and confirm every title, label, and body. Confirm the body carries
the `nocturna-key` marker and no `ses_` ID or absolute home path.

If the call fails, report the error message and stop. Do not call `file` with
the same payload.

## Phase D: File the issues

Call `tools.spectre.issues({ action: "file", repo, issues })`. Read `created`,
`skipped`, and `artifact`. Confirm `created` holds at most five entries and
every URL points at an issue in the intended repository.

If the tool fails, report its message and keep the findings in the audit report.
Do not invent a second issue in prose.

## Opt-in weekly audit

When the user asks to schedule the audit, create a weekly code-gated automation:

```js
await tools.automation.create({
  name: "nocturna-audit",
  trigger: { type: "cron", cron: "0 9 * * 1" },
  action: {
    type: "code",
    code: `const out = await tools.spectre.nocturna({ action: "collect", limit: 1 });
if (!out.output) return;
const pc = out.output.papercuts || {};
const pending = (out.output.sessions || []).length + (out.output.unreadable || []).length + (pc.openGroups || 0);
if (pending === 0) return;
return { send: { prompt: "Run playbook-nocturna-issues. The scheduled Nocturna audit finds pending sessions or papercuts." } };`,
  },
  expires: "in 30 days",
})
```

The code action costs no model call when the window holds no pending session or papercut.
Set `expires` to the watch window, and delete the automation when the watch ends. The
playbook stays user-invoked by default.

## Outputs

The created issue URLs, the skipped keys with reasons, and the artifact path.
