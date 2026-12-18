import { describe, expect, test } from "bun:test";
import { decode } from "../../tools/definitions/routing/load";
import { DEFAULT_PROFILES } from "../../tools/definitions/routing/types";

const PROJECT = new URL("../../", import.meta.url).pathname;

type Surface = Readonly<Record<string, { readonly match?: string } | null>>;

const loadProfiles = async (name: string): Promise<Surface> => {
  const path = `${PROJECT}${name}`;
  const decoded = decode(path, await Bun.file(path).text());
  expect(decoded.problem).toBeUndefined();
  return decoded.file?.profiles ?? {};
};

const checkSurface = (name: string, profiles: Surface): void => {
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
};

describe("the routing surface keeps refactors off worker", () => {
  test("the repository config, starter config, and shipped defaults separate worker from refactor", async () => {
    checkSurface("spectre.json", await loadProfiles("spectre.json"));
    checkSurface("spectre.default.json", await loadProfiles("spectre.default.json"));
    checkSurface("DEFAULT_PROFILES", DEFAULT_PROFILES);
  });
});
