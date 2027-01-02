# GitHub Projects

Work a GitHub Projects board through issues, sub-issues, and issue dependencies. Use `tools.spectre.issues` to read state and set Project Status. Use `tools.spectre.pr` to open the pull request that closes a task. Use `gh` and the REST API for links the Spectre tools do not expose. `playbook-opening-a-pr` owns pull request mechanics. This skill owns board linkage and closing triggers only.

## Start

1. Map
2. Link
3. Board
4. Close
5. Verify

## Phase A: Map

Give each initiative, epic, and task exactly one issue. Create fleet issues with `gh issue create`. Reserve the `file` action of `tools.spectre.issues` for audit findings. Put the outcome, acceptance criteria, scope, deliverable, and required quality skill ids in the issue body. Read an issue back with `tools.spectre.issues({ action: "view", number })` before you link it.

## Phase B: Link

Link epics as sub-issues of initiatives. Link tasks as sub-issues of epics. The REST call takes the child database id, never its number:

```sh
gh api repos/{owner}/{repo}/issues/{parent}/sub_issues -X POST -F sub_issue_id=<child-id>
```

On `gh` 2.94 or later, `gh issue edit <parent> --add-sub-issue <child>` does the same link. Record each dependency as a blocked-by link on the dependent issue:

```sh
gh api repos/{owner}/{repo}/issues/{issue}/dependencies/blocked_by -X POST -F issue_id=<blocker-id>
```

A parent holds at most 100 sub-issues. One direction of dependencies holds at most 50 issues. Verify the links with `gh issue view <number> --json parent,subIssues,blockedBy,blocking`.

## Phase C: Board

Add each issue to the project. Sub-issues inherit the project of their parent by default. Set the single-select Status field with `tools.spectre.issues({ action: "project", number, project, field: "Status", value })`. Read the project Workflows page before you rely on an automation. Two built-in workflows matter here. Item closed sets Status to Done. Auto-close issue closes an issue when its Status reaches Done. Pick one direction per project and state the pick in your handback. The auto-add sub-issues workflow imports children into the project.

## Phase D: Close

Close a task through its pull request. Open the pull request with `tools.spectre.pr` and pass `closes: [<task-number>]`. The tool renders `Fixes #<n>` in the Summary. GitHub honors the keyword only on a pull request that targets the default branch. A stacked pull request with a non-default `base` leaves the keyword inert. The issue then closes when the stack lands on the default branch. Name that landing point in the handback.

Parents close through a repository workflow, never through Spectre calls. The workflow runs on `issues: [closed]` with `issues: write` permission. It reads the parent of the closed issue. It closes the parent as completed only when the parent has sub-issues and every sub-issue is closed as completed. It then repeats the check one level up in the same run. A close made with the workflow token starts no new run, so the walk must happen in one run. A child closed as not planned blocks the cascade. Triage that child instead of forcing the parent closed.

Use the `close` action of `tools.spectre.issues` only for a direct manual closure of that one item. Post a `communication`-shaped comment with the reason. Never loop that action up a hierarchy.

## Phase E: Verify

Re-read the task, its parent, and its grandparent with `tools.spectre.issues({ action: "view", number })`. Report the state GitHub returns for each level. An open parent after its last child closed means the cascade workflow is missing or disabled. Report that gap as a problem. Do not close the parent from Spectre to hide it.
