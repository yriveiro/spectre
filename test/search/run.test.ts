import { afterEach, describe, expect, test } from "bun:test";
import type { Plugin } from "@opencode/plugin/effect";
import { Effect } from "effect";
import { Process } from "#tools/process";

const ask = (
  root: string,
  argv: readonly string[],
  options?: { fresh?: boolean; timeoutMs?: number },
) => Effect.runPromise(run(root, argv, options).pipe(Effect.provide(Process.layer)));

import { probeWith } from "../../tools/definitions/search/probe";
import { run, scope } from "../../tools/definitions/search/run";
import { captureGuard, hostContext, toolEvent } from "./host";

/**
 * The probe and the runner against a fake binary, never the real ripwire.
 * Each test writes its own executable script to its own temp directory and
 * hands it over through `SPECTRE_RIPWIRE`, which wins over PATH — so the
 * installed ripwire never leaks into an assertion, and the probe's per-path
 * cache never collides between tests.
 */

const ctx = {} as Plugin.Context;

const dirs: Array<string> = [];

const tempDir = (): string => {
  const dir = Bun.spawnSync(["mktemp", "-d"]).stdout.toString().trim();
  dirs.push(dir);
  return dir;
};

afterEach(async () => {
  const created = dirs.splice(0);
  await Promise.all(created.map((dir) => Bun.spawn(["rm", "-rf", dir]).exited));
});

const makeBin = async (body: string): Promise<{ dir: string; bin: string }> => {
  const dir = tempDir();
  const bin = `${dir}/ripwire`;
  await Bun.write(bin, body);
  const proc = Bun.spawn(["chmod", "+x", bin]);
  await proc.exited;
  return { dir, bin };
};

const withBinary = async (bin: string, fn: () => Promise<void>): Promise<void> => {
  const prev = Bun.env.SPECTRE_RIPWIRE;
  try {
    Bun.env.SPECTRE_RIPWIRE = bin;
    await fn();
  } finally {
    if (prev === undefined) delete Bun.env.SPECTRE_RIPWIRE;
    else Bun.env.SPECTRE_RIPWIRE = prev;
  }
};

describe("scope keeps a path inside the root", () => {
  test("a relative src stays", () => {
    const dir = tempDir();
    expect(scope(dir, "src")).toBe(`${dir}/src`);
  });

  test("../outside escapes", () => {
    const dir = tempDir();
    expect(scope(dir, "../outside")).toBeUndefined();
  });

  test("an absolute path outside the root escapes", () => {
    const dir = tempDir();
    expect(scope(dir, "/etc/passwd")).toBeUndefined();
  });

  test("no path needs no scope", () => {
    const dir = tempDir();
    expect(scope(dir)).toBeUndefined();
  });
});

describe("a success script answers with its XML", () => {
  test("answered carries the output and the command names the binary", async () => {
    const { dir, bin } = await makeBin(`#!/bin/sh
printf '%s' '<grep pattern="hello" hits="1"><f p="a.ts"><hit l="1" in="hello"><![CDATA[function hello() { return 1; }]]></hit></f></grep>'
exit 0
`);
    await withBinary(bin, async () => {
      const result = await ask(dir, [dir, "--grep=hello"]);
      expect(result.status).toBe("answered");
      expect(result.answer).toContain('<hit l="1"');
      expect(result.command).toContain(bin);
      expect(result.command).toContain("--grep=hello");
      expect(result.note).toBeUndefined();
    });
  });
});

describe("an empty script is an empty answer, not a proof of absence", () => {
  test("empty carries the re-issue note", async () => {
    const { dir, bin } = await makeBin(`#!/bin/sh
exit 0
`);
    await withBinary(bin, async () => {
      const result = await ask(dir, [dir, "--grep=nothing"]);
      expect(result.status).toBe("empty");
      expect(result.note).toBe(
        "No hits in the indexed tree. That is not proof of absence. Re-issue the text search with a path or include for raw text.",
      );
    });
  });
});

describe("a failing script is refused with its stderr", () => {
  test("exit 2 carries the stderr in the note", async () => {
    const { dir, bin } = await makeBin(`#!/bin/sh
echo "ripwire: invalid regex: unclosed group" >&2
exit 2
`);
    await withBinary(bin, async () => {
      const result = await ask(dir, [dir, "--regex=("]);
      expect(result.status).toBe("refused");
      expect(result.note).toContain("invalid regex");
    });
  });
});

describe("a missing binary is absent, never a spawn crash", () => {
  test("probe and run agree when SPECTRE_RIPWIRE names nothing", async () => {
    const dir = tempDir();
    await withBinary(`${dir}/missing`, async () => {
      const health = await Effect.runPromise(probeWith(ctx).pipe(Effect.provide(Process.layer)));
      expect(health.kind).toBe("absent");
      const result = await ask(dir, [dir, "--grep=hello"]);
      expect(result.status).toBe("absent");
    });
  });
});

describe("probe reads the version the binary prints", () => {
  test("0.7.1 is ready with its version", async () => {
    const { bin } = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.1 (Release, AppleClang 21.0.0.21000101, emit=std::print, built_from=ac869640e)"
  exit 0
fi
echo "unexpected: $@" >&2
exit 1
`);
    await withBinary(bin, async () => {
      const health = await Effect.runPromise(probeWith(ctx).pipe(Effect.provide(Process.layer)));
      expect(health).toEqual({ kind: "ready", binary: bin, version: "0.7.1" });
    });
  });

  test("0.7.0 is stale with its version and re-probes after an in-place upgrade, while ready stays cached", async () => {
    const { bin } = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.0 (Release, AppleClang 21.0.0.21000101, emit=std::print, built_from=stale)"
  exit 0
fi
echo "unexpected: $@" >&2
exit 1
`);
    await withBinary(bin, async () => {
      expect(await Effect.runPromise(probeWith(ctx).pipe(Effect.provide(Process.layer)))).toEqual({
        kind: "stale",
        binary: bin,
        version: "0.7.0",
      });

      await Bun.write(
        bin,
        `#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.1 (Release, built_from=upgraded)"
  exit 0
fi
exit 1
`,
      );
      expect(await Effect.runPromise(probeWith(ctx).pipe(Effect.provide(Process.layer)))).toEqual({
        kind: "ready",
        binary: bin,
        version: "0.7.1",
      });

      await Bun.write(
        bin,
        `#!/bin/sh
exit 1
`,
      );
      expect(await Effect.runPromise(probeWith(ctx).pipe(Effect.provide(Process.layer)))).toEqual({
        kind: "ready",
        binary: bin,
        version: "0.7.1",
      });
    });
  });

  test("an absent binary is not cached and re-probes once installed in place", async () => {
    const dir = tempDir();
    const bin = `${dir}/ripwire`;
    await withBinary(bin, async () => {
      expect(
        (await Effect.runPromise(probeWith(ctx).pipe(Effect.provide(Process.layer)))).kind,
      ).toBe("absent");

      await Bun.write(
        bin,
        `#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "ripwire 0.7.1 (Release, built_from=installed)"
  exit 0
fi
exit 1
`,
      );
      await Bun.spawn(["chmod", "+x", bin]).exited;

      expect(await Effect.runPromise(probeWith(ctx).pipe(Effect.provide(Process.layer)))).toEqual({
        kind: "ready",
        binary: bin,
        version: "0.7.1",
      });
    });
  });
});

describe("a binary that hangs on --version is absent, never a frozen host", () => {
  const HANG = `#!/bin/sh
exec sleep 30
`;

  test("probe gives up inside the bound", async () => {
    const { bin } = await makeBin(HANG);
    await withBinary(bin, async () => {
      const started = Bun.nanoseconds();
      const health = await Effect.runPromise(probeWith(ctx).pipe(Effect.provide(Process.layer)));
      expect(health.kind).toBe("absent");
      expect((Bun.nanoseconds() - started) / 1_000_000).toBeLessThan(4_000);
    });
  }, 8_000);

  test("the before hook returns on the same binary", async () => {
    const { bin } = await makeBin(HANG);
    await withBinary(bin, async () => {
      const { callback } = await captureGuard(undefined, undefined, hostContext());
      const started = Bun.nanoseconds();
      await Effect.runPromise(
        callback(toolEvent("shell", { command: "ls" }, "ses_probe_hang", "call_probe_hang")),
      );
      expect((Bun.nanoseconds() - started) / 1_000_000).toBeLessThan(4_000);
    });
  }, 8_000);
});

describe("a binary that floods stderr still answers", () => {
  test("1 MiB of stderr does not fill the pipe", async () => {
    const { bin } = await makeBin(`#!/bin/sh
if [ "$1" = "--version" ]; then
  head -c 1048576 /dev/zero | tr '\\0' 'x' >&2
  echo "ripwire 0.7.1 (Release, built_from=noisy)"
  exit 0
fi
exit 1
`);
    await withBinary(bin, async () => {
      expect(await Effect.runPromise(probeWith(ctx).pipe(Effect.provide(Process.layer)))).toEqual({
        kind: "ready",
        binary: bin,
        version: "0.7.1",
      });
    });
  }, 8_000);
});

describe("output past the budget is truncated, not dropped", () => {
  test("33,001 characters come back as 32,000 with a note", async () => {
    const { dir, bin } = await makeBin(`#!/bin/sh
head -c 33001 < /dev/zero | tr '\\0' 'a'
exit 0
`);
    await withBinary(bin, async () => {
      const result = await ask(dir, [dir, "--grep=a"]);
      expect(result.status).toBe("answered");
      expect(result.answer.length).toBe(32_000);
      expect(result.note).toContain("truncated");
    });
  });
});

describe("truncation counts bytes, not characters", () => {
  test("20,000 two-byte chars exceed 32,000 bytes and truncate to 16,000 chars", async () => {
    const { dir, bin } = await makeBin(`#!/bin/sh
awk 'BEGIN { for (i = 0; i < 20000; i++) printf "é" }'
exit 0
`);
    await withBinary(bin, async () => {
      const result = await ask(dir, [dir, "--grep=e"]);
      expect(result.status).toBe("answered");
      // 20,000 UTF-16 units would pass a character count; 40,000 bytes do not.
      expect(new TextEncoder().encode(result.answer).length).toBeLessThanOrEqual(32_000);
      expect(result.answer.length).toBe(16_000);
      expect(result.answer).not.toContain("�");
      expect(result.note).toContain("truncated");
    });
  });

  test("a cut three-byte char backs off instead of splitting", async () => {
    const { dir, bin } = await makeBin(`#!/bin/sh
awk 'BEGIN { for (i = 0; i < 10667; i++) printf "€" }'
exit 0
`);
    await withBinary(bin, async () => {
      const result = await ask(dir, [dir, "--grep=e"]);
      expect(result.status).toBe("answered");
      // 32,001 bytes cut mid-character; the slice keeps 10,666 whole chars.
      expect(new TextEncoder().encode(result.answer).length).toBe(31_998);
      expect(result.answer.length).toBe(10_666);
      expect(result.answer).not.toContain("�");
      expect(result.note).toContain("truncated");
    });
  });
});

describe("an unresolved header is partial, not answered", () => {
  test('unresolved="2" in the header is partial', async () => {
    const { dir, bin } = await makeBin(`#!/bin/sh
printf '%s' '<for task="where" unresolved="2" graph_partial="1"><d n="x" p="a.ts">fn x()</d></for>'
exit 0
`);
    await withBinary(bin, async () => {
      const result = await ask(dir, [dir, "--for=where"]);
      expect(result.status).toBe("partial");
      expect(result.answer).toContain('unresolved="2"');
    });
  });
});

describe("a timeout is refused with its own note", () => {
  test("a sleeping script is killed and named", async () => {
    const { dir, bin } = await makeBin(`#!/bin/sh
exec sleep 5
`);
    await withBinary(bin, async () => {
      const result = await ask(dir, [dir, "--grep=slow"], { timeoutMs: 50 });
      expect(result.status).toBe("refused");
      expect(result.note).toContain("did not answer within 50ms");
    });
  });

  test("a script that prints then sleeps answers refused with empty answer", async () => {
    const { dir, bin } = await makeBin(`#!/bin/sh
echo partial-output
exec sleep 5
`);
    await withBinary(bin, async () => {
      const result = await ask(dir, [dir, "--grep=slow"], { timeoutMs: 50 });
      expect(result.status).toBe("refused");
      expect(result.answer).toBe("");
    });
  });
});
