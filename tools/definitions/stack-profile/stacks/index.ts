import type { Effect } from "effect";
import type { Row, StackContext } from "../detect";
import { bloodStack } from "./blood";
import { effectStack } from "./effect";
import { elysiaStack } from "./elysia";
import { opencodeStack } from "./opencode";
import { solidjsStack } from "./solidjs";
import { typescriptStack } from "./typescript";

export const DETECTORS: ReadonlyArray<(context: StackContext) => Effect.Effect<Row | undefined>> = [
  typescriptStack,
  effectStack,
  solidjsStack,
  elysiaStack,
  opencodeStack,
  bloodStack,
];
