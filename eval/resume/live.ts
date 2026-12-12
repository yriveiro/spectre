import { isAbsolute, join, resolve } from "node:path";
import { parseRegistered, REGISTERED } from "../catalogue";
import { connect, type Opencode } from "../opencode";

export type Live = {
  readonly client: Opencode;
  readonly model?: string;
  readonly root: string;
  readonly workspace: string;
  readonly logs: () => Promise<string>;
  readonly registered: () => ReadonlyArray<string> | undefined;
  readonly stop: () => Promise<void>;
};

const LISTENING = /server listening on http:\/\/127\.0\.0\.1:(\d+)/;

const VERSION = /(\d+)\.(\d+)\.(\d+)/;
const VERSION_LINE = /\bv?(\d+)\.(\d+)\.(\d+)\s*$/;

const parsed = (raw: string): readonly [number, number, number] | undefined => {
  const match = VERSION.exec(raw);
  if (match?.[1] === undefined || match[2] === undefined || match[3] === undefined)
    return undefined;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
};

const atLeast = (
  [major, minor, patch]: readonly [number, number, number],
  [wantedMajor, wantedMinor, wantedPatch]: readonly [number, number, number],
): boolean =>
  major !== wantedMajor
    ? major > wantedMajor
    : minor !== wantedMinor
      ? minor > wantedMinor
      : patch >= wantedPatch;

const outputVersion = (raw: string): readonly [number, number, number] | undefined => {
  for (const line of raw.split(/\r?\n/)) {
    const match = VERSION_LINE.exec(line);
    if (match?.[1] !== undefined && match[2] !== undefined && match[3] !== undefined)
      return [Number(match[1]), Number(match[2]), Number(match[3])];
  }
  return undefined;
};

const pinnedVersion = async (): Promise<string> => {
  const manifest = (await Bun.file(new URL("../../package.json", import.meta.url)).json()) as {
    readonly engines?: { readonly opencode?: unknown };
  };
  const range = manifest.engines?.opencode;
  if (typeof range !== "string" || parsed(range) === undefined)
    throw new Error("package.json: engines.opencode must name a minimum version");
  const [major, minor, patch] = parsed(range) as readonly [number, number, number];
  return `${major}.${minor}.${patch}`;
};

export type OpencodeCheck = {
  readonly command: string;
  readonly version?: string;
  readonly minimum: string;
  readonly ok: boolean;
  readonly detail: string;
};

export class LiveVersionError extends Error {
  constructor(check: OpencodeCheck) {
    super(
      `${check.command} reports ${check.version ?? check.detail}, below the pinned opencode ${check.minimum}. Install the pinned CLI or use the container.`,
    );
    this.name = "LiveVersionError";
  }
}

export const checkOpencodeVersion = async (opencode = "opencode"): Promise<OpencodeCheck> => {
  const minimum = await pinnedVersion();
  let stdout = "";
  let detail = "";
  let exitCode = 1;
  try {
    const run = await Bun.$`${opencode} --version`.nothrow().quiet();
    stdout = run.stdout.toString();
    detail = stdout.trim() || run.stderr.toString().trim();
    exitCode = run.exitCode;
  } catch (cause) {
    detail = cause instanceof Error ? cause.message : String(cause);
  }
  const version = outputVersion(stdout);
  const wanted = parsed(minimum);
  if (exitCode !== 0 || version === undefined || wanted === undefined)
    return { command: opencode, minimum, ok: false, detail: detail || `exit ${exitCode}` };
  return {
    command: opencode,
    version: version.join("."),
    minimum,
    ok: atLeast(version, wanted),
    detail,
  };
};

/**
 * The Console-managed providers do not cross into the Docker container, but they
 * work in a host server. This mode starts that server on a copy of the caller's
 * workspace inside a temporary root, with every path the server writes under
 * that root. The host login is the only host data it reads.
 */
export const renderLiveConfig = (input: {
  readonly pluginDir?: string;
  readonly extraConfig?: Readonly<Record<string, unknown>>;
}): string => {
  const extra = { ...(input.extraConfig ?? {}) };
  delete extra.plugins;
  return `${JSON.stringify(
    {
      ...extra,
      $schema: "https://opencode.ai/config.json",
      update: "disable",
      experimental: {},
      ...(input.pluginDir === undefined ? {} : { plugins: [input.pluginDir] }),
    },
    null,
    2,
  )}\n`;
};

const HOST_KEYS = [
  "PATH",
  "SHELL",
  "TERM",
  "LANG",
  "LC_ALL",
  "HTTPS_PROXY",
  "HTTP_PROXY",
  "NO_PROXY",
  "ALL_PROXY",
  "NODE_EXTRA_CA_CERTS",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
] as const;

/** An explicit env cannot move the server's home, temp, data, or config back onto the host. */
const ROOT_KEYS = new Set([
  "HOME",
  "TMPDIR",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_STATE_HOME",
  "XDG_CACHE_HOME",
  "OPENCODE_CONFIG",
  "OPENCODE_CONFIG_DIR",
  "OPENCODE_CONFIG_CONTENT",
  "OPENCODE_CONFIG_PROJECT_DISABLE",
  "OPENCODE_SERVER_PASSWORD",
]);

export const buildLiveEnv = (input: {
  readonly root: string;
  readonly password: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
}): Record<string, string> => {
  const child: Record<string, string> = {};
  for (const key of HOST_KEYS) {
    const value = Bun.env[key];
    if (value !== undefined) child[key] = value;
  }
  child.HOME = join(input.root, "home");
  child.TMPDIR = join(input.root, "tmp");
  child.XDG_DATA_HOME = join(input.root, "data");
  child.XDG_STATE_HOME = join(input.root, "state");
  child.XDG_CACHE_HOME = join(input.root, "cache");
  child.OPENCODE_CONFIG_DIR = join(input.root, "config");
  child.OPENCODE_CONFIG_PROJECT_DISABLE = "1";
  child.OPENCODE_SERVER_PASSWORD = input.password;
  for (const [key, value] of Object.entries(input.env ?? {})) {
    if (ROOT_KEYS.has(key)) continue;
    if (value === undefined) delete child[key];
    else child[key] = value;
  }
  return child;
};

/**
 * The provider-key slice of a caller env worth forwarding into the live
 * server: direct API keys (including OPENCODE_API_KEY) for providers whose
 * key OpenCode reads from the environment. The host login in opencode.db
 * never crosses; a supplied key is the supported way to authenticate an arm
 * whose provider the copied auth.json cannot serve.
 */
export const providerKeyEnv = (
  env: Readonly<Record<string, string | undefined>>,
): Record<string, string> => {
  const picked: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined && value !== "" && key.endsWith("_API_KEY")) picked[key] = value;
  }
  return picked;
};

export class LiveAuthMissingError extends Error {
  constructor() {
    super(
      "the host has no opencode auth. Run `opencode auth login` on the host, then retry the live eval.",
    );
    this.name = "LiveAuthMissingError";
  }
}

export class LiveAuthDatabaseError extends Error {
  constructor() {
    super(
      "the host login is database-backed (opencode.db), not auth.json. The live eval needs a legacy auth.json or a direct provider key.",
    );
    this.name = "LiveAuthDatabaseError";
  }
}

const mkdirp = async (path: string): Promise<void> => {
  const run = await Bun.$`mkdir -p ${path}`.nothrow().quiet();
  if (run.exitCode !== 0) throw new Error(`mkdir -p ${path} failed: ${run.stderr.toString()}`);
};

const chmod = async (path: string, mode: string): Promise<void> => {
  const run = await Bun.$`chmod ${mode} ${path}`.nothrow().quiet();
  if (run.exitCode !== 0) throw new Error(`chmod ${mode} ${path} failed: ${run.stderr.toString()}`);
};

const copyTree = async (from: string, to: string): Promise<void> => {
  await mkdirp(to);
  const run = await Bun.$`cp -a ${`${from}/.`} ${to}`.nothrow().quiet();
  if (run.exitCode !== 0) throw new Error(`cp -a ${from} ${to} failed: ${run.stderr.toString()}`);
};

/**
 * Replace the destination with the source, so a deletion in the temp project
 * lands too. The copy lands in a staging sibling first, so a failed copy leaves
 * the destination intact.
 */
export const mirrorTree = async (from: string, to: string): Promise<void> => {
  if (to === "") throw new Error("refusing to mirror into an empty path");
  if (!isAbsolute(to)) throw new Error(`refusing to mirror into a relative path: ${to}`);
  const target = resolve(to);
  if (target === "/") throw new Error('refusing to mirror into "/"');

  const suffix = crypto.randomUUID().slice(0, 8);
  const staging = `${target}.staging-${suffix}`;
  try {
    await copyTree(from, staging);
  } catch (cause) {
    await Bun.$`rm -rf ${staging}`.nothrow().quiet();
    throw cause;
  }

  const backup = `${target}.backup-${suffix}`;
  const existing = (await Bun.$`test -e ${target}`.nothrow().quiet()).exitCode === 0;
  if (existing) {
    const parked = await Bun.$`mv ${target} ${backup}`.nothrow().quiet();
    if (parked.exitCode !== 0) {
      await Bun.$`rm -rf ${staging}`.nothrow().quiet();
      throw new Error(`mv ${target} ${backup} failed: ${parked.stderr.toString()}`);
    }
  }

  const moved = await Bun.$`mv ${staging} ${target}`.nothrow().quiet();
  if (moved.exitCode !== 0) {
    if (existing) await Bun.$`mv ${backup} ${target}`.nothrow().quiet();
    await Bun.$`rm -rf ${staging}`.nothrow().quiet();
    throw new Error(`mv ${staging} ${target} failed: ${moved.stderr.toString()}`);
  }
  if (existing) await Bun.$`rm -rf ${backup}`.nothrow().quiet();
};

const copyPrivate = async (from: string, to: string): Promise<void> => {
  await Bun.write(to, Bun.file(from));
  await chmod(to, "600");
};

export const createLiveRoot = async (): Promise<string> => {
  const template = join(Bun.env.TMPDIR ?? "/tmp", "spectre-eval-live.XXXXXX");
  const made = await Bun.$`mktemp -d ${template}`.nothrow().quiet();
  if (made.exitCode !== 0)
    throw new Error(`mktemp -d ${template} failed: ${made.stderr.toString()}`);
  const root = made.stdout.toString().trim();
  for (const name of ["project", "config", "data", "state", "cache", "home", "tmp"])
    await mkdirp(join(root, name));
  await chmod(root, "700");
  return root;
};

export type CredentialPlan =
  | "env-only"
  | "import"
  | "legacy-copy"
  | "database-error"
  | "missing-error";

/**
 * The one decision credential transfer makes. Credentials exported from the
 * host store win first: they authenticate generation, and the export is
 * regenerated on every run while an auth.json file beside a database-backed
 * login may be months stale. A forwarded OPENCODE_API_KEY is the fallback
 * source (env-only) and also makes its provider visible in the catalogue.
 * Copying the legacy file is the last resort; with neither source the
 * failure names what is missing.
 */
export const credentialPlan = (input: {
  readonly hasOpencodeKey: boolean;
  readonly exported: number;
  readonly authExists: boolean;
  readonly databaseExists: boolean;
}): CredentialPlan => {
  // Imported credentials authenticate generation; a forwarded key alone only
  // makes its provider visible in the catalogue and is rejected by free
  // models that require the account session. Export therefore wins over
  // env-only whenever the host store yields credentials.
  if (input.exported > 0) return "import";
  if (input.hasOpencodeKey) return "env-only";
  if (input.authExists) return "legacy-copy";
  return input.databaseExists ? "database-error" : "missing-error";
};

export type CredentialRun = (
  argv: ReadonlyArray<string>,
  env: Readonly<Record<string, string | undefined>>,
) => Promise<{ readonly exitCode: number; readonly stdout: string }>;

const spawnCredentialRun: CredentialRun = async (argv, env) => {
  const proc = Bun.spawn([...argv], {
    env: env as Record<string, string>,
    stdout: "pipe",
    stderr: "ignore",
  });
  const stdout = await new Response(proc.stdout).text();
  return { exitCode: await proc.exited, stdout };
};

/**
 * The imported copy carries access tokens only, never refresh tokens. One
 * host login serves every opencode instance on the machine, and a refresh
 * performed inside an eval root could rotate the shared chain and disturb
 * the host session. Access tokens expire on their own; when one lapses the
 * next run re-exports a fresh payload.
 */
export const withoutRefreshTokens = (payload: string): string => {
  try {
    const parsed: unknown = JSON.parse(payload);
    if (!Array.isArray(parsed)) return payload;
    for (const entry of parsed) {
      if (entry !== null && typeof entry === "object") {
        const value = (entry as { value?: unknown }).value;
        if (value !== null && typeof value === "object")
          delete (value as Record<string, unknown>).refresh;
      }
    }
    return JSON.stringify(parsed);
  } catch {
    return payload;
  }
};

export const exportHostPayload = async (
  command: string,
  run: CredentialRun = spawnCredentialRun,
): Promise<string> => {
  const attempt = await run([command, "auth", "export"], { ...Bun.env }).catch(() => undefined);
  return attempt !== undefined && attempt.exitCode === 0 ? attempt.stdout : "";
};

const exportedCount = (stdout: string): number => {
  try {
    const parsed: unknown = JSON.parse(stdout);
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
};

/**
 * Put host credentials into the isolated root without copying the host data
 * directory (the DB is gigabytes). The host CLI exports its stored
 * credentials and the same CLI imports them under the live env, so the
 * transfer is regenerated on every run and never rides a stale file. The
 * export payload exists only as a 0600 file inside the 0700 root for the
 * import call and is deleted immediately after.
 */
export const transferHostCredentials = async (input: {
  readonly root: string;
  readonly password: string;
  readonly command: string;
  readonly hostDir?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly run?: CredentialRun;
}): Promise<CredentialPlan> => {
  const run = input.run ?? spawnCredentialRun;
  const home = Bun.env.HOME;
  const dataHome =
    Bun.env.XDG_DATA_HOME ??
    (home === undefined || home === "" ? undefined : join(home, ".local/share"));
  const hostDir =
    input.hostDir ?? (dataHome === undefined ? undefined : join(dataHome, "opencode"));
  const auth = hostDir === undefined ? undefined : join(hostDir, "auth.json");
  const databaseExists =
    hostDir !== undefined && (await Bun.file(join(hostDir, "opencode.db")).exists());
  const authExists = auth !== undefined && (await Bun.file(auth).exists());
  const hasOpencodeKey =
    input.env?.OPENCODE_API_KEY !== undefined && input.env.OPENCODE_API_KEY !== "";

  let exported = 0;
  let payload = "";
  payload = await exportHostPayload(input.command, run);
  exported = exportedCount(payload);

  let plan = credentialPlan({ hasOpencodeKey, exported, authExists, databaseExists });
  if (plan === "import") {
    const file = join(input.root, "auth-export.json");
    await Bun.write(file, withoutRefreshTokens(payload));
    await chmod(file, "600");
    const imported = await run(
      [input.command, "auth", "import", file],
      buildLiveEnv({
        root: input.root,
        password: input.password,
        ...(input.env === undefined ? {} : { env: input.env }),
      }),
    ).catch(() => undefined);
    await Bun.file(file)
      .delete()
      .catch(() => undefined);
    if (imported?.exitCode !== 0)
      plan = credentialPlan({ hasOpencodeKey, exported: 0, authExists, databaseExists });
  }

  if (plan === "database-error") throw new LiveAuthDatabaseError();
  if (plan === "missing-error") throw new LiveAuthMissingError();
  if (plan === "legacy-copy" && auth !== undefined) {
    const target = join(input.root, "data", "opencode");
    await mkdirp(target);
    await copyPrivate(auth, join(target, "auth.json"));
    const account = hostDir === undefined ? undefined : join(hostDir, "account.json");
    if (account !== undefined && (await Bun.file(account).exists()))
      await copyPrivate(account, join(target, "account.json"));
  }
  return plan;
};

const removeAuth = async (root: string): Promise<void> => {
  const target = join(root, "data", "opencode");
  await Bun.$`rm -f ${join(target, "auth.json")} ${join(target, "account.json")}`.nothrow().quiet();
};

type LiveModelEntry = {
  readonly providerID: string;
  readonly id: string;
  readonly variants: ReadonlyArray<{ readonly id: string }>;
};

export const hasModel = (models: ReadonlyArray<LiveModelEntry>, targetModel: string): boolean => {
  const slash = targetModel.indexOf("/");
  if (slash === -1) return false;
  const providerID = targetModel.slice(0, slash);
  const rest = targetModel.slice(slash + 1);
  const [id, variant] = rest.split("#");
  return models.some(
    (model) =>
      model.providerID === providerID &&
      model.id === id &&
      (variant === undefined || model.variants.some((one) => one.id === variant)),
  );
};

export type CatalogueWait =
  | { readonly reason: "timeout" }
  | { readonly reason: "unreachable"; readonly failure: unknown };

export const waitForCatalogue = async <T>(input: {
  readonly fetchModels: () => Promise<ReadonlyArray<T>>;
  readonly maxAttempts?: number;
  readonly delayMs?: number;
  readonly sleep?: (ms: number) => Promise<unknown>;
}): Promise<CatalogueWait | undefined> => {
  const maxAttempts = input.maxAttempts ?? 60;
  const delayMs = input.delayMs ?? 300;
  const sleep = input.sleep ?? Bun.sleep;
  const deadline = Date.now() + maxAttempts * delayMs;
  let answered = false;
  let failure: unknown;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const models = await input.fetchModels();
      answered = true;
      if (models.length > 0) return undefined;
    } catch (cause) {
      answered = false;
      failure = cause;
    }
    if (attempt + 1 >= maxAttempts || Date.now() >= deadline) break;
    await sleep(delayMs);
  }

  return answered ? { reason: "timeout" } : { reason: "unreachable", failure };
};

export const waitForLiveModel = async <T extends LiveModelEntry>(input: {
  readonly fetchModels: () => Promise<ReadonlyArray<T>>;
  readonly model: string;
  readonly maxAttempts?: number;
  readonly delayMs?: number;
  readonly sleep?: (ms: number) => Promise<unknown>;
}): Promise<
  | { readonly ok: true; readonly models: ReadonlyArray<T> }
  | { readonly ok: false; readonly reason: "unreachable"; readonly failure: unknown }
  | { readonly ok: false; readonly reason: "missing-model"; readonly models: ReadonlyArray<T> }
> => {
  const maxAttempts = input.maxAttempts ?? 60;
  const delayMs = input.delayMs ?? 300;
  const sleep = input.sleep ?? Bun.sleep;
  let models: ReadonlyArray<T> | undefined;
  let failure: unknown;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      models = await input.fetchModels();
      if (hasModel(models, input.model)) {
        return { ok: true, models };
      }
    } catch (cause) {
      failure = cause;
    }
    if (attempt + 1 < maxAttempts) {
      await sleep(delayMs);
    }
  }

  if (models === undefined) {
    return { ok: false, reason: "unreachable", failure };
  }
  return { ok: false, reason: "missing-model", models };
};

const stopSpawned = async (
  proc: Bun.ReadableSubprocess,
  pumps: Promise<unknown>,
): Promise<void> => {
  proc.kill();
  const exited = await Promise.race([
    proc.exited.then(() => true),
    Bun.sleep(2000).then(() => false),
  ]);
  if (!exited) {
    proc.kill("SIGKILL");
    await Promise.race([proc.exited, Bun.sleep(1000)]);
  }
  await Promise.race([pumps, Bun.sleep(500)]);
};

type Launched = {
  readonly proc: Bun.ReadableSubprocess;
  readonly pumps: Promise<unknown>;
  readonly client: Opencode;
  readonly logs: () => string;
  readonly registered: () => ReadonlyArray<string> | undefined;
};

const modelProblem = async (client: Opencode, model: string): Promise<string | undefined> => {
  const ready = await waitForLiveModel({ fetchModels: () => client.models(), model });
  if (ready.ok) return undefined;
  if (ready.reason === "unreachable")
    return `the live server did not answer: ${ready.failure instanceof Error ? ready.failure.message : String(ready.failure)}`;
  return `the live model "${model}" is not in the catalogue. Providers: ${[...new Set(ready.models.map((one) => one.providerID))].join(", ")}`;
};

const catalogueProblem = async (client: Opencode): Promise<string | undefined> => {
  const problem = await waitForCatalogue({ fetchModels: () => client.models() });
  if (problem === undefined) return undefined;
  if (problem.reason === "timeout") return "the live catalogue stayed empty";
  return `the live server did not answer: ${problem.failure instanceof Error ? problem.failure.message : String(problem.failure)}`;
};

const startupProblem = async (
  client: Opencode,
  model: string | undefined,
): Promise<string | undefined> => {
  if (model === undefined) return catalogueProblem(client);
  return modelProblem(client, model);
};

const launch = async (input: {
  readonly command: string;
  readonly workspace: string;
  readonly root: string;
  readonly password: string;
  readonly model?: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
}): Promise<Launched> => {
  const port = Bun.env.SPECTRE_EVAL_LIVE_PORT ?? "0";
  const proc = Bun.spawn(
    [input.command, "serve", "--port", port, "--log-level", "info", "--print-logs"],
    {
      cwd: input.workspace,
      env: buildLiveEnv({
        root: input.root,
        password: input.password,
        ...(input.env === undefined ? {} : { env: input.env }),
      }),
      stdout: "pipe",
      stderr: "pipe",
    },
  );

  let seen = "";
  const decoder = new TextDecoder();
  const pump = async (source: ReadableStream<Uint8Array>) => {
    const reader = source.getReader();
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) return;
      seen += decoder.decode(chunk.value, { stream: true });
    }
  };
  const pumps = Promise.all([pump(proc.stdout), pump(proc.stderr)]);

  const fail = async (why: string): Promise<never> => {
    await stopSpawned(proc, pumps);
    throw new Error(why);
  };

  let assigned: number | undefined;
  for (let attempt = 0; attempt < 60; attempt++) {
    const match = seen.match(LISTENING);
    if (match?.[1] !== undefined) {
      assigned = Number(match[1]);
      break;
    }
    await Bun.sleep(100);
  }
  if (assigned === undefined) return fail(`the live server did not start\n${seen}`);

  const client = connect(input.workspace, `http://127.0.0.1:${assigned}`, input.password);
  const problem = await startupProblem(client, input.model);
  if (problem !== undefined) return fail(`${problem}\n${seen}`);

  return {
    proc,
    pumps,
    client,
    logs: () => seen,
    registered: () => (REGISTERED.test(seen) ? parseRegistered(seen) : undefined),
  };
};

const stopLive = async (input: {
  readonly launched: Launched | undefined;
  readonly root: string;
  readonly workspace: string;
  readonly target: string;
  readonly keep: boolean;
}): Promise<void> => {
  if (input.launched !== undefined) await stopSpawned(input.launched.proc, input.launched.pumps);

  await removeAuth(input.root);
  if (input.keep) {
    console.log(`  kept   the live root ${input.root}`);
    return;
  }

  try {
    await mirrorTree(input.workspace, input.target);
  } catch (cause) {
    const why = cause instanceof Error ? cause.message : String(cause);
    throw new Error(
      `mirroring ${input.workspace} back to ${input.target} failed; the live root ${input.root} is kept for recovery: ${why}`,
    );
  }
  await Bun.$`rm -rf ${input.root}`.nothrow().quiet();
};

export type StartLiveInput = {
  readonly workspace: string;
  readonly pluginDir?: string;
  readonly model?: string;
  readonly keep?: boolean;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly extraConfig?: Readonly<Record<string, unknown>>;
  readonly opencode?: string;
};

export const startLive = async (input: StartLiveInput): Promise<Live> => {
  const command = input.opencode ?? "opencode";
  const check = await checkOpencodeVersion(command);
  if (!check.ok) throw new LiveVersionError(check);

  const root = await createLiveRoot();
  const workspace = join(root, "project");
  const password = crypto.randomUUID();
  let launched: Launched | undefined;
  let stopping: Promise<void> | undefined;
  let finished = false;

  const stop = (): Promise<void> => {
    if (finished) return Promise.resolve();
    if (stopping !== undefined) return stopping;

    const attempt = stopLive({
      launched,
      root,
      workspace,
      target: input.workspace,
      keep: input.keep === true,
    }).then(
      () => {
        finished = true;
        if (stopping === attempt) stopping = undefined;
      },
      (cause) => {
        if (stopping === attempt) stopping = undefined;
        throw cause;
      },
    );

    stopping = attempt;
    return attempt;
  };

  try {
    await copyTree(input.workspace, workspace);
    await Bun.write(join(root, "config", "opencode.json"), renderLiveConfig(input));
    await transferHostCredentials({ root, password, command, env: input.env });
    const running = await launch({
      command,
      workspace,
      root,
      password,
      model: input.model,
      ...(input.env === undefined ? {} : { env: input.env }),
    });
    launched = running;
    return {
      client: running.client,
      model: input.model,
      root,
      workspace,
      logs: async () => running.logs(),
      registered: running.registered,
      stop,
    };
  } catch (cause) {
    await Bun.$`rm -rf ${root}`.nothrow().quiet();
    throw cause;
  }
};
