# OpenCode plugin API diff: v2.0.0 → v2.4.5

Source of truth: `git show v2.0.0:<path>` and `git show v2.4.5:<path>` in `anomalyco/opencode`. Nothing here is read from a working tree.

100 changes: 78 added, 10 removed, 12 changed. 15 are breaking. 6 changelog claims are recorded as gaps in `api-diff.json`.

`impact` values in `api-diff.json` are taxonomy capability names, and only when Spectre has a matching capability. A change with no grounded Spectre capability carries `[]`.

## Breaking changes at a glance

| Symbol | File | Why it breaks |
| --- | --- | --- |
| `Context.catalog` | `packages/plugin/src/effect/plugin.ts` | field removed; use `ctx.provider` + `ctx.model` |
| `CatalogDomain` | `packages/plugin/src/effect/catalog.ts` | module removed |
| `PermissionDomain.rules` | `packages/plugin/src/effect/permission.ts` | `rules` dropped from the `PermissionApi` pick |
| `SessionCompactionResult.providerState` | `packages/plugin/src/effect/session.ts` | renamed to `native` |
| `SessionDomain.rename` | `packages/plugin/src/effect/session.ts` | removed; `update` replaces it |
| `VcsDomain.branches` | `packages/plugin/src/effect/vcs.ts` | moved to `branch.list` |
| `Tool.Context.tool` | `packages/schema/src/tool.ts` | new required field for any code that constructs a context |
| `Agent.Info.default` permissions | `packages/schema/src/agent.ts` | `external_directory: ask` no longer in the default ruleset |
| `Skill.Info.location` | `packages/schema/src/skill.ts` | renamed `path` |
| `Skill.Info.slash` | `packages/schema/src/skill.ts` | removed |
| `Worktree.CreateInput.projectID` | `packages/schema/src/worktree.ts` | new required field |
| `Worktree.CreateInput.strategy` | `packages/schema/src/worktree.ts` | removed |
| `Worktree.RemoveInput.projectID` | `packages/schema/src/worktree.ts` | new required field |
| `@opentui/core`, `@opentui/solid` | `packages/plugin/package.json` | peer range `>=0.5.10` → `>=0.8.0` |
| `@opencode/ai` exports | `packages/ai/package.json` | wildcard subpaths removed; Effect API at `@opencode/ai/effect` |

## Plugin context (`packages/plugin/src/effect/plugin.ts`)

```diff
 export interface Context {
   readonly app: App
   readonly location: Location.Info
   readonly options: PluginOptions
   readonly agent: AgentDomain
   readonly aisdk: AISDKDomain
-  readonly catalog: CatalogDomain
   readonly command: CommandDomain
+  readonly credential: Pick<CredentialApi<unknown>, "activate">
   readonly event: EventDomain
   readonly experimental: {
     readonly terminal: Pick<ExperimentalApi<unknown>["persistentPty"], "read">
+    readonly generate: Omit<ExperimentalGenerateApi<unknown>, "video">
+    readonly artifact: ExperimentalArtifactDomain
+    readonly automation: Pick<ExperimentalApi<unknown>["automation"], "create" | "list" | "delete">
+    readonly push: ExperimentalPushDomain
   }
   readonly integration: IntegrationDomain
   readonly mcp: MCPDomain
-  readonly generate: GenerateApi<unknown>
+  readonly model: ModelDomain
+  /** @deprecated Use `experimental.generate.text`. */
+  readonly generate: Pick<ExperimentalGenerateApi<unknown>, "text">
   readonly permission: PermissionDomain
   readonly plugin: Pick<PluginApi<unknown>, "list">
+  readonly provider: ProviderDomain
   readonly reference: ReferenceDomain
   readonly rpc: RpcDomain
   readonly session: SessionDomain
   readonly shell: ShellDomain
   readonly skill: SkillDomain
   readonly storage: StorageDomain
   readonly tool: ToolDomain
   readonly vcs: VcsDomain
   readonly websearch: WebSearchDomain
   readonly worktree: WorktreeDomain
 }
```

`Plugin` and `define` are unchanged. `Context.experimental.terminal` is unchanged.

## Package exports (`packages/plugin/src/effect/index.ts`)

```diff
 export { Agent } from "@opencode/schema/agent"
+export { Artifact } from "@opencode/schema/artifact"
 export { Command } from "@opencode/schema/command"
 ...
 export { Skill } from "@opencode/schema/skill"
+export { Tool } from "@opencode/schema/tool"
 export { Vcs } from "@opencode/schema/vcs"
```

No export was removed. `registration.ts` (`Registration`, `ModelHookOptions`, `Hooks`, `ModelHooks`, `Transform`) is byte-identical at both tags.

## Event domain (`packages/plugin/src/effect/event.ts`)

```diff
-export interface EventDomain extends Pick<EventApi<unknown>, "subscribe"> {}
+type EventType = NonNullable<EventSubscribeInput["types"]>[number]
+
+export interface EventDomain {
+  readonly subscribe: <Type extends EventType = EventType>(input?: {
+    readonly types?: ReadonlyArray<Type>
+  }) => Stream.Stream<SelectedEvent<EventSubscribeOutput, Type>, unknown>
+}
```

The optional `types` filter is additive; a call with no argument still compiles. `EventSubscribeOperation` gained the same optional input at v2.4.5.

## Permission domain (`packages/plugin/src/effect/permission.ts`)

```diff
-export type PermissionDomain = Pick<PermissionApi<unknown>, "list" | "get" | "reply" | "rules"> & {
+export type PermissionDomain = Pick<PermissionApi<unknown>, "list" | "get" | "reply"> & {
   readonly hook: Hooks<PermissionHooks>
+  /**
+   * Evaluates the session's permission rules and, when approval is required, prompts the user and
+   * waits for the reply. Succeeds when allowed. A deny rule or a rejection with feedback fails with a
+   * `Tool.Error` carrying the reason; a plain rejection ends the current step.
+   */
+  readonly assert: (input: AssertInput) => Effect.Effect<void, Tool.Error>
 }
```

`PermissionApi.rules` itself is gone from `packages/client/src/effect/api/api.ts` at v2.4.5, so this is a removal, not a domain-only hide.

New file `packages/plugin/src/permission.ts` (v2.4.5:5-14):

```ts
export const AssertInput = Schema.Struct({
  sessionID: Permission.Request.fields.sessionID,
  agent: Agent.ID.pipe(Schema.optional),
  action: Permission.Request.fields.action,
  resources: Permission.Request.fields.resources,
  save: Permission.Request.fields.save,
  metadata: Permission.Request.fields.metadata,
  source: Permission.Request.fields.source,
})
```

## Session domain (`packages/plugin/src/effect/session.ts`)

### Request and compaction

```diff
+/** A request message. `metadata` is the stored Session message's metadata, for reading only; it is not sent to the model. */
+export type SessionRequestMessage = Message & { readonly metadata?: Record<string, unknown> }
+
 export interface SessionRequest {
   readonly sessionID: Session.ID
   readonly model: Model.Ref
   system: Array<SystemPart>
-  messages: Array<Message>
+  messages: Array<SessionRequestMessage>
   options: SessionRequestOptions
 }

 export interface SessionCompactionResult {
   summary: string
-  providerState?: SessionMessage.ProviderState
+  /** `native.messages`, when set, must be a provider replacement window; it replays instead of `summary`. */
+  native?: SessionMessage.Native
   metadata?: Record<string, unknown>
   tokens?: TokenUsage.Info
 }
```

Both hook inputs are wider than before. Reading `providerState` or assigning it fails; the schema type `SessionMessage.ProviderState` is renamed `SessionMessage.Native` across `packages/schema/src/session-message.ts`.

### New hooks and hook inputs

```ts
export interface SessionModelResolve {           // v2.4.5:71-82
  readonly sessionID: Session.ID
  readonly agent: Agent.ID
  readonly kind: SessionRequestKind
  model: Model.Ref
}

export interface SessionHttpRequest {            // v2.4.5:93-100
  ...
  request: Request
  response?: Response                            // added
}

export interface SessionWebSocketHandshake {     // v2.4.5:111-122
  readonly sessionID: Session.ID
  readonly agent: Agent.ID
  readonly model: Model.Ref
  readonly kind: SessionRequestKind
  url: string
  headers: Record<string, string>
}

export interface SessionWebSocketSend { ... frame: string }     // v2.4.5:124-135
export interface SessionWebSocketReceive { ... frame: string }  // v2.4.5:137-147

export interface SessionHooks {                  // v2.4.5:208-224
  readonly fork: { readonly sessionID: Session.ID }
  ...
  readonly "experimental.model.resolve": SessionModelResolve
  ...
  readonly "experimental.ws.handshake": SessionWebSocketHandshake
  readonly "experimental.ws.send": SessionWebSocketSend
  readonly "experimental.ws.receive": SessionWebSocketReceive
  readonly retry: SessionRetry
  readonly "experimental.idle": SessionIdle
}
```

`SessionIdleBackground` (v2.4.5:160-189) is a new union: `codemode`, `shell`, `subagent`, `image`, `video`. `SessionIdle` (v2.4.5:191-206) carries `sessionID` and `background`.

### Session surface

```diff
 export type SessionDomain = Pick<
   SessionApi<unknown>,
+  | "list"
   | "create"
   | "get"
+  | "remove"
   | "switchAgent"
   | "switchModel"
   | "prompt"
   | "generate"
   | "command"
+  | "compact"
   | "synthetic"
   | "interrupt"
-  | "rename"
+  | "update"
   | "move"
-  | "wait"
   | "context"
-> & {
-  readonly hook: ModelHooks<SessionHooks>
-}
+  | "form"
+> &
+  Pick<ExperimentalSessionApi<unknown>, "wait" | "instructions"> & {
+    readonly hook: ModelHooks<SessionHooks>
+  }
```

`ctx.session.wait` still exists; only its type source moved to `ExperimentalSessionApi`. `ctx.session.instructions.entry` is new on the domain. `ctx.session.rename` is gone, and `ctx.session.update` accepts `{ sessionID, title?, metadata?, permissions?, archived? }`.

## Tool domain (`packages/plugin/src/effect/tool.ts`)

```diff
-  add<Input extends Tool.ValueSchema<any>, Output extends Tool.ValueSchema<any> | undefined>(
-    tool: Tool.Info<Input, Output>,
+  add<
+    Input extends Tool.ValueSchema<any>,
+    Output extends Tool.ValueSchema<any> | undefined = undefined,
+    CMInput extends Tool.ValueSchema<any> = Input,
+    CMOutput extends Tool.ValueSchema<any> | undefined = Output,
+  >(
+    tool: Tool.Info<Input, Output, CMInput, CMOutput>,
   ): void

   readonly "execute.before": {
     tool: string
+    readonly info?: Tool.Info
+    readonly codemode: boolean
     ...
   }
   readonly "execute.after": {
     readonly tool: string
+    readonly info?: Tool.Info
+    readonly codemode: boolean
     ...
   }

 export interface ToolDomain {
   readonly transform: Transform<ToolEditor>
   readonly reload: () => Effect.Effect<void>
+  /** Currently registered tools, after every transform, keyed by effective name. */
+  readonly list: () => Effect.Effect<readonly (Tool.Info & { readonly id: string })[]>
   readonly hook: Hooks<ToolHooks, ToolFailures>
 }
```

The add/edit/remove surface is unchanged; the new `list` reads the registry after transforms.

## VCS domain (`packages/plugin/src/effect/vcs.ts`)

```diff
 export interface VcsDiffInput extends VcsScope {
   ...
+  readonly untracked?: Vcs.Untracked
 }

 export interface VcsDefinition {
   readonly id: string
   readonly name: string
+  readonly init?: (input: VcsScope) => Effect.Effect<void, unknown>
   ...
 }

-export interface VcsDomain extends VcsApi<unknown> {
+export interface VcsDomain extends Omit<VcsApi<unknown>, "init"> {
```

Inherited surface changed in `packages/client/src/effect/api/api.ts`:

```diff
 export interface VcsApi<E = never> {
+  readonly init: VcsInitOperation<E>
   readonly get: VcsGetOperation<E>
   readonly base: VcsBaseOperation<E>
   readonly status: VcsStatusOperation<E>
-  readonly branches: VcsBranchesOperation<E>
+  readonly branch: { readonly list: VcsBranchListOperation<E> }
   readonly diff: VcsDiffOperation<E>
 }
```

`ctx.vcs.init` is deliberately not exposed. `ctx.vcs.branches(input)` becomes `ctx.vcs.branch.list(input)`.

## Integration domain (`packages/plugin/src/effect/integration.ts`)

```diff
+export interface IntegrationExternalMethod {
+  readonly id: string
+  readonly type: "external"
+  readonly label: string
+  readonly form?: Form.Fields
+}

 export type IntegrationMethod =
   | IntegrationOAuthMethod
   | IntegrationCommandMethod
   | IntegrationKeyMethod
+  | IntegrationExternalMethod
   | IntegrationEnvMethod

 export type IntegrationOAuthAuthorization = { ... } & (
   | {
       readonly mode: "auto"
       readonly callback: Effect.Effect<Credential.OAuth, unknown>
+      readonly submit?: (redirect: string) => Effect.Effect<void, unknown>
     }
   ...
 )

 export type IntegrationOAuthMethodRegistration = {
   ...
   readonly refresh?: (credential: Credential.OAuth) => Effect.Effect<Credential.OAuth, unknown>
+  /** Signs the credential out remotely before it is removed. A failure is logged and the credential is still removed. */
+  readonly revoke?: (credential: Credential.OAuth) => Effect.Effect<void, unknown>
   readonly label?: (credential: Credential.OAuth) => string | undefined
 }

 export interface IntegrationDomain extends Omit<IntegrationApi<unknown>, "wellknown"> {
   ...
   readonly connection: {
     readonly active: ...
     readonly resolve: ...
+    readonly status: (input: {
+      readonly integrationID: string
+      readonly connection: ConnectionInfo
+      readonly status: Connection.Status | undefined
+    }) => Effect.Effect<void>
   }
 }
```

All additive.

## New and removed domains

### Added

`packages/plugin/src/effect/artifact.ts`:

```ts
export interface ArtifactProviderDefinition { id; name; capabilities; prompt; create; read; update; delete }
export interface ArtifactEditor { add(definition); remove(id); default: { get(); set(providerID | undefined) } }
export interface ExperimentalArtifactDomain { transform: Transform<ArtifactEditor>; reload: () => Effect.Effect<void> }
```

`packages/plugin/src/effect/model.ts`:

```ts
export interface ModelEditor {
  list(providerID?: string): readonly Types.DeepMutable<Model.Info>[]
  get(providerID: string, modelID: string): Types.DeepMutable<Model.Info> | undefined
  update(providerID: string, modelID: string, update: (model) => void): void
  remove(providerID: string, modelID: string): void
  readonly default: { get(): { providerID; modelID } | undefined; set(providerID, modelID): void }
  readonly provider: { list(): readonly ProviderRecord[]; get(providerID): ProviderRecord | undefined }
}
export interface ModelDomain extends ModelApi<unknown> { transform; reload }
```

`packages/plugin/src/effect/provider.ts`:

```ts
export interface ProviderRecord { provider: Provider.Info; models: ReadonlyMap<string, Model.Info>; sourceConnection?: ConnectionInfo }
export interface ProviderEditor { list; get; add({ info, models, sourceConnection? }); update; remove; models: { set; update; remove } }
export interface ProviderDomain extends ProviderApi<unknown> { transform; reload }
```

`packages/plugin/src/effect/push.ts`:

```ts
export interface PushSend { id; type; sessionID; directory; time; attention; data; title; body; skip }
export interface PushHooks { readonly send: PushSend }
export interface PushNotification { id; sessionID; title?; body; attention? }
export interface ExperimentalPushDomain { hook: Hooks<PushHooks>; send(notification); clear(ids) }
```

### Removed

`packages/plugin/src/effect/catalog.ts` is deleted at v2.4.5:

```ts
export interface CatalogProviderRecord { provider; models }
export interface CatalogEditor { provider: { list; get; update; remove }; model: { get; update; remove; default } }
export interface CatalogDomain extends CatalogApi<unknown> { transform: Transform<CatalogEditor>; reload: () => Effect.Effect<void> }
```

`CatalogApi` itself also disappears from `packages/client/src/effect/api.ts`. Provider and model domains replace it; the v2.4.5 `effect/README.md` rewrites `ctx.catalog.transform` to `ctx.provider.transform` / `ctx.model.transform` and `ctx.catalog.reload()` to `ctx.provider.reload()` / `ctx.model.reload()`.

## Schema: tool (`packages/schema/src/tool.ts`)

New exports:

```ts
export const Freeform = Schema.Union([
  Schema.Struct({ type: Schema.Literal("text"), field }),
  Schema.Struct({ type: Schema.Literal("regex"), pattern: Schema.String, field }),
  Schema.Struct({ type: Schema.Literal("lark"), grammar: Schema.String, field }),
])
export const FreeformFormat = Schema.Literals(["text", "regex", "lark"])
export interface Calls { readonly call: (name: string, input: unknown) => Effect.Effect<Result, Error> }
export type Execute<Input, Output> = (input, context: Context) => Effect.Effect<Result<Output>, Error>
export type Idempotent<Input, Output> = Execute<Input, Output> & { ... }
export interface DurableOptions<Input, Output, Data> { start; wait; cancel }
export type Durable<Input, Output, Data> = Execute<Input, Output> & { ... }
export const idempotent: <Input, Output>(execute) => Idempotent<Input, Output>
export const durable: <Input, Output, Data>(options) => Durable<Input, Output, Data>
export const isIdempotent: (execute: unknown) => boolean
export const durablePhases: (execute: unknown) => DurableOptions<unknown> | undefined
```

Changed context:

```diff
 export interface Context {
   readonly sessionID: Session.ID
   readonly agent: Agent.ID
   readonly messageID: SessionMessage.ID
   readonly id: CallID
   readonly progress: (update: Metadata) => Effect.Effect<void>
+  readonly cancel?: Effect.Effect<void>
+  readonly codemode?: boolean
+  readonly automation?: { readonly id: Automation.ID }
+  readonly tool: Calls
 }
```

Changed options:

```diff
-interface BaseOptions { namespace?: string; permission?: string }
-export type Options = BaseOptions & (
-  | { readonly codemode?: true; readonly pinned?: boolean }
-  | { readonly codemode: boolean; readonly pinned?: never }
-)
+export interface Options<CMInput, CMOutput> {
+  readonly namespace?: string
+  readonly permission?: string
+  readonly codemode?: boolean | {
+    readonly pinned?: boolean
+    readonly description?: string
+    readonly input?: CMInput
+    readonly output?: CMOutput
+    readonly idempotent?: boolean
+  }
+  /** @deprecated Use `codemode.pinned` instead. Removed in the next minor. */
+  readonly pinned?: boolean
+}
```

Changed info and execute:

```diff
 export type Info<
   Input extends ValueSchema<any> = ValueSchema<any>,
   Output extends ValueSchema<any> | undefined = ValueSchema<any> | undefined,
+  CMInput extends ValueSchema<any> = Input,
+  CMOutput extends ValueSchema<any> | undefined = Output,
 > = {
   readonly name: string
   readonly input: Input
+  readonly freeform?: Freeform
   readonly description: string
-  readonly execute: (input: InputValue<Input>, context: Context) => Effect.Effect<Result<Output>, Error>
+  readonly execute: Execute<InputValue<Input> | InputValue<CMInput>, Output | CMOutput>
   readonly output?: Output
-  readonly options?: Options
+  readonly options?: Options<CMInput, CMOutput>
 }
```

`Context.tool` is the only breaking piece: a plugin that constructs a `Tool.Context` object literal (usually a test double) must add it. A tool receiving the context is unaffected.

## Schema: agent (`packages/schema/src/agent.ts`)

```diff
 export const Info = Schema.Struct({
   ...
+  /**
+   * Added to the default prompt while the agent is selected, without replacing it like `system`.
+   * A string is introduced as this agent's instructions, and core tells the model when they stop applying.
+   * `{ selected, unselected }` sends both texts exactly as written.
+   */
+  instructions: Schema.Union([Schema.String, Schema.Struct({ selected: Schema.String, unselected: Schema.String })]).pipe(optional),
   ...
 })

 Agent.Info.default:
   permissions: [
     { action: "*", resource: "*", effect: "allow" },
-    { action: "external_directory", resource: "*", effect: "ask" },
     { action: "read", resource: "*.env", effect: "ask" },
     ...
   ]
```

Removing `external_directory: ask` changes runtime behavior for the default agent: reads outside the project no longer prompt by the default ruleset. The changelog pairs this with the v2.2.0 change that external-directory checks use the project's filesystem.

## Schema: skill (`packages/schema/src/skill.ts`)

```diff
 export const Info = Schema.Struct({
   id: ID,
   name: Name,
   description: Schema.String.pipe(optional),
-  slash: Schema.Boolean.pipe(optional),
   autoinvoke: Schema.Boolean.pipe(optional),
-  location: AbsolutePath,
-  content: Schema.String,
+  path: AbsolutePath,
+  content: Schema.String.annotate({
+    description: "The SKILL.md body. Empty for a skill whose body loads on demand, such as an MCP skill.",
+  }),
 })
```

`location` is a rename, so producers must write `path`. `slash` has no replacement field.

## Schema: VCS (`packages/schema/src/vcs.ts`)

```diff
 export const Info = Schema.Struct({
+  provider: optional(Schema.String),
   branch: Branch,
 })

+export const Untracked = Schema.Literals(["files", "folders"])
```

Both additive.

## Schema: worktree (`packages/schema/src/worktree.ts`)

```diff
 export const CreateInput = Schema.Struct({
-  strategy: optional(StrategyID),
+  projectID: Project.ID,
   from: optional(AbsolutePath),
   branch: optional(...),
   directory: optional(...),
   name: optional(Schema.String),
 })

 export const RemoveInput = Schema.Struct({
+  projectID: Project.ID,
   directory: AbsolutePath,
   force: Schema.Boolean,
 })
```

Both inputs now require `projectID`. `StrategyID` still exists as a type but `CreateInput` no longer accepts `strategy`. `effect/worktree.ts` is unchanged, so `WorktreeDefinition` signatures are the same; the input schema is what breaks.

## Schema: artifact (`packages/schema/src/artifact.ts`) — new file at v2.4.5

```ts
export const ID = Schema.String.check(Schema.isStartingWith("art_")).pipe(Schema.brand("Artifact.ID"), ...)
export const Capability = Schema.Literals(["static", "server-code", "sqlite", "durable-objects"])
export const Provider = Schema.Struct({ id, name, capabilities, default })
export const Info = Schema.Struct({ id, provider, sessionID?, title, entry, url, time })
export const Content = Schema.Struct({ info, files })
export const CreateInput = Schema.Struct({ title, files, entry?, provider?, sessionID? })
export const UpdateInput = Schema.Struct({ title?, files, entry?, sessionID? })
```

## Schema: command — unchanged

`packages/schema/src/command.ts` is identical at both tags.

## Package surfaces

```diff
 # packages/plugin/package.json
-  "@opentui/core": ">=0.5.10",
-  "@opentui/solid": ">=0.5.10",
+  "@opentui/core": ">=0.8.0",
+  "@opentui/solid": ">=0.8.0",
```

```diff
 # packages/ai/package.json
-  ".": "./src/index.ts",
-  "./testing": "./src/testing.ts",
-  "./*": "./src/*.ts"
+  ".": "./src/index.ts",
+  "./effect": "./src/effect.ts",
+  "./apis": "./src/apis.ts",
+  "./testing": "./src/testing.ts",
+  "./experimental": "./src/experimental.ts",
+  "./providers/...": explicit per-provider subpaths,
+  (no "./*" wildcard)
```

At v2.4.5 the root exports `export const ai` and `export const AI` (Promise API); the Effect API is `@opencode/ai/effect`.

`packages/plugin/src/promise/tool.ts` adds `readonly signal: AbortSignal` to `ToolContext` (v2.4.5:9-24). Additive.

## What a plugin author must change

1. **Replace `ctx.catalog`.** `ctx.catalog.transform` becomes `ctx.provider.transform` and/or `ctx.model.transform`. `ctx.catalog.reload()` becomes `ctx.provider.reload()` / `ctx.model.reload()`. `CatalogDomain` no longer exists.
2. **Rename sessions with `update`.** `ctx.session.rename({ sessionID, title })` becomes `ctx.session.update({ sessionID, title })`. `update` also takes `metadata`, `permissions`, and `archived`.
3. **Stop reading `ctx.permission.rules`.** The domain exposes only `list`, `get`, `reply`, `hook`, and `assert`. Gate a call with `ctx.permission.assert({ sessionID, action, resources, ... })`; parsing rules yourself has no plugin-domain replacement.
4. **Rename compaction state.** `SessionCompactionResult.providerState` becomes `native`; `SessionMessage.ProviderState` becomes `SessionMessage.Native`.
5. **Move the VCS branch call.** `ctx.vcs.branches(input)` becomes `ctx.vcs.branch.list(input)`. `ctx.vcs.init` does not exist.
6. **Update skill rows.** `Skill.Info.location` becomes `path`. Drop `slash`; `autoinvoke` remains.
7. **Pass `projectID` to worktrees.** `ctx.worktree.create({ projectID, directory, ... })` and `ctx.worktree.remove({ projectID, directory, force })` require it. `strategy` is gone from `CreateInput`.
8. **Add `Tool.Context.tool` when constructing a context.** Tools that receive the context need no change. New options: `codemode` as an object, `freeform`, `cancel`, `automation`, `Tool.idempotent`, `Tool.durable`.
9. **Update AI imports.** Any Effect API import from `@opencode/ai` root moves to `@opencode/ai/effect`. The root is now the Promise client (`ai`, `AI`).
10. **Raise OpenTUI.** TUI plugins need `@opentui/core` and `@opentui/solid` `>=0.8.0`.
11. **Adjust the default-agent permission expectation.** The default ruleset no longer includes `external_directory: ask`; an external directory read is allowed by `*:* allow` unless a config rule adds an ask.
12. **New capabilities to adopt (non-breaking):** `ctx.model` and `ctx.provider`, `ctx.experimental.generate` (text/image/decisions), `ctx.experimental.artifact`, `ctx.experimental.automation`, `ctx.experimental.push`, `ctx.credential`, `ctx.session.list/remove/compact/form/instructions`, `experimental.idle`, `experimental.model.resolve`, `experimental.ws.*`, `fork`, `ctx.tool.list`, and permission `assert`.
