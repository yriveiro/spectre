import { join } from "node:path";
import { preparePlugin } from "./container";
import { type Live, startLive } from "./resume/live";

export type Subject = {
  readonly client: Live["client"];
  readonly registered: () => ReadonlyArray<string> | undefined;
  readonly stop: () => Promise<void>;
};

export const startHost = async (input: {
  readonly plugin?: string;
  readonly root?: string;
  readonly directory: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly extraConfig?: Readonly<Record<string, unknown>>;
}): Promise<Subject> => {
  let pluginRoot: string | undefined;

  const start = async (): Promise<Live> => {
    await Bun.$`mkdir -p ${input.directory}`.quiet();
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
