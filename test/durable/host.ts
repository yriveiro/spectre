import type { Plugin } from "@opencode/plugin/effect";
import { allowPermission } from "../permission";

/** The minimum host a bare `Plugin.Context` needs to invoke a durable tool. */
export const prContext = (): Plugin.Context =>
  ({
    permission: allowPermission(),
    location: {
      directory: "/tmp",
      project: { id: "project", directory: "/tmp", canonical: "/tmp" },
    },
  }) as unknown as Plugin.Context;
