# Architecture: skills-system, agent-system, search

One section per capability, six parts each: usage, data, seams, module map,
rationale, fit. Every OpenCode source path is read at tag `v2.4.5`. Every
repository path is relative to the Spectre worktree.

---

## skills-system

Verdict: **keep** (2,110 model tokens: playbook 602, tool:skills 1,508).

### 1. Usage first

- "Find the playbook for a crash with no stack trace." → the model calls
  `tools.spectre.skills({ query: "crash with no stack trace" })` inside
  `execute`, gets `playbook-runtime-forensics` back with its summary, then calls
  `skill({ id: "playbook-runtime-forensics" })`.
- "What does `pr-canvas` expect as input?" → `tools.spectre.skills({ id:
  "pr-canvas" })` returns headings, the first 24 lines and the reference files,
  without loading the whole body.
- "List the playbooks." → `tools.spectre.skills({ category: "playbook" })`
  returns 25 id/summary/bodyTokens rows.

### 2. Data

- `Definition` = `Skill.Info` minus `content`/`description`, plus a required
  `description`, a `catalog` union (`push{group,trigger}`, `hub{summary}`,
  `pull{category,summary}`) and an optional `preload`.
- `LoadedSkill` = `Definition` + `content` read from `SKILL.md`.
- `tools.spectre.skills` takes a union of `InspectInput{id,previewLines}`,
  `SearchInput{query,tier?,group?,category?,limit?}` and
  `ListInput{tier?,group?,category?}`; it returns a union of
  `MatchedOutput{items: MatchedRow[]}`, `ListedOutput{items: ListedRow[]}`,
  `InspectedOutput{headings,preview,references,loadWith}` and
  `NotFoundOutput{suggestions}`. `MatchedRow` carries
  `id,tier,group?,category?,score,summary,description,bodyTokens`; every row's
  `bodyTokens` lets the model price a load before it pays for it.
- Flow: `load()` reads 85 bodies once and caches → `rankSkills(all, {query,…})`
  scores BM25 over three zones (id ×3, meta ×2, description ×1) → the tool
  serializes the top `limit` rows as JSON content and as a structured `output`.

### 3. Seams

- Registration: `ctx.skill.transform(editor => editor.add(info))` —
  `packages/plugin/src/effect/skill.ts` (`SkillEditor.add`).
- Delivery of the ID list: `renderCatalog(definitions)` is interpolated into the
  `spectre` agent's `system` (`agents/definitions/spectre.ts`), so it costs
  nothing unless that agent is selected.
- Tool: `ctx.tool.transform` + `editor.add`, declared
  `codemode: { idempotent: true }` so it is reachable at
  `tools.spectre.skills` and is not pinned — `packages/plugin/src/effect/tool.ts`.
- Skill tool wording: `ctx.session.hook("context")` rewrites the host `skill`
  tool's description per agent (`skills/catalog.ts:attachSkillToolContract`).
- Host index: the host renders `<available_skills>` from
  `SkillInstructions.load` (`packages/core/src/skill/instructions.ts`), and
  Spectre sets `autoinvoke: false` on 84 of 85 definitions so only `ripwire`
  appears there.

### 4. Module map

- `skills/definitions/<id>/index.ts` — one declaration per skill, plus `SKILL.md`.
- `skills/definitions/index.ts` — the ordered `definitions` array and `load()`;
  dies if a `SKILL.md` on disk is missing from the array.
- `skills/catalog.ts` — `renderCatalog` (1,272 measured tokens),
  `CATALOG_TOKEN_CAP = 1_500`, and the `skill` tool rewording hook.
- `skills/preload.ts` — up to 4 read-only workspace probes per prompt, 8,192
  aggregate bytes, framed as data.
- `tools/definitions/skills/index.ts` + `rank.ts` — the tool and its BM25.
- Deleted: nothing. Nothing in this capability duplicates a host module; it
  duplicates a host *behavior* (the index) at 5× lower cost.

### 5. Rationale

Problem: 85 skill descriptions are 13,882 tokens as a host index. Shape: push 33
trigger lines plus counts (1,272 tokens) and pay 1,508 for a Code Mode tool only
when the model needs to search; keep bodies on demand. Alternative that lost: let
the host index all 85 skills (`autoinvoke` left true) and drop the catalog and
the tool — 11,102 more always-on tokens for a flat list with no tier, rank,
inspect or body price. Tradeoff accepted: two things to maintain (the push list
and the tool) and 84 skills invisible unless the model reads the catalog or
queries the tool. First build: the tool's ranker plus the catalog renderer.
Measurement: `measure-skills-tool.ts` (hit@1 88.1%, held-out 81.3%) and the
token comparison above.

### 6. Fit

The current shape matches the sketch: the catalog is rendered from the same
`definitions` array that registers the skills, the tool reads the same array, and
the tiers are typed. What changes: nothing structural. The gap is the 43 skills
with no eval row, which is a fixture task, not an architecture change.

---

## agent-system

Verdict: **keep** (1,193 model tokens: spectre 173, sicko 583, operator 437).

### 1. Usage first

- The user asks to "turn Spectre on" → the `spectre` agent (mode `all`) is
  selected, bringing the mode rules and the skill catalog.
- A parent session spawns `operator` for a mechanical edit → the child runs
  without the hub bootstrap and without asking the user.
- The user asks to strip comments → `sicko` (mode `subagent`) reports only
  deletions and `MUST KILL` flags and writes no code.

### 2. Data

- `Definition` = `Omit<Partial<Agent.Info>, "permissions"> & Pick<Agent.Info,
  "id">`; the live record is a host `Agent.Info` with `id,name,request,system?,
  instructions?,description?,mode,hidden,color?,steps?,permissions`.
- Registration mutates each host record: `Object.assign(agent, definition)`,
  then `agent.permissions.push(...dataPermissions, brainDeny)`, and for
  `mnemonic` only, `agent.permissions.push(brainAllow)` after the deny.
- Flow: `ctx.agent.transform` → `editor.update(id, mutate)` → the host creates
  `Agent.Info.default(id)` if absent and runs `mutate` → the record is what
  `PermissionPolicy.configured()` reads for that session.

### 3. Seams

- `ctx.agent.transform(editor => editor.update(id, fn))` —
  `packages/plugin/src/effect/agent.ts`; the host's `update` creates a default
  for a missing id (`packages/core/src/agent.ts:80-85`).
- `Agent.Info.system` — `packages/schema/src/agent.ts`; the host uses it whole
  in place of the base prompt
  (`packages/core/src/session/model-request.ts:119-121`).
- `Agent.Info.permissions` — the schema array the policy flattens;
  `PermissionPolicy.fromRules` + `findLast` in
  `packages/core/src/permission/policy.ts`.
- Per-session policy: `packages/core/src/permission.ts:229-232` builds
  `fromRules(agent.permissions, session.permissions)` from the session's own
  agent, which is the boundary a subagent crosses.

### 4. Module map

- `agents/definitions/<id>.ts` — one prompt record per agent.
- `agents/definitions/definition.ts` — the `Partial<Agent.Info>` alias.
- `agents/index.ts` — the single `definitions` array, the data-root allow, the
  brain deny/allow ordering, and `agentIds`, which routing reads so it can never
  name an agent that is not registered.
- Deleted: nothing. The host supplies the record, mode, model and policy; this
  capability is prompt text plus two rule pushes.

### 5. Rationale

Problem: Spectre needs personas that behave differently without reimplementing
agent machinery. Shape: register three `Partial<Agent.Info>` records through the
host editor and push the one permission the host's defaults no longer grant. The
alternative that lost: separate config files under `opencode.json` — they cannot
participate in `agentIds`, and routing would have to duplicate the list.
Tradeoff accepted: `system` replaces the host base prompt, so these agents lose
the host's own tool-use guidance; `instructions` would append instead, but it was
not chosen. First build: the three prompts plus the data-root allow. Measurement:
7 permission tests and 1,193 tokens.

### 6. Fit

The current shape matches the sketch for registration and permissions. It does
not match on one point: all three use `system`. Switching `spectre` to
`instructions` is the open experiment (gap), because `instructions` is the host
capability that keeps the base prompt.

---

## search

Verdict: **keep** (8,478 model tokens: ripwire 6,701, look-first 262, tool:search
852, tool:ripwire 663).

### 1. Usage first

- "Where is the skill catalog rendered into the agent prompt?" → the model calls
  `spectre_search({ query })`; it returns `coverage="71"`, three files and the
  symbols inside them, not 573 matching lines.
- The model reaches for `grep("code-hygiene", include="*.ts")` → the guard sees a
  code-shaped pattern, asserts the read, rewrites the call to `spectre_search`
  and prefixes the answer with the sentinel explaining why.
- Before `git commit`, the model calls `tools.spectre.ripwire({ action: "check"
  })` → it runs `--quality-delta` and `--affected` over the edited files; if it
  does not, the land gate refuses the first commit.

### 2. Data

- `SearchInput` is one struct with `query,pattern,expand,kind,path,budget,page,
  fresh` plus four declared-but-ignored fields (`include,literal,caseSensitive,
  limit`) so a rerouted grep payload decodes.
- `SearchOutput` = `{tool:"spectre_search", verb:"for"|"grep"|"regex"|"expand",
  status:"answered"|"empty"|"partial"|"absent"|"refused", command, answer,
  rerouted?, reason, note?}`.
- Internal `Route` = `{kind:"task",task} | {kind:"literal",text} |
  {kind:"regex",pattern} | {kind:"expand",symbol}`; `Health` =
  `ready{binary,version} | absent{why} | stale{binary,version}`.
- Flow: `rootOf(ctx, sessionID)` → `scope(root, path)` refuses an escape →
  `ctx.permission.assert(read, [scoped])` → `probe()` → `routeOf(input)` →
  `run(root, argv(...))` spawns ripwire → on a task with `<50%` coverage it runs
  a second `--limit=40` pass and merges → `recordLegendSeen` + `rerouted` sentinel.

### 3. Seams

- Tool registration: `ctx.tool.transform` + `editor.add` (search is
  `codemode: false`, so it is a direct `spectre_search`; ripwire is
  `codemode: true`) — `packages/plugin/src/effect/tool.ts`.
- Reroute: `ctx.tool.hook("execute.before", …)` mutates `event.input` and
  `event.tool`; the host then resolves `tools.get(event.tool)` at
  `packages/core/src/tool.ts:390`, and namespaced ids are
  `<namespace>_<name>` (`packages/core/src/tool/runtime.ts:349-352`), so
  `spectre_search` is a real key.
- Request catalogue: `ctx.session.hook("context")` moves the `grep` entry to
  `ripgrep` and mutates it in place; the host matches renamed definitions by
  object identity (`packages/core/src/session/model-request.ts:282-316`).
- Permission: `ctx.permission.assert` —
  `packages/plugin/src/effect/permission.ts`.
- Durable nudge: `ctx.session.instructions.entry` —
  `packages/plugin/src/effect/session.ts`.
- Storage: `ctx.storage` for the legend/seen state; `ctx.location.directory` for
  the root.

### 4. Module map

- `tools/definitions/search/index.ts` — input/output schemas, routing, widening,
  the tool itself.
- `contract.ts` — the four texts (rule, search, ripgrep, ripwire), the sentinel,
  and the two refusals.
- `policy.ts` — pure decision: `decide`, `decideShunt`, `decideShellRead`;
  never touches the host.
- `apply.ts` — appliers: permission asserts, the tool rename, the catalogue, the
  end-of-work sync.
- `catalogue.ts` — the `shape` that renames `grep` to `ripgrep` in the request
  draft.
- `policy.ts`/`signals.ts`/`run.ts`/`probe.ts`/`root.ts`/`shunt.ts`/`measure.ts`/
  `legend.ts`/`state.ts`/`binary.ts`/`agents.ts` — the rest of the pipeline.
- `ripwire.ts` — the `tools.spectre.ripwire` tool.
- Deleted: nothing. The lexical path is the host `grep`; Spectre does not
  reimplement it, it renames and reroutes it.

### 5. Rationale

Problem: a symbol question and a literal question are different, and the host has
only the literal one. Shape: a direct `spectre_search` over the external ripwire
index, a guard that reroutes code-shaped grep and shell searches into it, and a
catalogue that renames the host `grep` to `ripgrep` so the model is told which
instrument answers which question. Alternative that lost: add a separate
`ripsearch` tool and hope the model chooses it — the eval and the guard exist
because it does not. Tradeoff accepted: the reroute depends on two undocumented
host internals (mutated `event.tool`, identity-matched renamed definitions), and
the ripwire skill body is 6,701 tokens. First build: `spectre_search` plus the
`--for` route. Measurement: 348 unit tests, the live 0.7.0 answer at coverage
71%, and the token split above.

### 6. Fit

The current shape matches the sketch: routing, widening, refusals and the
catalogue are separated from the host appliers, and the guard is a pure decision
plus a thin apply. What is not proven is the live seam — the reroute runs through
host internals that are read from source, not exercised end-to-end at 2.4.5.
