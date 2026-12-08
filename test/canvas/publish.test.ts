import { describe, expect, test } from "bun:test";
import { type Plugin, Tool } from "@opencode/plugin/effect";
import { Effect } from "effect";
import { create, readArtifact, update } from "../../tools/definitions/canvas/publish";
import { artifactTool } from "../tool-context";

type Called = { readonly name: string; readonly input: unknown };

const context = (call: Tool.Context["tool"]["call"]): Tool.Context =>
  ({
    sessionID: "ses_test",
    agent: "build",
    messageID: "msg_test",
    id: "call_test",
    progress: () => Effect.void,
    tool: { call },
  }) as unknown as Tool.Context;

const host = (calls: Array<Called>, reply: (name: string) => unknown) =>
  context((name, input) => {
    calls.push({ name, input });
    return Effect.succeed({ output: reply(name) } as Tool.Result);
  });

const failingHost = (calls: Array<Called>) =>
  context((name, input) => {
    calls.push({ name, input });
    return Effect.fail(new Tool.Error({ message: "provider blew up" }));
  });

const registryCtx = (tools: ReadonlyArray<unknown>): Plugin.Context =>
  ({ tool: { list: () => Effect.succeed(tools) } }) as unknown as Plugin.Context;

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

describe("create", () => {
  test("calls artifact_create through the tool context and publishes the decoded info", async () => {
    const calls: Array<Called> = [];
    const result = await Effect.runPromise(
      create({
        ctx: registryCtx([artifactTool("artifact_create")]),
        context: host(calls, () => info),
        title: "Draft title",
        files,
      }),
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]?.name).toBe("artifact_create");
    expect(calls[0]?.input).toEqual({
      title: "Draft title",
      files,
      entry: "index.html",
      provider: "local",
    });
    expect(result).toEqual({
      status: "published",
      id: info.id,
      url: info.url,
      provider: "local",
      title: "Stored title",
    });
  });

  test("a tool under another namespace is not the artifact tool", async () => {
    const calls: Array<Called> = [];
    const result = await Effect.runPromise(
      create({
        ctx: registryCtx([artifactTool("artifact_create", "other")]),
        context: host(calls, () => info),
        title: "T",
        files,
      }),
    );
    expect(result.status).toBe("unavailable");
    expect(calls).toHaveLength(0);
  });

  test("a missing tool is unavailable and names the flag", async () => {
    const result = await Effect.runPromise(
      create({ ctx: registryCtx([]), context: host([], () => info), title: "T", files }),
    );
    expect(result.status).toBe("unavailable");
    if (result.status !== "unavailable") return;
    expect(result.problem).toContain("experimental.artifacts");
    expect(result.problem).toContain("opencode.json");
    expect(result.problem).toContain("OPENCODE_FLAGS=artifacts");
    expect(result.problem).toContain("diff");
  });

  test("a tool.call failure is failed with its message", async () => {
    const calls: Array<Called> = [];
    const result = await Effect.runPromise(
      create({
        ctx: registryCtx([artifactTool("artifact_create")]),
        context: failingHost(calls),
        title: "T",
        files,
      }),
    );
    expect(calls).toHaveLength(1);
    expect(result).toEqual({ status: "failed", problem: "provider blew up" });
  });

  test("an output that is not an Artifact.Info is failed", async () => {
    const result = await Effect.runPromise(
      create({
        ctx: registryCtx([artifactTool("artifact_create")]),
        context: host([], () => ({ nope: true })),
        title: "T",
        files,
      }),
    );
    expect(result.status).toBe("failed");
  });

  test("an empty url is failed", async () => {
    const result = await Effect.runPromise(
      create({
        ctx: registryCtx([artifactTool("artifact_create")]),
        context: host([], () => ({ ...info, url: "" })),
        title: "T",
        files,
      }),
    );
    expect(result.status).toBe("failed");
  });
});

describe("update", () => {
  test("calls artifact_update with the id and no provider", async () => {
    const calls: Array<Called> = [];
    const result = await Effect.runPromise(
      update({
        ctx: registryCtx([artifactTool("artifact_update")]),
        context: host(calls, () => info),
        id: "art_abc",
        title: "T",
        files,
      }),
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]?.name).toBe("artifact_update");
    expect(calls[0]?.input).toEqual({ id: "art_abc", title: "T", files, entry: "index.html" });
    expect(calls[0]?.input).not.toHaveProperty("provider");
    expect(result.status).toBe("published");
  });

  test("a missing tool is unavailable and names the flag", async () => {
    const result = await Effect.runPromise(
      update({
        ctx: registryCtx([]),
        context: host([], () => info),
        id: "art_abc",
        title: "T",
        files,
      }),
    );
    expect(result.status).toBe("unavailable");
    if (result.status !== "unavailable") return;
    expect(result.problem).toContain("experimental.artifacts");
  });
});

describe("readArtifact", () => {
  test("calls artifact_read through the tool context and decodes the content", async () => {
    const calls: Array<Called> = [];
    const result = await Effect.runPromise(
      readArtifact({
        ctx: registryCtx([artifactTool("artifact_read")]),
        context: host(calls, () => content),
        id: "art_abc",
      }),
    );
    expect(calls).toEqual([{ name: "artifact_read", input: { id: "art_abc" } }]);
    expect(result).toEqual({
      status: "read",
      id: info.id,
      title: info.title,
      provider: info.provider,
      files: content.files,
    });
  });

  test("an additive host field does not break the read", async () => {
    const minimal = { info, files: { "index.html": "<h1>ok</h1>" } };
    const result = await Effect.runPromise(
      readArtifact({
        ctx: registryCtx([artifactTool("artifact_read")]),
        context: host([], () => minimal),
        id: "art_abc",
      }),
    );
    expect(result).toEqual({
      status: "read",
      id: info.id,
      title: info.title,
      provider: info.provider,
      files: minimal.files,
    });
  });

  test("a missing consumed field is failed", async () => {
    const { title: _title, ...withoutTitle } = info;
    const result = await Effect.runPromise(
      readArtifact({
        ctx: registryCtx([artifactTool("artifact_read")]),
        context: host([], () => ({ info: withoutTitle, files: {} })),
        id: "art_abc",
      }),
    );
    expect(result.status).toBe("failed");
  });

  test("a renamed consumed field is failed", async () => {
    const { provider: _provider, ...withoutProvider } = info;
    const result = await Effect.runPromise(
      readArtifact({
        ctx: registryCtx([artifactTool("artifact_read")]),
        context: host([], () => ({
          info: { ...withoutProvider, providerID: info.provider },
          files: {},
        })),
        id: "art_abc",
      }),
    );
    expect(result.status).toBe("failed");
  });

  test("a missing file map is failed", async () => {
    const result = await Effect.runPromise(
      readArtifact({
        ctx: registryCtx([artifactTool("artifact_read")]),
        context: host([], () => ({ info })),
        id: "art_abc",
      }),
    );
    expect(result.status).toBe("failed");
  });

  test("an output that is not an Artifact.Content is failed", async () => {
    const result = await Effect.runPromise(
      readArtifact({
        ctx: registryCtx([artifactTool("artifact_read")]),
        context: host([], () => ({ files: {} })),
        id: "art_abc",
      }),
    );
    expect(result.status).toBe("failed");
  });

  test("a tool.call failure is failed with its message", async () => {
    const calls: Array<Called> = [];
    const result = await Effect.runPromise(
      readArtifact({
        ctx: registryCtx([artifactTool("artifact_read")]),
        context: failingHost(calls),
        id: "art_abc",
      }),
    );
    expect(calls).toHaveLength(1);
    expect(result).toEqual({ status: "failed", problem: "provider blew up" });
  });

  test("a missing tool is unavailable", async () => {
    const result = await Effect.runPromise(
      readArtifact({ ctx: registryCtx([]), context: host([], () => content), id: "art_abc" }),
    );
    expect(result.status).toBe("unavailable");
  });
});
