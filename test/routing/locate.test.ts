import { describe, expect, test } from "bun:test";
import { globalConfigDirFrom } from "../../tools/definitions/routing/locate";

/**
 * The host's precedence at `v2.5.1`, repeated here so a change is a change in
 * one place:
 *   - `packages/util/src/global.ts:79` — `OPENCODE_CONFIG_DIR ?? Path.config`
 *   - `packages/util/src/global-roots.ts:7` — `XDG_CONFIG_HOME || home/.config`,
 *     joined with `"opencode"` at line 15
 */
describe("the global config directory", () => {
  test("OPENCODE_CONFIG_DIR wins over both fallbacks", () => {
    expect(
      globalConfigDirFrom({
        OPENCODE_CONFIG_DIR: "/explicit",
        XDG_CONFIG_HOME: "/xdg",
        HOME: "/home",
      }),
    ).toBe("/explicit");
  });

  test("XDG_CONFIG_HOME/opencode is next", () => {
    expect(globalConfigDirFrom({ XDG_CONFIG_HOME: "/xdg", HOME: "/home" })).toBe("/xdg/opencode");
  });

  test("HOME/.config/opencode is last", () => {
    expect(globalConfigDirFrom({ HOME: "/home" })).toBe("/home/.config/opencode");
  });

  test("an empty variable is absent, not an empty path", () => {
    const env = { OPENCODE_CONFIG_DIR: "", XDG_CONFIG_HOME: "", HOME: "/home" };
    expect(globalConfigDirFrom(env)).toBe("/home/.config/opencode");
  });

  test("no environment variable names no directory", () => {
    expect(globalConfigDirFrom({})).toBeUndefined();
  });
});
