import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { Process } from "#tools/process";
import { load } from "../../tools/definitions/routing/load";
import { DEFAULT_PROFILES } from "../../tools/definitions/routing/types";

const PROJECT = new URL("../../", import.meta.url).pathname;

describe("the routing surface keeps refactors off worker", () => {
  test("the repository config and shipped defaults separate worker from refactor", async () => {
    const found = await Effect.runPromise(load(PROJECT).pipe(Effect.provide(Process.layer)));
    const sets: ReadonlyArray<
      readonly [string, Readonly<Record<string, { readonly match?: string }>>]
    > = [
      ["spectre.json", found.tables.profiles],
      ["DEFAULT_PROFILES", DEFAULT_PROFILES],
    ];

    for (const [name, profiles] of sets) {
      const worker = profiles.worker?.match ?? "";
      const refactor = profiles.refactor?.match ?? "";
      expect(worker, `${name}: worker must exclude refactors`).toMatch(/not a refactor/i);
      expect(worker, `${name}: worker must exclude restructuring`).toMatch(
        /not for restructuring existing code/i,
      );
      expect(refactor, `${name}: refactor must own existing-code restructures`).toMatch(
        /refactor code that already exists/i,
      );
      expect(refactor, `${name}: refactor must accept an already-decided plan`).toMatch(
        /even when the edit plan is already decided/i,
      );
      expect(refactor, `${name}: refactor must not exclude changed behaviour`).not.toMatch(
        /not for a new behaviour/i,
      );
    }
  });
});
