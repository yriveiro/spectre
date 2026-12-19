import { describe, expect, test } from "bun:test";
import { type Plugin, Tool } from "@opencode/plugin/effect";
import { Effect } from "effect";
import { create, readArtifact, update } from "../../tools/definitions/canvas/artifact";
import { artifactTool, hostContext, resolveHostTool } from "../tool-context";

type Called = { readonly name: string; readonly input: unknown };
type RegistryTool = Tool.Info & { readonly id: string };
type HostOptions = { readonly reachable?: ReadonlyArray<RegistryTool> };

const registryCtx = (tools: ReadonlyArray<RegistryTool>): Plugin.Context =>
  ({ tool: { list: () => Effect.succeed(tools) } }) as unknown as Plugin.Context;

const host = (ctx: Plugin.Context, calls: Array<Called>, options?: HostOptions): Tool.Context => {
  const base = hostContext(ctx, "ses_test", "build", options);
  return {
    ...base,
    tool: {
      call: (name: string, input: unknown) => {
        calls.push({ name, input });
        return base.tool.call(name, input);
      },
    },
  } as unknown as Tool.Context;
};

const hostTool = (
  name: "artifact_create" | "artifact_update" | "artifact_read",
  execute: (input: unknown) => Effect.Effect<unknown, Tool.Error>,
): RegistryTool => artifactTool(name, "opencode", (input) => execute(input));

const info = {
  id: "art_01K8Z6test",
  provider: "local",
  title: "Stored title",
  entry: "index.html",
  url: "/api/experimental/artifacts/art_01K8Z6test/view/",
  time: { created: 1, updated: 1 },
};

const content = {
  info,
  files: { "index.html": "<h1>ok</h1>", ".spectre-canvas.json": "{}" },
  omitted: {},
  source: "live",
};

const files = { "index.html": "<h1>ok</h1>" };

const settle = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(Effect.result(effect));

describe("artifact gateway create", () => {
  test("calls artifact_create through the tool context and publishes the decoded info", async () => {
    const calls: Array<Called> = [];
    const ctx = registryCtx([hostTool("artifact_create", () => Effect.succeed({ output: info }))]);
    const result = await settle(
      create({
        ctx,
        context: host(ctx, calls),
        title: "Draft title",
        files,
      }),
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]?.name).toBe("opencode_artifact_create");
    expect(calls[0]?.input).toEqual({
      title: "Draft title",
      files,
      entry: "index.html",
      provider: "local",
    });
    expect(result._tag).toBe("Success");
    if (result._tag === "Failure") return;
    expect(result.success).toEqual({
      status: "published",
      id: info.id,
      url: info.url,
      provider: "local",
      title: "Stored title",
    });
  });

  test("a tool under another namespace is not the artifact tool", async () => {
    const calls: Array<Called> = [];
    const ctx = registryCtx([artifactTool("artifact_create", "other")]);
    const result = await settle(
      create({
        ctx,
        context: host(ctx, calls),
        title: "T",
        files,
      }),
    );
    expect(result._tag).toBe("Failure");
    expect(calls).toHaveLength(0);
  });

  test("a missing tool fails unavailable and names the flag", async () => {
    const ctx = registryCtx([]);
    const result = await settle(create({ ctx, context: host(ctx, []), title: "T", files }));
    expect(result._tag).toBe("Failure");
    if (result._tag === "Success") return;
    expect(result.failure._tag).toBe("Canvas.ArtifactUnavailable");
    expect(result.failure.message).toContain("experimental.artifacts");
    expect(result.failure.message).toContain("opencode.json");
    expect(result.failure.message).toContain("OPENCODE_FLAGS=artifacts");
    expect(result.failure.message).toContain("diff");
  });

  test("a tool.call failure fails failed with its message", async () => {
    const calls: Array<Called> = [];
    const ctx = registryCtx([
      hostTool("artifact_create", () =>
        Effect.fail(new Tool.Error({ message: "provider blew up" })),
      ),
    ]);
    const result = await settle(
      create({
        ctx,
        context: host(ctx, calls),
        title: "T",
        files,
      }),
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]?.name).toBe("opencode_artifact_create");
    expect(result._tag).toBe("Failure");
    if (result._tag === "Success") return;
    expect(result.failure._tag).toBe("Canvas.ArtifactFailed");
    expect(result.failure.message).toBe("provider blew up");
  });

  test("an output that is not an Artifact.Info or has an empty url fails", async () => {
    const invalidCtx = registryCtx([
      hostTool("artifact_create", () => Effect.succeed({ output: { nope: true } })),
    ]);
    const invalid = await settle(
      create({
        ctx: invalidCtx,
        context: host(invalidCtx, []),
        title: "T",
        files,
      }),
    );
    expect(invalid._tag).toBe("Failure");
    const emptyCtx = registryCtx([
      hostTool("artifact_create", () => Effect.succeed({ output: { ...info, url: "" } })),
    ]);
    const emptyUrl = await settle(
      create({
        ctx: emptyCtx,
        context: host(emptyCtx, []),
        title: "T",
        files,
      }),
    );
    expect(emptyUrl._tag).toBe("Failure");
  });
});

describe("artifact gateway update", () => {
  test("calls artifact_update with the id and no provider", async () => {
    const calls: Array<Called> = [];
    const ctx = registryCtx([hostTool("artifact_update", () => Effect.succeed({ output: info }))]);
    const result = await settle(
      update({
        ctx,
        context: host(ctx, calls),
        id: "art_abc",
        title: "T",
        files,
      }),
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]?.name).toBe("opencode_artifact_update");
    expect(calls[0]?.input).toEqual({ id: "art_abc", title: "T", files, entry: "index.html" });
    expect(calls[0]?.input).not.toHaveProperty("provider");
    expect(result._tag).toBe("Success");
  });

  test("a missing tool fails unavailable and names the flag", async () => {
    const ctx = registryCtx([]);
    const result = await settle(
      update({
        ctx,
        context: host(ctx, []),
        id: "art_abc",
        title: "T",
        files,
      }),
    );
    expect(result._tag).toBe("Failure");
    if (result._tag === "Success") return;
    expect(result.failure._tag).toBe("Canvas.ArtifactUnavailable");
    expect(result.failure.message).toContain("experimental.artifacts");
  });
});

describe("artifact gateway read", () => {
  test("calls artifact_read and decodes the content", async () => {
    const calls: Array<Called> = [];
    const ctx = registryCtx([hostTool("artifact_read", () => Effect.succeed({ output: content }))]);
    const result = await settle(
      readArtifact({
        ctx,
        context: host(ctx, calls),
        id: "art_abc",
      }),
    );
    expect(calls).toEqual([{ name: "opencode_artifact_read", input: { id: "art_abc" } }]);
    expect(result._tag).toBe("Success");
    if (result._tag === "Failure") return;
    expect(result.success).toEqual({
      status: "read",
      id: info.id,
      title: info.title,
      provider: info.provider,
      files: content.files,
    });
  });

  test("an additive host field does not break the read", async () => {
    const minimal = { info, files: { "index.html": "<h1>ok</h1>" } };
    const ctx = registryCtx([hostTool("artifact_read", () => Effect.succeed({ output: minimal }))]);
    const result = await settle(
      readArtifact({
        ctx,
        context: host(ctx, []),
        id: "art_abc",
      }),
    );
    expect(result._tag).toBe("Success");
  });

  test("a missing or renamed consumed field or a missing file map fails", async () => {
    const { title: _title, ...withoutTitle } = info;
    const { provider: _provider, ...withoutProvider } = info;
    for (const output of [
      { info: withoutTitle, files: {} },
      { info: { ...withoutProvider, providerID: info.provider }, files: {} },
      { info },
      { files: {} },
    ]) {
      const ctx = registryCtx([hostTool("artifact_read", () => Effect.succeed({ output }))]);
      const result = await settle(
        readArtifact({
          ctx,
          context: host(ctx, []),
          id: "art_abc",
        }),
      );
      expect(result._tag).toBe("Failure");
    }
  });

  test("a tool.call failure and a missing tool fail with typed errors", async () => {
    const calls: Array<Called> = [];
    const failedCtx = registryCtx([
      hostTool("artifact_read", () => Effect.fail(new Tool.Error({ message: "provider blew up" }))),
    ]);
    const failed = await settle(
      readArtifact({
        ctx: failedCtx,
        context: host(failedCtx, calls),
        id: "art_abc",
      }),
    );
    expect(failed._tag).toBe("Failure");
    if (failed._tag === "Failure") {
      expect(failed.failure._tag).toBe("Canvas.ArtifactFailed");
      expect(failed.failure.message).toBe("provider blew up");
    }
    const missingCtx = registryCtx([]);
    const missing = await settle(
      readArtifact({ ctx: missingCtx, context: host(missingCtx, []), id: "art_abc" }),
    );
    expect(missing._tag).toBe("Failure");
    if (missing._tag === "Failure") expect(missing.failure._tag).toBe("Canvas.ArtifactUnavailable");
  });
});

describe("host artifact tool resolution", () => {
  test("resolves a namespaced tool by registry id or Code Mode path, never by bare name", async () => {
    const tools = [hostTool("artifact_create", () => Effect.succeed({ output: info }))];
    expect(resolveHostTool(tools, "opencode_artifact_create")?.name).toBe("artifact_create");
    expect(resolveHostTool(tools, "opencode.artifact_create")?.name).toBe("artifact_create");
    expect(resolveHostTool(tools, "artifact_create")).toBeUndefined();
    const refused = await settle(
      hostContext(registryCtx(tools), "ses_test").tool.call("artifact_create", {}),
    );
    expect(refused._tag).toBe("Failure");
    if (refused._tag === "Failure")
      expect(refused.failure.message).toBe(
        'No tool named "artifact_create" is available to this call.',
      );
  });

  test("a registered but unreachable tool fails unavailable for create, update, and read", async () => {
    const calls: Array<Called> = [];
    const ctx = registryCtx([
      artifactTool("artifact_create"),
      artifactTool("artifact_update"),
      artifactTool("artifact_read"),
    ]);
    const context = host(ctx, calls, { reachable: [] });
    const results = [
      await settle(create({ ctx, context, title: "T", files })),
      await settle(update({ ctx, context, id: "art_abc", title: "T", files })),
      await settle(readArtifact({ ctx, context, id: "art_abc" })),
    ];
    expect(calls.map((one) => one.name)).toEqual([
      "opencode_artifact_create",
      "opencode_artifact_update",
      "opencode_artifact_read",
    ]);
    for (const result of results) {
      expect(result._tag).toBe("Failure");
      if (result._tag === "Success") continue;
      expect(result.failure._tag).toBe("Canvas.ArtifactUnavailable");
      expect(result.failure.message).toContain("experimental.artifacts");
      expect(result.failure.message).toContain("OPENCODE_FLAGS=artifacts");
    }
  });
});
