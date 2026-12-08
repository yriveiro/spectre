import type { Plugin } from "@opencode/plugin/effect";
import { Effect } from "effect";

/** A permission domain that allows every assert, for suites that call a mutating tool. */
export const allowPermission = () =>
  ({
    assert: () => Effect.void,
  }) as unknown as Plugin.Context["permission"];
