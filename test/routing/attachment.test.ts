import { beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { Effect } from "effect";
import {
  claimChoice,
  type Page,
  PROFILE_ATTACHMENT_KEY,
  profileAttachmentsOf,
  rememberChoice,
  routing,
} from "../../tools/definitions/routing";
import { context, useScratch } from "./fixture";

const scratch = useScratch();

const UNIT_SESSIONS = [
  "ses_attach_unit_claim",
  "ses_attach_unit_shape",
  "ses_attach_unit_resolved",
  "ses_attach_unit_judge",
  "ses_attach_unit_problems",
  "ses_attach_unit_declined",
  "ses_attach_unit_setup",
  "ses_attach_unit_setup_accepted",
  "ses_attach_unit_failure",
];

beforeEach(() => {
  for (const sessionID of UNIT_SESSIONS) rememberChoice(sessionID, undefined);
});

const CONFIG = JSON.stringify({
  models: { light: "acme/falcon-mini" },
  priority: ["light"],
  profiles: { explorer: { effort: "high", match: "one named file" } },
});

const invoke = async (
  directory: string,
  input: { profile?: string; task?: string; setup?: "accepted" | "declined" },
  sessionID: string,
  decide?: () => Effect.Effect<unknown, unknown>,
  list?: () => Effect.Effect<unknown, unknown>,
): Promise<{ readonly output: Page }> => {
  const ctx = context(directory, list, { [sessionID]: directory }, decide);
  const run = routing(ctx).execute as unknown as (
    given: typeof input,
    call: { readonly sessionID: string; readonly agent: string },
  ) => Effect.Effect<{ readonly output: Page }>;
  return Effect.runPromise(run(input, { sessionID, agent: "build" }));
};

const attachment = (profile: string, ref: string, crosscheck = false) => ({
  profile,
  agent: "spectre",
  ref,
  crosscheck,
});

describe("profile attachment contract", () => {
  test("profileAttachmentsOf returns current then history only for a valid shape", () => {
    const current = attachment("worker", "acme/a#high");
    const older = attachment("reviewer", "acme/b#low", true);
    expect(profileAttachmentsOf(undefined)).toEqual([]);
    expect(profileAttachmentsOf({})).toEqual([]);
    expect(
      profileAttachmentsOf({ [PROFILE_ATTACHMENT_KEY]: { current, history: [older] } }),
    ).toEqual([current, older]);
    expect(profileAttachmentsOf({ [PROFILE_ATTACHMENT_KEY]: { current, history: "bad" } })).toEqual(
      [],
    );
    expect(
      profileAttachmentsOf({
        [PROFILE_ATTACHMENT_KEY]: {
          current: { ...current, crosscheck: "no" },
          history: [],
        },
      }),
    ).toEqual([]);
    expect(
      profileAttachmentsOf({
        [PROFILE_ATTACHMENT_KEY]: {
          current,
          history: [{ ...older, ref: "" }],
        },
      }),
    ).toEqual([]);
  });

  test("rememberChoice replaces and clears a pending choice, and claimChoice consumes each side once", () => {
    const sessionID = "ses_attach_unit_claim";
    expect(claimChoice(sessionID, "spectre", "acme/a#high")).toEqual({ status: "missing" });
    rememberChoice(sessionID, {
      profile: "worker",
      agent: "spectre",
      ref: "acme/a#high",
      crosscheck: "acme/b#low",
    });
    expect(claimChoice(sessionID, "operator", "acme/a#high")).toMatchObject({
      status: "forbidden",
      reason: "agent",
    });
    expect(claimChoice(sessionID, "spectre", "acme/other#high")).toMatchObject({
      status: "forbidden",
      reason: "model",
    });
    expect(claimChoice(sessionID, "spectre", "acme/a#high")).toEqual({
      status: "claimed",
      attachment: attachment("worker", "acme/a#high"),
    });
    expect(claimChoice(sessionID, "spectre", "acme/a#high")).toMatchObject({
      status: "forbidden",
      reason: "consumed",
    });
    expect(claimChoice(sessionID, "spectre", "acme/b#low")).toEqual({
      status: "claimed",
      attachment: attachment("worker", "acme/b#low", true),
    });
    expect(claimChoice(sessionID, "spectre", "acme/b#low")).toMatchObject({
      status: "forbidden",
      reason: "consumed",
    });
    rememberChoice(sessionID, { profile: "worker", agent: "spectre", ref: "acme/a#high" });
    expect(claimChoice(sessionID, "spectre", "acme/a#high").status).toBe("claimed");
    rememberChoice(sessionID, undefined);
    expect(claimChoice(sessionID, "spectre", "acme/a#high")).toEqual({ status: "missing" });
  });

  test("a named profile answer records its selected row as the pending choice", async () => {
    const sessionID = "ses_attach_unit_resolved";
    await Bun.write(`${scratch.projectDir()}/spectre.json`, CONFIG);
    await Bun.write(`${scratch.projectDir()}/.keep`, "");
    const out = await invoke(scratch.projectDir(), { profile: "explorer" }, sessionID);
    expect(out.output.status).toBe("resolved");
    expect(claimChoice(sessionID, "spectre", "acme/falcon-mini#high")).toEqual({
      status: "claimed",
      attachment: {
        profile: "explorer",
        agent: "spectre",
        ref: "acme/falcon-mini#high",
        crosscheck: false,
      },
    });
  });

  test("a judge-used answer records the profile the judge chose", async () => {
    const sessionID = "ses_attach_unit_judge";
    const project = scratch.projectDir();
    await Bun.write(
      `${project}/spectre.json`,
      JSON.stringify({
        models: { light: "acme/falcon-mini" },
        priority: ["light"],
        profiles: {
          explorer: { effort: "high", match: "one named file" },
          designer: { effort: "high", match: "several files" },
        },
        judge: { kind: "jev", model: "acme/jev-1" },
      }),
    );
    await Bun.write(`${project}/.keep`, "");
    const out = await invoke(project, { task: "read one named file" }, sessionID, () =>
      Effect.succeed({
        answers: [
          {
            name: "profile",
            type: "choice",
            choice: "explorer",
            probabilities: [{ value: "explorer", probability: 0.9 }],
          },
        ],
      }),
    );
    expect(out.output.status).toBe("resolved");
    if (out.output.status !== "resolved") throw new Error("expected resolved");
    expect(out.output.judge.status).toBe("used");
    expect(claimChoice(sessionID, "spectre", "acme/falcon-mini#high")).toEqual({
      status: "claimed",
      attachment: {
        profile: "explorer",
        agent: "spectre",
        ref: "acme/falcon-mini#high",
        crosscheck: false,
      },
    });
  });

  test("routing calls clear a pending choice on problems, declined, setup, skipped without named profile, and failure", async () => {
    const pending = {
      profile: "previous",
      agent: "spectre",
      ref: "acme/falcon-mini#high",
    };
    const cleared = async (sessionID: string) => {
      expect(claimChoice(sessionID, "spectre", "acme/falcon-mini#high")).toEqual({
        status: "missing",
      });
    };
    const project = scratch.projectDir();
    await Bun.write(
      `${project}/spectre.json`,
      JSON.stringify({ models: { light: "acme/falcon-mini" }, priority: ["light"], bogus: true }),
    );
    await Bun.write(`${project}/.keep`, "");
    rememberChoice("ses_attach_unit_problems", pending);
    const problems = await invoke(project, { profile: "explorer" }, "ses_attach_unit_problems");
    expect(problems.output.status).toBe("problems");
    await cleared("ses_attach_unit_problems");

    await Bun.write(`${project}/spectre.json`, JSON.stringify({ setup: "declined" }));
    rememberChoice("ses_attach_unit_declined", pending);
    const declined = await invoke(project, { task: "route this" }, "ses_attach_unit_declined");
    expect(declined.output.status).toBe("declined");
    await cleared("ses_attach_unit_declined");

    const fresh = `${project}-empty`;
    await Bun.write(`${fresh}/.keep`, "");
    rememberChoice("ses_attach_unit_setup", pending);
    const setup = await invoke(fresh, { task: "route this" }, "ses_attach_unit_setup");
    expect(setup.output.status).toBe("setup");
    await cleared("ses_attach_unit_setup");

    const starter = (await Bun.file(
      join(import.meta.dir, "../../spectre.default.json"),
    ).json()) as { models: Record<string, string> };
    const starterCatalogue = Object.values(starter.models).map((ref) => {
      const cut = ref.indexOf("/");
      return {
        providerID: ref.slice(0, cut),
        id: ref.slice(cut + 1),
        family: ref.slice(cut + 1),
        variants: ["low", "medium", "high", "xhigh", "max"].map((id) => ({ id })),
      };
    });
    rememberChoice("ses_attach_unit_setup_accepted", pending);
    const accepted = await invoke(
      fresh,
      { setup: "accepted" },
      "ses_attach_unit_setup_accepted",
      undefined,
      () => Effect.succeed({ location: {}, data: starterCatalogue }),
    );
    expect(accepted.output.status).toBe("resolved");
    if (accepted.output.status !== "resolved") throw new Error("expected resolved");
    expect(accepted.output.judge.status).toBe("skipped");
    await cleared("ses_attach_unit_setup_accepted");

    rememberChoice("ses_attach_unit_failure", pending);
    await expect(invoke(`${project}-empty`, {}, "ses_attach_unit_failure")).rejects.toThrow();
    await cleared("ses_attach_unit_failure");
  });
});
