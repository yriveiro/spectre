# code-hygiene

The hygiene pass for comments in code. Spawn @sicko. Act on accepted findings.

Defer to the fresh perspective it brings. It judges the comments. You fix them.

A comment in code is the record of a meaning the code failed to express, so this
pass is about custody rather than taste. `grammar` owns the prose in a document,
`communication` owns the shape of a reply, and neither is in scope here.

Requires Code Mode. Step 1 is the check, and the audit in step 3 runs on a Code
Mode tool that has no other surface.

## Steps

1. Prove the audit tool runs, before anything else. Call it once, on one file
   you know has a comment in it:

   ```js
   const smoke = await tools.spectre.comments({ targets: ["<any source file>"] })
   ```

   A page comes back with `scanned` at least 1. Do not go further if it does
   not or the file is in `unsupported`. If `execute` is missing from your tool
   list, or `search()` has no `spectre` namespace, or the call errors, then Code
   Mode is off or this plugin is not the copy that got loaded: say which of the
   two it is and stop. Do not substitute grep, and do not spawn Sicko first. Its
   report cannot be audited without this, and a report nobody can audit is
   worse than no report.

2. Route the model before you spawn Sicko. Load `model-router` and call
   `tools.spectre.routing({ profile: "search" })`. If that returns no row, call
   `tools.spectre.routing({ task: "<the comment audit scope>" })` instead. Follow
   `model-router` on `setup`, `declined`, or `problems`.

   Spawn Sicko with the `subagent` tool. Set `agent` to `sicko`, which is the
   agent id, not the persona name, and do not replace it with `profile.agent`.
   Pass the selected row's `model.ref` as `model`. Pass the scope in `prompt`:
   the caller's files or diff, or the working-tree diff against the base branch,
   default `main`. Set `description` to a short phrase naming the scope. Keep the
   `sessionID` the spawn returns. Do not restate its rules. The keep list is its
   own.

   The tool is `subagent` and the argument is `agent`. There is no other way to
   spawn an agent, so if the name you reach for is not `subagent`, name the tool
   you actually have and stop.

3. Vet the report before acting on any of it. Sicko applied the keep list and
   its own procedure before reporting, so do not re-apply them and do not invent
   a second rulebook. Reject the calls it got wrong:

   - any edit to application code
   - a scope escape
   - a deletion the keep list protects
   - a `MUST KILL` whose stated reason is wrong
   - a flag that treats kept intentional code as guilty

   Do not restore a comment it killed.

   Audit what it missed, then judge anything new with the same keep list it
   used:

   ```js
   const audit = await tools.spectre.comments({ targets: ["<scope>"] })
   ```

   It returns the hits, not a report to read whole: `hits` is a page of
   `{file, line, kind, text}`, and `total`, `suppressions` and `scanned` count
   the whole scope, so you can narrow before reading a thing. Page the rest with
   `offset` and `limit` while `truncated` is true. `errors` names a target it
   could not scan. Narrow and retry it, or report it open. `unsupported` names
   a direct file whose language has no lexer. Narrow to a supported source file,
   or report it open instead of reading its zero hits as clean. `empty` names a
   target with nothing in it. `empty: []` with `total: 0`, `unsupported: []`, and
   `errors: []` means you scanned nothing: the scope resolved to no targets,
   which is a bug in the scope, not a clean audit. Fix the scope and call it
   again.

   Filter the hits down to what the report did not cover and judge those. The
   inventory is an inventory: it cannot apply the keep list, so every hit it
   returns still goes through it.

   Revert, then send the rejection back to the same Sicko session with the
   failure named. Keep the `sessionID`, name the defect, and do not spawn a
   second Sicko. Reject a second, report it open, and fail this skill.

4. Fix the accepted flags with the remedy Sicko named. Rename, extract, add a
   type, or restructure until the behavior is obvious without prose. `edit` for a
   bounded change, `apply_patch` when the fix spans hunks. If a fix needs a shape
   rather than a change, sketch it once for the accepted set and stop at the
   sketch. Step 5 implements.

5. Implement the smallest root-cause fix in scope, and remove every named
   workaround. If the root cause is out of scope, land the smallest in-scope fix
   and report the rest open. `principle-hygiene` guides the intent. It does not
   authorize widening the fence or fixing instances outside it. Never bolt on a
   symptom guard.

6. A comment that claims a constraint, such as `do not remove`, `do not change
   wording`, or `talk to X before changing`, is not a keep on its own. Judge it
   with the
   same keep list. If it survives, offer the cheapest in-scope encoding: a type
   constraint, a runtime check, a test, or a CI lint. Name which one and what it
   would assert.

   Then wait for approval with the `question` tool. Unattended runs and evals
   need the caller's pre-approval instead. If approved, encode it and then delete
   the comment. If not, delete the comment, report the constraint open, and
   sketch the out-of-scope work.

7. Report what you deleted, the comments you restored, follow-ups, sketches, fixes,
   encoding offers, encodings, unenforced constraints, and any other open work.
