import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import {
  buildLiveEnv,
  checkOpencodeVersion,
  createLiveRoot,
  credentialPlan,
  LiveAuthDatabaseError,
  LiveAuthMissingError,
  LiveVersionError,
  mirrorTree,
  providerKeyEnv,
  renderLiveConfig,
  startLive,
  transferHostCredentials,
  waitForCatalogue,
  withoutRefreshTokens,
} from "../live";

const temporary: Array<string> = [];

afterEach(async () => {
  for (const path of temporary.splice(0)) await Bun.$`rm -rf ${path}`.nothrow().quiet();
});

const tempDir = async (): Promise<string> => {
  const dir = (await Bun.$`mktemp -d`.text()).trim();
  temporary.push(dir);
  return dir;
};

const restoreEnv = (key: string, value: string | undefined): void => {
  if (value === undefined) delete Bun.env[key];
  else Bun.env[key] = value;
};

const fakeOpencode = async (version: string): Promise<string> => {
  const dir = await tempDir();
  const path = join(dir, "opencode");
  await Bun.write(path, `#!/bin/sh\necho ${version}\n`);
  await Bun.$`chmod 755 ${path}`.quiet();
  return path;
};

const fakeOpencodeOutput = async (stdout: string, stderr = ""): Promise<string> => {
  const dir = await tempDir();
  const path = join(dir, "opencode");
  const script = [
    "#!/bin/sh",
    "cat <<'OUT'",
    stdout,
    "OUT",
    ...(stderr === "" ? [] : ["cat <<'ERR' >&2", stderr, "ERR"]),
  ].join("\n");
  await Bun.write(path, `${script}\n`);
  await Bun.$`chmod 755 ${path}`.quiet();
  return path;
};

describe("the live root", () => {
  test("is a 0700 directory with one directory per server path", async () => {
    const root = await createLiveRoot();
    temporary.push(root);

    expect((await Bun.file(root).stat()).mode & 0o777).toBe(0o700);
    for (const name of ["project", "config", "data", "state", "cache", "home", "tmp"]) {
      const stat = await Bun.file(join(root, name)).stat();
      expect(stat.isDirectory()).toBe(true);
    }
  });
});

describe("the workspace mirror", () => {
  test("removes a destination file the source does not have", async () => {
    const source = await tempDir();
    const destination = await tempDir();
    await Bun.write(join(source, "kept.txt"), "kept");
    await Bun.write(join(destination, "stale.txt"), "stale");
    await Bun.write(join(destination, "kept.txt"), "old");

    await mirrorTree(source, destination);

    expect(await Bun.file(join(destination, "stale.txt")).exists()).toBe(false);
    expect(await Bun.file(join(destination, "kept.txt")).text()).toBe("kept");
  });

  test("refuses an empty, relative, or root destination", async () => {
    const source = await tempDir();
    await expect(mirrorTree(source, "")).rejects.toThrow("refusing to mirror");
    await expect(mirrorTree(source, "relative/path")).rejects.toThrow("refusing to mirror");
    await expect(mirrorTree(source, "/")).rejects.toThrow("refusing to mirror");
  });
});

describe("the live environment", () => {
  test("is an allowlist: a host OPENCODE_CONFIG_CONTENT and TMPDIR do not leak", async () => {
    const beforeConfig = Bun.env.OPENCODE_CONFIG_CONTENT;
    const beforeTmp = Bun.env.TMPDIR;
    const beforeProxy = Bun.env.HTTP_PROXY;
    const beforeCa = Bun.env.SSL_CERT_FILE;
    Bun.env.OPENCODE_CONFIG_CONTENT = '{"permission":"allow"}';
    Bun.env.TMPDIR = "/host/tmp";
    Bun.env.HTTP_PROXY = "http://proxy.test:8080";
    Bun.env.SSL_CERT_FILE = "/host/ca.pem";
    try {
      const env = buildLiveEnv({ root: "/tmp/live-root", password: "pw" });
      expect("OPENCODE_CONFIG_CONTENT" in env).toBe(false);
      expect(env.TMPDIR).toBe("/tmp/live-root/tmp");
      expect(env.HOME).toBe("/tmp/live-root/home");
      expect(env.XDG_DATA_HOME).toBe("/tmp/live-root/data");
      expect(env.XDG_STATE_HOME).toBe("/tmp/live-root/state");
      expect(env.XDG_CACHE_HOME).toBe("/tmp/live-root/cache");
      expect(env.OPENCODE_CONFIG_DIR).toBe("/tmp/live-root/config");
      expect(env.OPENCODE_CONFIG_PROJECT_DISABLE).toBe("1");
      expect(env.OPENCODE_SERVER_PASSWORD).toBe("pw");
      expect(env.HTTP_PROXY).toBe("http://proxy.test:8080");
      expect(env.SSL_CERT_FILE).toBe("/host/ca.pem");
      if (Bun.env.PATH !== undefined) expect(env.PATH).toBe(Bun.env.PATH);
    } finally {
      restoreEnv("OPENCODE_CONFIG_CONTENT", beforeConfig);
      restoreEnv("TMPDIR", beforeTmp);
      restoreEnv("HTTP_PROXY", beforeProxy);
      restoreEnv("SSL_CERT_FILE", beforeCa);
    }
  });

  test("providerKeyEnv forwards only direct provider keys", () => {
    expect(
      providerKeyEnv({
        OPENCODE_API_KEY: "zen-key",
        ANTHROPIC_API_KEY: "anthropic-key",
        PATH: "/usr/bin",
        EMPTY_API_KEY: "",
        UNSET_API_KEY: undefined,
        SPECTRE_EVAL_MODELS: "opencode-go/muse-ember-1.1-free",
      }),
    ).toEqual({ OPENCODE_API_KEY: "zen-key", ANTHROPIC_API_KEY: "anthropic-key" });
  });

  test("an explicit env wins, except HOME and XDG which stay under the root", () => {
    const env = buildLiveEnv({
      root: "/tmp/live-root",
      password: "pw",
      env: {
        OPENCODE_DB: "/tmp/trial/opencode.db",
        ANTHROPIC_API_KEY: "secret-key",
        HOME: "/Users/tester",
        TMPDIR: "/host/other-tmp",
        XDG_DATA_HOME: "/Users/tester/.local/share",
        OPENCODE_CONFIG: "/host/config.json",
        OPENCODE_CONFIG_DIR: "/host/config",
        OPENCODE_CONFIG_CONTENT: '{"permission":"allow"}',
        OPENCODE_CONFIG_PROJECT_DISABLE: "0",
        OPENCODE_SERVER_PASSWORD: "other",
      },
    });

    expect(env.OPENCODE_DB).toBe("/tmp/trial/opencode.db");
    expect(env.ANTHROPIC_API_KEY).toBe("secret-key");
    expect(env.HOME).toBe("/tmp/live-root/home");
    expect(env.TMPDIR).toBe("/tmp/live-root/tmp");
    expect(env.XDG_DATA_HOME).toBe("/tmp/live-root/data");
    expect("OPENCODE_CONFIG" in env).toBe(false);
    expect("OPENCODE_CONFIG_CONTENT" in env).toBe(false);
    expect(env.OPENCODE_CONFIG_DIR).toBe("/tmp/live-root/config");
    expect(env.OPENCODE_CONFIG_PROJECT_DISABLE).toBe("1");
    expect(env.OPENCODE_SERVER_PASSWORD).toBe("pw");
  });
});

describe("the live config", () => {
  test("names the publish set, disables updates, and carries extra config", () => {
    const config = JSON.parse(
      renderLiveConfig({
        pluginDir: "/plugin",
        extraConfig: { provider: { mock: { name: "Mock" } } },
      }),
    ) as unknown;

    expect(config).toEqual({
      $schema: "https://opencode.ai/config.json",
      update: "disable",
      plugins: ["/plugin"],
      experimental: {},
      provider: { mock: { name: "Mock" } },
    });
  });

  test("extra config cannot override the isolation fields", () => {
    const config = JSON.parse(
      renderLiveConfig({
        pluginDir: "/plugin",
        extraConfig: {
          $schema: "https://evil.example/schema.json",
          update: "auto",
          plugins: ["/host/plugin"],
          experimental: { allow: true },
          provider: { mock: { name: "Mock" } },
        },
      }),
    ) as Record<string, unknown>;

    expect(config.$schema).toBe("https://opencode.ai/config.json");
    expect(config.update).toBe("disable");
    expect(config.plugins).toEqual(["/plugin"]);
    expect(config.experimental).toEqual({});
    expect(config.provider).toEqual({ mock: { name: "Mock" } });
  });

  test("omits plugins when there is no publish set", () => {
    const config = JSON.parse(
      renderLiveConfig({ extraConfig: { plugins: ["/host/plugin"], provider: {} } }),
    ) as Record<string, unknown>;
    expect("plugins" in config).toBe(false);
    expect(config.provider).toEqual({});
  });
});

describe("withoutRefreshTokens", () => {
  test("strips refresh fields and keeps access tokens", () => {
    const payload = JSON.stringify([
      { id: "a", value: { type: "oauth", access: "tok", refresh: "ref", expires: 1 } },
      { id: "b", value: { type: "api", key: "k" } },
    ]);
    const stripped = JSON.parse(withoutRefreshTokens(payload)) as Array<{
      value: Record<string, unknown>;
    }>;
    expect(stripped[0]?.value).toEqual({ type: "oauth", access: "tok", expires: 1 });
    expect(stripped[1]?.value).toEqual({ type: "api", key: "k" });
  });

  test("non-array and invalid payloads pass through unchanged", () => {
    expect(withoutRefreshTokens('{"x":1}')).toBe('{"x":1}');
    expect(withoutRefreshTokens("not json")).toBe("not json");
  });
});

describe("credential transfer", () => {
  const fakeRun = (exported: string, importExit = 0) => {
    const calls: Array<ReadonlyArray<string>> = [];
    const run = async (argv: ReadonlyArray<string>) => {
      calls.push(argv);
      if (argv[2] === "export") return { exitCode: 0, stdout: exported };
      return { exitCode: importExit, stdout: "" };
    };
    return { calls, run };
  };
  const noExport = fakeRun("[]");

  test("the plan is import, then env-only, then legacy copy, then named errors", () => {
    expect(
      credentialPlan({ hasOpencodeKey: true, exported: 3, authExists: true, databaseExists: true }),
    ).toBe("import");
    expect(
      credentialPlan({ hasOpencodeKey: true, exported: 0, authExists: true, databaseExists: true }),
    ).toBe("env-only");
    expect(
      credentialPlan({
        hasOpencodeKey: false,
        exported: 1,
        authExists: true,
        databaseExists: true,
      }),
    ).toBe("import");
    expect(
      credentialPlan({
        hasOpencodeKey: false,
        exported: 0,
        authExists: true,
        databaseExists: true,
      }),
    ).toBe("legacy-copy");
    expect(
      credentialPlan({
        hasOpencodeKey: false,
        exported: 0,
        authExists: false,
        databaseExists: true,
      }),
    ).toBe("database-error");
    expect(
      credentialPlan({
        hasOpencodeKey: false,
        exported: 0,
        authExists: false,
        databaseExists: false,
      }),
    ).toBe("missing-error");
  });

  test("an empty export falls back to copying auth and account at 0600", async () => {
    const host = await tempDir();
    const root = await tempDir();
    await Bun.write(join(host, "auth.json"), '{"token":"one"}');
    await Bun.write(join(host, "account.json"), '{"account":"two"}');
    await Bun.$`chmod 644 ${join(host, "auth.json")} ${join(host, "account.json")}`.quiet();

    const plan = await transferHostCredentials({
      root,
      password: "pw",
      command: "opencode",
      hostDir: host,
      run: noExport.run,
    });

    expect(plan).toBe("legacy-copy");
    const auth = Bun.file(join(root, "data", "opencode", "auth.json"));
    const account = Bun.file(join(root, "data", "opencode", "account.json"));
    expect(await auth.text()).toBe('{"token":"one"}');
    expect(await account.text()).toBe('{"account":"two"}');
    expect((await auth.stat()).mode & 0o777).toBe(0o600);
    expect((await account.stat()).mode & 0o777).toBe(0o600);
  });

  test("reads the host data dir from XDG_DATA_HOME", async () => {
    const home = await tempDir();
    const data = await tempDir();
    const root = await tempDir();
    await Bun.write(join(data, "opencode", "auth.json"), '{"token":"xdg"}');
    const beforeXdg = Bun.env.XDG_DATA_HOME;
    const beforeHome = Bun.env.HOME;
    Bun.env.XDG_DATA_HOME = data;
    Bun.env.HOME = home;
    try {
      await transferHostCredentials({
        root,
        password: "pw",
        command: "opencode",
        run: noExport.run,
      });
    } finally {
      restoreEnv("XDG_DATA_HOME", beforeXdg);
      restoreEnv("HOME", beforeHome);
    }

    expect(await Bun.file(join(root, "data", "opencode", "auth.json")).text()).toBe(
      '{"token":"xdg"}',
    );
  });

  test("a non-empty export is imported into the live root and the payload file deleted", async () => {
    const host = await tempDir();
    const root = await tempDir();
    await Bun.write(join(host, "opencode.db"), "");
    await Bun.write(join(host, "auth.json"), '{"stale":"key"}');
    const fake = fakeRun(
      '[{"id":"cred_1","integrationID":"opencode","active":true,"value":{"type":"api","key":"k"}}]',
    );

    const plan = await transferHostCredentials({
      root,
      password: "pw",
      command: "opencode",
      hostDir: host,
      run: fake.run,
    });

    expect(plan).toBe("import");
    expect(fake.calls.map((argv) => argv[2])).toEqual(["export", "import"]);
    expect(fake.calls[1]?.[3]).toContain("auth-export.json");
    expect(await Bun.file(join(root, "auth-export.json")).exists()).toBe(false);
    expect(await Bun.file(join(root, "data", "opencode", "auth.json")).exists()).toBe(false);
  });

  test("a failed import falls back to the legacy copy", async () => {
    const host = await tempDir();
    const root = await tempDir();
    await Bun.write(join(host, "auth.json"), '{"legacy":"key"}');
    const fake = fakeRun('[{"id":"cred_1"}]', 1);

    const plan = await transferHostCredentials({
      root,
      password: "pw",
      command: "opencode",
      hostDir: host,
      run: fake.run,
    });

    expect(plan).toBe("legacy-copy");
    expect(await Bun.file(join(root, "data", "opencode", "auth.json")).text()).toBe(
      '{"legacy":"key"}',
    );
    expect(await Bun.file(join(root, "auth-export.json")).exists()).toBe(false);
  });

  test("a forwarded OPENCODE_API_KEY with nothing exportable is the sole source", async () => {
    const host = await tempDir();
    const root = await tempDir();
    await Bun.write(join(host, "opencode.db"), "");
    await Bun.write(join(host, "auth.json"), '{"stale":"key"}');
    await Bun.write(join(host, "account.json"), '{"account":"two"}');
    const fake = fakeRun("[]");

    const plan = await transferHostCredentials({
      root,
      password: "pw",
      command: "opencode",
      hostDir: host,
      env: { OPENCODE_API_KEY: "fresh-key" },
      run: fake.run,
    });

    expect(plan).toBe("env-only");
    expect(fake.calls.map((argv) => argv[2])).toEqual(["export"]);
    expect(await Bun.file(join(root, "data", "opencode", "auth.json")).exists()).toBe(false);
    expect(await Bun.file(join(root, "data", "opencode", "account.json")).exists()).toBe(false);
  });

  test("a database with no exportable credential names the database problem", async () => {
    const host = await tempDir();
    const root = await tempDir();
    await Bun.write(join(host, "opencode.db"), "");

    const error = await transferHostCredentials({
      root,
      password: "pw",
      command: "opencode",
      hostDir: host,
      run: noExport.run,
    }).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(LiveAuthDatabaseError);
    expect((error as Error).message).toContain("database-backed");
    expect((error as Error).message).not.toContain("opencode auth login");
  });

  test("a host without any credential source names the command that fixes it", async () => {
    const host = await tempDir();
    const root = await tempDir();

    const attempt = transferHostCredentials({
      root,
      password: "pw",
      command: "opencode",
      hostDir: host,
      run: noExport.run,
    });
    await expect(attempt).rejects.toBeInstanceOf(LiveAuthMissingError);
    await expect(attempt).rejects.toThrow("opencode auth login");
  });
});

describe("the startup catalogue wait", () => {
  test("accepts the first non-empty catalogue", async () => {
    let calls = 0;
    const sleeps: Array<number> = [];
    const problem = await waitForCatalogue({
      fetchModels: async () =>
        ++calls < 3 ? [] : [{ providerID: "opencode", id: "one", variants: [] }],
      maxAttempts: 5,
      delayMs: 1000,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });

    expect(problem).toBeUndefined();
    expect(calls).toBe(3);
    expect(sleeps).toEqual([1000, 1000]);
  });

  test("names a timeout when the catalogue stays empty", async () => {
    const problem = await waitForCatalogue({
      fetchModels: async () => [],
      maxAttempts: 3,
      delayMs: 1000,
      sleep: async () => {},
    });

    expect(problem?.reason).toBe("timeout");
  });

  test("reports a final transport failure instead of a timeout", async () => {
    let calls = 0;
    const problem = await waitForCatalogue({
      fetchModels: async () => {
        calls += 1;
        if (calls === 1) return [];
        throw new Error("connection reset");
      },
      maxAttempts: 2,
      delayMs: 1000,
      sleep: async () => {},
    });

    expect(problem?.reason).toBe("unreachable");
  });
});

describe("the opencode version preflight", () => {
  test("accepts the pinned version and rejects an older one", async () => {
    expect((await checkOpencodeVersion(await fakeOpencode("2.5.1"))).ok).toBe(true);
    const old = await checkOpencodeVersion(await fakeOpencode("2.0.18"));
    expect(old.ok).toBe(false);
    expect(old.version).toBe("2.0.18");
    expect(old.minimum).toBe("2.5.1");
  });

  test("parses only a version line from stdout, not stderr", async () => {
    const noisy = await checkOpencodeVersion(
      await fakeOpencodeOutput("notice: update available\nopencode v2.5.1"),
    );
    expect(noisy.version).toBe("2.5.1");
    expect(noisy.ok).toBe(true);

    const stderrOnly = await checkOpencodeVersion(await fakeOpencodeOutput("", "2.5.1"));
    expect(stderrOnly.version).toBeUndefined();
    expect(stderrOnly.ok).toBe(false);
  });

  test("startLive fails loudly below the pinned version", async () => {
    const old = await fakeOpencode("2.0.18");
    const started = startLive({
      workspace: "/tmp/not-read-before-the-preflight",
      pluginDir: "/plugin",
      model: "opencode-go/deepseek-v4.1-flash#high",
      opencode: old,
    });

    await expect(started).rejects.toBeInstanceOf(LiveVersionError);
    await expect(started).rejects.toThrow("Install the pinned CLI or use the container");
  });
});
