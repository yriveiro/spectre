# Working on `tools/`

Read this before changing a tool's `input` schema, `output` schema, or `options`.

## Schema rules

OpenCode 2.6.0 runs two separate steps on every tool schema (`packages/core/src/tool/runtime.ts`):

1. `Schema.toJsonSchemaDocument` emits the JSON Schema shown to the model (`runtime.ts:291`). For `Schema.Int`, the host strips Effect's safe-integer `minimum` and `maximum` bounds (`runtime.ts:319-320`).
2. `Schema.decodeUnknownEffect` validates the incoming JSON payload at call time (`runtime.ts:168`).

Because JSON Schema only describes the tool while Effect's decoder enforces the runtime type, **never use a schema whose TypeScript type is a class instance**. A JSON payload cannot carry an instance, even when JSON Schema advertises `{"type":"string"}`. `test/tools/schema-boundary.test.ts` walks every registered tool's `input` and `output` and fails on `Schema.URL`, `Schema.Date`, `Schema.BigInt`, `Schema.Uint8Array`, `Schema.URLSearchParams`, and `Schema.FormData`.

| Schema | JSON Schema shown to model | JSON input at call time |
| ------ | -------------------------- | ----------------------- |
| `Schema.String`, `Number`, `Boolean` | primitive | accepted |
| `Schema.Literals([...])` | enum | accepted |
| `Schema.Struct`, `Schema.Array`, `Schema.Union`, `Schema.Json` | object / array / union | accepted |
| `Schema.optionalKey` | optional field | accepted |
| `Schema.optional` | optional field with a null union | accepted; `undefined` encodes as `null` |
| `Schema.Int`, `Schema.Finite`, `Schema.Natural`, `Schema.NonEmptyString` | integer / number / string | accepted and validated |
| `Schema.Trim` | `{"type":"string"}` | accepted and trimmed |
| `Schema.String.pipe(Schema.refine(...))` | `{"type":"string"}` | accepted and validated |
| `Schema.URL`, `Schema.Date`, `Schema.BigInt`, `Schema.URLSearchParams`, `Schema.Uint8Array`, `Schema.FormData` | string or array | **refused** |

Follow three rules when declaring schemas:

- **Prefer primitives and literals.** Use `Schema.String`, `Schema.Number`, `Schema.Int`, `Schema.Literals([...])`, and `Schema.optionalKey` for optional wire fields. `Schema.optional` advertises a null union to the model and encodes `undefined` as `null` at `effect@4.1.0` (measured).
- **Brands may sit in tool schemas.** A brand emits the wrapped schema as JSON Schema and accepts plain JSON at decode (measured on `effect@4.1.0`). A brand inherits the wrapped schema's checks: `Worktree.StrategyID` wraps `Schema.Trim` and trims at decode.
- **Use a `Schema.Union` of `Schema.Struct`s for multi-outcome outputs.** Give each outcome its own struct so impossible fields do not exist on the type.

## Host singletons and `Tool.Error`

OpenCode redirects only `effect` and `@opencode/plugin` to its own runtime (`@opencode/plugin/dist/runtime-modules.js` at 2.6.0). It does not redirect `@opencode/schema`.

The host checks `error instanceof Tool.Error` (`packages/core/src/tool/runtime.ts:100-119`). If a tool throws `Tool.Error` imported from `@opencode/schema`, `instanceof` fails and the host drops `metadata` and `error`.

- Import `Tool` and every barrel-re-exported domain from `@opencode/plugin/effect` (see `@opencode/plugin/dist/effect/index.d.ts`).
- Import `AbsolutePath`, `Session`, `SessionMessage`, `Goal`, and `Money` from `@opencode/schema/*` because the barrel does not re-export them.

## `Tool.Options` and Code Mode paths

Tools registered through `ctx.tool.transform` join the same registry as builtins. `Tool.Options` controls how the model reaches a tool:

| Options | Call path |
| ------- | --------- |
| `codemode: false` | direct tool call by name |
| `codemode` unset or `true`, no `namespace` | `tools.<name>` in Code Mode |
| `codemode` unset or `true`, `namespace: "spectre"` | `tools.spectre.<name>` in Code Mode |

- **Set `namespace: "spectre"` on every Spectre tool.** `test/tools/reachable.test.ts` fails if any registered tool omits it.
- **Pin nothing.** `namespaceBlocks` (`packages/core/src/codemode/catalog.ts:82-102`) lists every namespace with its description and only its pinned tool signatures, leaving unpinned namespace tools to `search(...)` (unpinned top-level tools share a separate `BUDGET = 2_000` token cap at `catalog.ts:141-163`). `test/tools/catalog-routing.test.ts` asserts no `tools.spectre.*` sets `codemode.pinned`, and `tools/index.ts` carries the inventory in the `spectre` namespace description instead. Pinning is a deliberate token spend, not a default.
- **Set `codemode.idempotent: true` on read-only tools.** It marks a call safe to interrupt at a Code Mode suspend and run again on resume. A tool that writes, opens a pull request, or spends a model call leaves it off.
- **Keep line one of `description` short.** `test/tools/catalog-routing.test.ts` enforces a 120-character first line and a 30 to 95 word description. The catalog itself truncates a first line at 2,000 characters (`DESCRIPTION_LIMIT`). The ranking target is 40 to 85 words, and field contracts go in `.annotate({ description })`.
- **Treat `options.permission` as a visibility label, not a security boundary.** OpenCode checks `options.permission` when building the catalog (`isActionDenied` in `packages/core/src/permission/policy.ts:193`, `packages/core/src/tool.ts:659,834-844`), not when running `execute`. Keep read and write actions in one tool (like `tools.spectre.worktrees`), enforce refusals in `execute`, and call `ctx.permission.assert` when an action needs user approval.
- **Subagents inherit the same registry.** No extra grant is needed for subagents beyond their permission ruleset.

## Verify schema and reachability

`bun run check` runs every gate in this file. `bun run typecheck` alone does not catch runtime decode refusals. Check Effect's decoder and JSON Schema output locally on the pinned `effect@4.1.0`:

```js
import { Schema } from "effect";
Schema.toJsonSchemaDocument(MyInput).schema;
Schema.decodeUnknownOption(MyInput)(samplePayload)._tag; // "Some"
```

Local decoding proves the schema accepts JSON payloads. To prove live registration and reachability, follow `VERSIONING.md`. Remove `"github:yriveiro/spectre"` from `~/.config/opencode/opencode.jsonc` first so the cached copy does not shadow your checkout.

To prove a Code Mode suspend or resume, follow `VERSIONING.md`, "Verifying Code Mode suspend and resume". A `codemode.idempotent` call re-runs after a suspend. A `Tool.durable` call reconnects through its JSON `data`. Only a host started with `experimental.full_codemode` saves the script at a handoff.

For `tools.spectre.prose` dictionary export format, see `tools/definitions/prose/DICTIONARY.md`.
