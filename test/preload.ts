const base = (Bun.env.TMPDIR ?? "/tmp").replace(/\/+$/, "");
const configPath = `${base}/spectre-test-gitconfig-${process.pid}`;

await Bun.write(configPath, "[commit]\n\tgpgsign = false\n[tag]\n\tgpgsign = false\n");

for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"] as const) {
  delete Bun.env[key];
  delete process.env[key];
}

// `GIT_CONFIG_COUNT` and its KEY/VALUE pairs outrank every config file, so a caller
// that exports them (the documented test command does, to disable commit signing)
// would override the temporary repos this suite configures. The preload owns git
// config for the run, so the injection goes too.
delete Bun.env.GIT_CONFIG_PARAMETERS;
delete process.env.GIT_CONFIG_PARAMETERS;
for (const key of Object.keys(Bun.env)) {
  if (/^GIT_CONFIG_(COUNT|KEY_\d+|VALUE_\d+)$/.test(key)) {
    delete Bun.env[key];
    delete process.env[key];
  }
}

Bun.env.GIT_CONFIG_GLOBAL = configPath;
Bun.env.GIT_CONFIG_NOSYSTEM = "1";
