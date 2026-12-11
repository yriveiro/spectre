/**
 * The crosscheck controls: the crosscheck effort choices, the model and
 * effort pickers, and the text the modal names the pin with. One cluster, so
 * the pickers and their options cannot drift apart.
 */
import { usePlugin } from "@opencode/plugin/tui";
import type { Dialog, DialogSelectOption } from "@opencode/plugin/tui/context";
import type { JSX } from "@opentui/solid";
import {
  candidates,
  type Candidate,
  DEFAULT_AGENT,
  KNOWN_ORDER,
  resolveProfile,
} from "../../tools/definitions/routing/index.ts";
import {
  findCatalogModel,
  formatCost,
  isModelUsable,
  spendRef,
  usableDraft,
  type Draft,
  type Model,
  type Profile,
} from "./data.ts";
import type { Edit } from "./controls.tsx";
import {
  crosscheckSelectedText,
  effortModal,
  type EffortOptionRow,
} from "./controls-effort.tsx";
import { refOf, rungsOf } from "./controls-models.tsx";

type CrosscheckTrial = {
  readonly available: boolean;
  readonly ref: string | undefined;
  readonly cost: string | undefined;
  readonly reason: string | undefined;
};

const trialCrosscheck = (
  profile: Profile,
  kept: ReadonlyArray<Candidate>,
  crosscheckList: ReadonlyArray<string>,
  effort: string | undefined,
): CrosscheckTrial => {
  if (effort === undefined && profile.effort === undefined)
    return {
      available: false,
      ref: undefined,
      cost: undefined,
      reason: "The profile states no effort, so the crosscheck has no requirement to read.",
    };

  const found = resolveProfile(
    profile.name,
    {
      effort: profile.effort,
      model: profile.pinned === undefined ? undefined : [profile.pinned],
      crosscheck: { effort },
      match: profile.match,
      why: profile.why,
      agent: profile.agent,
    },
    kept,
    DEFAULT_AGENT,
    crosscheckList,
  );

  if (found.resolution === undefined)
    return {
      available: false,
      ref: undefined,
      cost: undefined,
      reason: found.problem ?? "The resolver returned no row.",
    };
  const crosscheck = found.resolution.crosscheck;
  if (crosscheck === undefined)
    return {
      available: false,
      ref: undefined,
      cost: undefined,
      reason: found.resolution.crosscheckProblem ?? "The resolver returned no second opinion.",
    };
  return {
    available: true,
    ref: spendRef(crosscheck),
    cost: formatCost(crosscheck.costInput, crosscheck.costOutput),
    reason: undefined,
  };
};

const pinnedCrosscheckRow = (
  pin: { readonly ref: string } | undefined,
  pinModel: Model | undefined,
  declared: ReadonlyArray<string>,
  profileEffort: string | undefined,
  effort: string | undefined,
): { readonly ref: string; readonly cost: string | undefined } => {
  if (pin === undefined || pinModel === undefined)
    return { ref: pin?.ref ?? "No model selected", cost: undefined };
  const effective = effort ?? profileEffort;
  const rung = effective !== undefined && declared.includes(effective) ? effective : undefined;
  return {
    ref: rung === undefined || pin.ref.includes("#") ? pin.ref : `${pin.ref}#${rung}`,
    cost: formatCost(pinModel.costInput, pinModel.costOutput),
  };
};

const crosscheckNames = (
  declared: ReadonlyArray<string>,
  pinned: boolean,
  kept: ReadonlyArray<Candidate>,
  profileEffort: string | undefined,
  configured: string | undefined,
): Array<string> => {
  const names: Array<string> = [...KNOWN_ORDER];
  for (const rung of declared) if (!names.includes(rung)) names.push(rung);
  if (!pinned)
    for (const candidate of kept)
      for (const rung of candidate.model.rungs) if (!names.includes(rung)) names.push(rung);
  if (profileEffort !== undefined && !names.includes(profileEffort)) names.push(profileEffort);
  if (configured !== undefined && !names.includes(configured)) names.push(configured);
  return names;
};

/**
 * The crosscheck effort choices for one profile. A pin reads the pin's own
 * rungs; without one each effort is tried against the crosscheck list, by the
 * same rule the router runs.
 */
export const crosscheckEffortOptionsFor = (
  draft: Draft,
  models: ReadonlyArray<Model>,
  profile: Profile,
): ReadonlyArray<EffortOptionRow> => {
  const clean = usableDraft(draft, models);
  const pinnedAlias = profile.crosscheck?.pinned;
  const pin =
    pinnedAlias === undefined ? undefined : clean.models.find((one) => one.alias === pinnedAlias);
  const pinModel = pin === undefined ? undefined : findCatalogModel(models, pin.ref);
  const declared = pinModel === undefined ? [] : rungsOf(pinModel);
  const kept = candidates(
    clean.models.map((one) => ({ alias: one.alias, ref: one.ref, pinned: undefined })),
    models,
  ).kept;

  const names = crosscheckNames(declared, pin !== undefined, kept, profile.effort, profile.crosscheck?.effort);

  const rowFor = (name: string, value: string | undefined): EffortOptionRow => {
    const current = profile.crosscheck !== undefined && profile.crosscheck.effort === value;
    if (pin !== undefined) {
      const shown = pinnedCrosscheckRow(pin, pinModel, declared, profile.effort, value);
      const effective = value === undefined ? profile.effort : value;
      const available =
        effective === undefined
          ? true
          : declared.length === 0
            ? effective === "none"
            : declared.includes(effective);
      return {
        name,
        value,
        current,
        available,
        targetRef: shown.ref,
        cost: shown.cost,
        reason: available ? undefined : `not supported by ${pin.ref}`,
      };
    }
    const shown = trialCrosscheck(profile, kept, clean.crosscheck, value);
    return {
      name,
      value,
      current,
      available: shown.available,
      targetRef: shown.ref ?? "No model selected",
      cost: shown.cost,
      reason: shown.reason,
    };
  };

  return [rowFor("Profile effort", undefined), ...names.map((name) => rowFor(name, name))];
};

/**
 * The crosscheck model control. It works like the primary's model select: the
 * standard picker, the allowlist as options, and an absent pin shown as Auto.
 * Off turns the second opinion off and keeps the effort for when it returns.
 */
export const crosscheckModelPicker = async (input: {
  readonly dialog: Dialog;
  readonly draft: Draft;
  readonly models: ReadonlyArray<Model>;
  readonly profile: Profile;
}): Promise<Edit | undefined> => {
  const cleanDraft = usableDraft(input.draft, input.models);
  const held = input.profile.crosscheck;
  const listed = new Set(cleanDraft.crosscheck);
  const options: Array<DialogSelectOption<string>> = [
    {
      title: "Off",
      value: "off",
      description: `profiles.${input.profile.name}.crosscheck`,
      footer: "No second opinion",
    },
    {
      title: "Auto (crosscheck list)",
      value: "",
      description: `profiles.${input.profile.name}.crosscheck.model`,
      footer: "By fallback order",
    },
    ...cleanDraft.models.map((one) => ({
      title: one.alias,
      value: one.alias,
      description: one.ref,
      footer: listed.has(one.alias) ? "In crosscheck list" : "Not in crosscheck list",
    })),
  ];

  const current = held === undefined ? "off" : (held.pinned ?? "");
  const pending = input.dialog.select({
    title: `The crosscheck model "${input.profile.name}" spends`,
    placeholder: "Search the allowlist",
    options,
    current,
  });
  input.dialog.set({ size: "xlarge", centered: true });
  const chosen = await pending;

  if (chosen === undefined) return undefined;
  if (chosen === "off") {
    if (held === undefined) return undefined;
    return { kind: "crosscheck", profile: input.profile.name, crosscheck: undefined };
  }
  const pinned = chosen === "" ? undefined : chosen;
  if (held !== undefined && held.pinned === pinned) return undefined;
  return {
    kind: "crosscheck",
    profile: input.profile.name,
    crosscheck: { effort: held?.effort, pinned },
  };
};

export const crosscheckEffortPicker = async (input: {
  readonly dialog: Dialog;
  readonly draft: Draft;
  readonly models: ReadonlyArray<Model>;
  readonly profile: Profile;
}): Promise<Edit | undefined> =>
  new Promise<Edit | undefined>((resolve) => {
    let settled = false;
    const finish = (value: Edit | undefined): void => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    const rows = crosscheckEffortOptionsFor(input.draft, input.models, input.profile);
    const pinnedAlias = input.profile.crosscheck?.pinned;
    const pinEntry =
      pinnedAlias === undefined
        ? undefined
        : usableDraft(input.draft, input.models).models.find((one) => one.alias === pinnedAlias);
    const pinModel =
      pinEntry === undefined ? undefined : findCatalogModel(input.models, pinEntry.ref);
    const availableText =
      pinModel === undefined
        ? "Any the crosscheck list can serve"
        : rungsOf(pinModel).join(", ") || "None";

    input.dialog.show(
      () =>
        effortModal({
          profile: input.profile,
          draft: input.draft,
          models: input.models,
          title: `The crosscheck effort for "${input.profile.name}"`,
          rows,
          selectedText: crosscheckSelectedText(input.draft, input.models, input.profile),
          availableText,
          onSelect: (chosen) => {
            const held = input.profile.crosscheck;
            if (held !== undefined && held.effort === chosen) {
              finish(undefined);
              return;
            }
            finish({
              kind: "crosscheck",
              profile: input.profile.name,
              crosscheck: { effort: chosen, pinned: held?.pinned },
            });
          },
          onCancel: () => finish(undefined),
        }),
      () => finish(undefined),
    );
    input.dialog.set({ size: "large", centered: true });
  });
