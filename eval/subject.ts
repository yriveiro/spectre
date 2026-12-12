import { join } from "node:path";
import { ensureImage, preparePlugin } from "./container";
import { apiKeyFromExport, startForward } from "./container/forward";
import { start as startContainerServer } from "./container/start";
import { exportHostPayload, type Live, startLive } from "./resume/live";

export type Subject = {
  readonly client: Live["client"];
  readonly registered: () => ReadonlyArray<string> | undefined;
  readonly stop: () => Promise<void>;
};

type HostInput = {
  readonly plugin?: string;
  readonly root?: string;
  readonly directory: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly extraConfig?: Readonly<Record<string, unknown>>;
  readonly container?: boolean;
};

/**
 * The container arm: the server and its provider calls stay off the host.
 * The host-held api key never enters the container — the forward server on
 * the host injects it per request, and the container only ever sees the
 * placeholder the forward provider config carries.
 */
const startContainerHost = async (
  input: HostInput,
): Promise<{ readonly live: Live; readonly pluginRoot: string }> => {
  const apiKey = apiKeyFromExport(await exportHostPayload("opencode"));
  if (apiKey === undefined)
    throw new Error(
      "container eval needs a host api credential: run `opencode auth login` on the host (no credential is copied into the container)",
    );
  await ensureImage(false);
  const forward = startForward({ apiKey });
  try {
    const pluginRoot = (
      await Bun.$`mktemp -d ${join(Bun.env.TMPDIR ?? "/tmp", "spectre-subject.XXXXXX")}`.quiet()
    ).stdout
      .toString()
      .trim();
    const pluginDir = await preparePlugin(pluginRoot, "mock", input.root ?? input.plugin);
    const configDir = join(pluginRoot, "config");
    await Bun.$`mkdir -p ${configDir}`.quiet();
    const running = await startContainerServer({
      workspace: input.directory,
      configDir,
      pluginDir,
      mockBaseURL: forward.baseURL,
      forwardBaseURL: forward.baseURL,
    });
    const live: Live = {
      client: running.client,
      root: pluginRoot,
      workspace: input.directory,
      logs: () => running.logs(),
      registered: () => undefined,
      stop: async () => {
        await running.stop();
        forward.stop();
      },
    };
    return { live, pluginRoot };
  } catch (cause) {
    forward.stop();
    throw cause;
  }
};

export const startHost = async (input: HostInput): Promise<Subject> => {
  let pluginRoot: string | undefined;

  const start = async (): Promise<Live> => {
    await Bun.$`mkdir -p ${input.directory}`.quiet();
    if (input.container === true || Bun.env.SPECTRE_EVAL_CONTAINER === "1") {
      const started = await startContainerHost(input);
      pluginRoot = started.pluginRoot;
      return started.live;
    }
    if (input.plugin === undefined)
      return startLive({
        workspace: input.directory,
        ...(input.env === undefined ? {} : { env: input.env }),
        ...(input.extraConfig === undefined ? {} : { extraConfig: input.extraConfig }),
      });

    pluginRoot = (
      await Bun.$`mktemp -d ${join(Bun.env.TMPDIR ?? "/tmp", "spectre-subject.XXXXXX")}`.quiet()
    ).stdout
      .toString()
      .trim();
    const pluginDir = await preparePlugin(pluginRoot, "live", input.root ?? input.plugin);
    return startLive({
      workspace: input.directory,
      pluginDir,
      ...(input.env === undefined ? {} : { env: input.env }),
      ...(input.extraConfig === undefined ? {} : { extraConfig: input.extraConfig }),
    });
  };

  const live = await start().catch(async (cause) => {
    if (pluginRoot !== undefined) await Bun.$`rm -rf ${pluginRoot}`.nothrow().quiet();
    throw cause;
  });

  let stopped = false;
  const stop = async (): Promise<void> => {
    if (stopped) return;
    stopped = true;
    try {
      await live.stop();
    } finally {
      if (pluginRoot !== undefined) await Bun.$`rm -rf ${pluginRoot}`.nothrow().quiet();
    }
  };

  return {
    client: live.client,
    registered: () => live.registered(),
    stop,
  };
};
