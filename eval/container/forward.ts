/**
 * A credential-holding forwarder on the host for container evals. The
 * container server points its `opencode` provider at this base URL with a
 * placeholder key; every chat-completion request is passed through to the
 * upstream OpenAI-compatible endpoint with the host access token injected
 * here, on the host, per request. No credential enters the container, and
 * the credential is a stateless api key: forwarding it can never rotate or
 * otherwise disturb the host login it came from.
 */

export type Forward = {
  /** Base URL the container reaches, through `host.docker.internal`. */
  readonly baseURL: string;
  readonly port: number;
  readonly stop: () => void;
};

/** The host upstream every forwarded request is addressed to: the Go gateway. */
export const FORWARD_UPSTREAM = "https://opencode.ai/zen/go/v1";

/**
 * The api key inside an `opencode auth export` payload: the first credential
 * whose value carries a key. OAuth entries are skipped — the Go endpoint
 * authenticates the api key (measured: OAuth bearer is rejected there), and
 * the key is stateless, so forwarding it can never rotate a login chain.
 */
export const apiKeyFromExport = (payload: string): string | undefined => {
  try {
    const parsed: unknown = JSON.parse(payload);
    if (!Array.isArray(parsed)) return undefined;
    for (const entry of parsed) {
      if (entry === null || typeof entry !== "object") continue;
      const value = (entry as { readonly value?: unknown }).value;
      if (value === null || typeof value !== "object") continue;
      const key = (value as { readonly key?: unknown }).key;
      if (typeof key === "string" && key !== "") return key;
    }
    return undefined;
  } catch {
    return undefined;
  }
};

export const startForward = (input: {
  readonly apiKey: string;
  readonly upstreamBaseURL?: string;
  readonly port?: number;
}): Forward => {
  const token = crypto.randomUUID();
  // The Go endpoint routes by session header and refuses headerless calls.
  const session = crypto.randomUUID();
  const prefix = `/${token}/v1`;
  const upstream = (input.upstreamBaseURL ?? FORWARD_UPSTREAM).replace(/\/$/, "");
  const server = Bun.serve({
    port: input.port ?? 0,
    hostname: "0.0.0.0",
    async fetch(request) {
      const url = new URL(request.url);
      if (!url.pathname.startsWith(prefix)) {
        return new Response("not found", { status: 404 });
      }
      const path = url.pathname.slice(prefix.length) || "/";
      const headers = new Headers(request.headers);
      headers.set("authorization", `Bearer ${input.apiKey}`);
      if (!headers.has("x-opencode-session")) headers.set("x-opencode-session", session);
      headers.delete("host");
      const body =
        request.method === "GET" || request.method === "HEAD"
          ? undefined
          : await request.arrayBuffer();
      const response = await fetch(`${upstream}${path}${url.search}`, {
        method: request.method,
        headers,
        ...(body === undefined ? {} : { body }),
      }).catch(() => undefined);
      if (response === undefined) {
        return new Response("upstream unreachable", { status: 502 });
      }
      return new Response(response.body, {
        status: response.status,
        headers: response.headers,
      });
    },
  });
  if (server.port === undefined) throw new Error("forward server did not bind a port");
  return {
    baseURL: `http://host.docker.internal:${server.port}/${token}`,
    port: server.port,
    stop: () => {
      server.stop(true);
    },
  };
};
