import { afterEach, describe, expect, test } from "bun:test";
import { apiKeyFromExport, startForward } from "../forward";

const stops: Array<() => void> = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

describe("apiKeyFromExport", () => {
  test("returns the first api key and skips OAuth entries", () => {
    const payload = JSON.stringify([
      { id: "a", value: { type: "oauth", access: "tok-1", refresh: "ref-1" } },
      { id: "b", value: { type: "key", key: "k1" } },
    ]);
    expect(apiKeyFromExport(payload)).toBe("k1");
  });

  test("garbage and oauth-only payloads yield no key", () => {
    expect(apiKeyFromExport("not json")).toBeUndefined();
    expect(apiKeyFromExport('{"x":1}')).toBeUndefined();
    expect(apiKeyFromExport('[{"value":{"type":"oauth","access":"t"}}]')).toBeUndefined();
    expect(apiKeyFromExport("[]")).toBeUndefined();
  });
});

describe("startForward", () => {
  test("injects the host token upstream and 404s wrong token paths", async () => {
    const seen: { authorization?: string | null; body?: string } = {};
    const upstream = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      async fetch(request) {
        seen.authorization = request.headers.get("authorization");
        seen.body = await request.text();
        return Response.json({ echoed: true });
      },
    });
    stops.push(() => upstream.stop(true));
    if (upstream.port === undefined) throw new Error("stub upstream did not bind");
    const forward = startForward({
      apiKey: "host-access-token",
      upstreamBaseURL: `http://127.0.0.1:${upstream.port}`,
    });
    stops.push(forward.stop);

    const local = forward.baseURL.replace("host.docker.internal", "127.0.0.1");
    const response = await fetch(`${local}/v1/chat/completions`, {
      method: "POST",
      headers: {
        authorization: "Bearer container-placeholder",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: "muse-ember-1.1-free",
        messages: [{ role: "user", content: "ok" }],
      }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ echoed: true });
    expect(seen.authorization).toBe("Bearer host-access-token");
    expect(seen.body).toContain("muse-ember-1.1-free");

    const wrong = await fetch(
      `${local.replace(/\/[0-9a-f-]{36}$/, "/wrong-token")}/chat/completions`,
      {
        method: "POST",
        body: "{}",
      },
    );
    expect(wrong.status).toBe(404);
  });
});
