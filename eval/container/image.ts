/** The repo root, from `eval/container/`. */
export const REPO = Bun.fileURLToPath(new URL("../../", import.meta.url));

export const IMAGE = Bun.env.SPECTRE_EVAL_IMAGE ?? "spectre-eval:2.4.5";

export const ensureImage = async (build: boolean): Promise<void> => {
  if (!(await Bun.file(`${REPO}/node_modules/effect/package.json`).exists()))
    throw new Error(`${REPO}: run bun install first, the plugin's dependencies are not there`);

  const found = await Bun.$`docker image inspect ${IMAGE}`.nothrow().quiet();
  if (!build && found.exitCode === 0) return;

  const built =
    await Bun.$`docker build -t ${IMAGE} -f ${REPO}/docker/Dockerfile ${REPO}/docker`.nothrow().quiet();
  if (built.exitCode !== 0)
    throw new Error(`docker build ${IMAGE} failed:\n${built.stderr.toString()}${built.stdout.toString()}`);
};
