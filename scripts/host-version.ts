const manifest = (await Bun.file(`${import.meta.dir}/../package.json`).json()) as {
  dependencies: Record<string, string | undefined>;
};

export const HOST_VERSION = manifest.dependencies["@opencode/plugin"];

if (HOST_VERSION === undefined)
  throw new Error("package.json: dependencies['@opencode/plugin'] is absent");
