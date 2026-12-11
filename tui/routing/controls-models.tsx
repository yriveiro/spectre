/**
 * The model controls: the shared catalogue helpers, the compatible-model
 * filter, the selected-model reader, and the pickers that pin, alias, and
 * add allowlist entries. One cluster, so the pickers and the helpers they
 * read cannot drift apart.
 */
import type { Dialog, DialogSelectOption } from "@opencode/plugin/tui/context";
import {
  effortOf,
  fit,
  ladderOf,
  proposeAlias,
  rungs,
} from "../../tools/definitions/routing/index.ts";
import {
  findCatalogModel,
  formatCost,
  isModelUsable,
  usableDraft,
  type Draft,
  type Model,
  type Profile,
  resolve as resolveDraft,
} from "./data.ts";
import type { Edit } from "./controls.tsx";

export const DEFAULT_PROVIDER = "opencode-go";

export const availableProviders = (models: ReadonlyArray<Model>): ReadonlyArray<string> => {
  const spendable = new Set<string>();
  const anyEnabled = new Set<string>();
  for (const one of models) {
    if (!one.enabled || one.status === "deprecated") continue;
    anyEnabled.add(one.providerID);
    if (one.tools) spendable.add(one.providerID);
  }
  return spendable.size > 0 ? [...spendable] : [...anyEnabled];
};

export const isProviderAvailable = (
  provider: string | undefined,
  models: ReadonlyArray<Model>,
): boolean => {
  const providers = availableProviders(models);
  if (providers.length === 0) return true;
  if (provider === undefined) return false;
  return providers.includes(provider);
};



export const matches = (
  query: string,
  options: readonly DialogSelectOption<string>[],
): readonly DialogSelectOption<string>[] => {
  const needle = query.trim().toLowerCase();
  if (needle === "") return options;
  return options.filter((one) =>
    `${one.title} ${one.description ?? ""} ${one.category ?? ""}`.toLowerCase().includes(needle),
  );
};


export const refOf = (one: Model): string => `${one.providerID}/${one.id}`;

export const rungsOf = (one: Model): ReadonlyArray<string> =>
  rungs(ladderOf(one.rungs.map((id) => ({ id }))));

export const costLabelOf = (one: Model): string => formatCost(one.costInput, one.costOutput);

const describeModel = (one: Model): string => {
  const ladder = rungsOf(one);
  const effort = ladder.length === 0 ? "No effort rungs" : `Rungs: ${ladder.join(", ")}`;
  const tools = one.tools ? "" : " · No tools";
  return `${effort}${tools}`;
};

export const compatibleModelsFor = (
  models: ReadonlyArray<Model>,
  provider: string | undefined,
): ReadonlyArray<Model> => {
  const targetProvider = provider ?? DEFAULT_PROVIDER;
  const available = availableProviders(models);
  const filterByProvider = provider !== undefined || available.includes(targetProvider);
  return models.filter((one) => isModelUsable(one, filterByProvider ? targetProvider : undefined));
};

export type SelectedModel = {
  readonly alias: string;
  readonly ref: string;
  readonly model: Model | undefined;
};

const stripVariant = (ref: string): string => {
  const hash = ref.indexOf("#");
  return hash === -1 ? ref : ref.slice(0, hash);
};

export const selectedModelFor = (
  draft: Draft,
  models: ReadonlyArray<Model>,
  profile: Profile,
): SelectedModel | undefined => {
  const cleanDraft = usableDraft(draft, models);
  if (profile.pinned !== undefined) {
    const pinnedEntry = cleanDraft.models.find((one) => one.alias === profile.pinned);
    if (pinnedEntry !== undefined) {
      return {
        alias: pinnedEntry.alias,
        ref: stripVariant(pinnedEntry.ref),
        model: findCatalogModel(models, pinnedEntry.ref),
      };
    }
  }

  const [resolved] = resolveDraft(
    { ...cleanDraft, profiles: [{ ...profile, pinned: undefined }] },
    models,
  );

  if (resolved?.ref !== undefined) {
    const baseRef = stripVariant(resolved.ref);
    const catalogModel = findCatalogModel(models, resolved.ref);
    const entry = cleanDraft.models.find(
      (one) => stripVariant(one.ref) === baseRef || one.ref === resolved.ref,
    );
    return {
      alias: entry?.alias ?? baseRef,
      ref: baseRef,
      model: catalogModel,
    };
  }

  for (const entry of cleanDraft.models) {
    const catalogModel = findCatalogModel(models, entry.ref);
    if (isModelUsable(catalogModel, cleanDraft.provider)) {
      return {
        alias: entry.alias,
        ref: stripVariant(entry.ref),
        model: catalogModel,
      };
    }
  }

  const firstEntry = cleanDraft.models[0];
  if (firstEntry !== undefined) {
    return {
      alias: firstEntry.alias,
      ref: stripVariant(firstEntry.ref),
      model: findCatalogModel(models, firstEntry.ref),
    };
  }

  return undefined;
};

const supportedEffortFor = (
  model: Model | undefined,
  effort: string | undefined,
): string | undefined => {
  if (model === undefined) return effort;
  const declared = rungsOf(model);
  if (declared.length === 0) return "none";
  if (effort !== undefined && declared.includes(effort)) return effort;
  if (effort !== undefined) {
    const got = fit(ladderOf(model.rungs.map((id) => ({ id }))), effortOf(effort));
    if (got.kind === "rung") return got.at.name;
    if (got.kind === "short" && got.best !== undefined) return got.best.name;
  }
  return declared[0];
};

export const pinPicker = async (input: {
  readonly dialog: Dialog;
  readonly draft: Draft;
  readonly models?: ReadonlyArray<Model> | undefined;
  readonly profile: Profile;
}): Promise<Edit | undefined> => {
  const cleanDraft =
    input.models !== undefined ? usableDraft(input.draft, input.models) : input.draft;
  const options: Array<DialogSelectOption<string>> = [
    {
      title: "Auto (by effort)",
      value: "",
      description: `profiles.${input.profile.name}.model`,
      footer: "Unpinned",
    },
    ...cleanDraft.models.map((one) => ({
      title: one.alias,
      value: one.alias,
      description: one.ref,
      footer: "Pinned",
    })),
  ];

  const pending = input.dialog.select({
    title: `The model "${input.profile.name}" spends`,
    placeholder: "Search the allowlist",
    options,
    current: input.profile.pinned ?? "",
  });
  input.dialog.set({ size: "xlarge", centered: true });
  const chosen = await pending;

  if (chosen === undefined) return undefined;
  const nextAlias = chosen === "" ? undefined : chosen;
  if (nextAlias === input.profile.pinned) return undefined;
  const chosenEntry =
    nextAlias === undefined ? undefined : cleanDraft.models.find((one) => one.alias === nextAlias);
  const chosenModel =
    chosenEntry !== undefined && input.models !== undefined
      ? findCatalogModel(input.models, chosenEntry.ref)
      : undefined;
  const nextEffort =
    nextAlias === undefined
      ? input.profile.effort
      : supportedEffortFor(chosenModel, input.profile.effort);
  return {
    kind: "pin",
    profile: input.profile.name,
    alias: nextAlias,
    effort: nextEffort,
  };
};

const aliasProblem = (name: string, taken: ReadonlyArray<string>): string | undefined => {
  if (name === "") return "Type an alias. Use lowercase letters, digits and hyphens only.";
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name))
    return "Use lowercase letters, digits and hyphens only. A slash or a hash would make the alias look like a ref.";
  if (taken.includes(name)) return `The allowlist already holds "${name}". Choose another alias.`;
  return undefined;
};

export const aliasPrompt = async (input: {
  readonly dialog: Dialog;
  readonly ref: string;
  readonly proposed: string;
  readonly taken: ReadonlyArray<string>;
}): Promise<string | undefined> => {
  let value = input.proposed;

  for (;;) {
    const pending = input.dialog.prompt({
      title: `The alias for ${input.ref}`,
      description:
        "Use lowercase letters, digits and hyphens only. The first character is a letter or a digit.",
      placeholder: input.proposed,
      value,
    });
    input.dialog.set({ size: "large", centered: true });
    const answer = await pending;
    if (answer === undefined) return undefined;

    const problem = aliasProblem(answer, input.taken);
    if (problem === undefined) return answer;

    value = answer;
    await input.dialog.alert({ title: "The alias is not valid", message: problem });
  }
};

export const modelPicker = async (input: {
  readonly dialog: Dialog;
  readonly draft: Draft;
  readonly models: ReadonlyArray<Model>;
}): Promise<Edit | undefined> => {
  const cleanDraft = usableDraft(input.draft, input.models);
  const taken = cleanDraft.models.map((one) => one.alias);
  const compatible = compatibleModelsFor(input.models, cleanDraft.provider);

  const options: Array<DialogSelectOption<string>> = compatible.map((one) => {
    const ref = refOf(one);
    const held = cleanDraft.models.some(
      (entry) => entry.ref === ref || entry.ref.startsWith(`${ref}#`),
    );
    const familyText = one.family === undefined ? "No family" : one.family;
    return {
      title: ref,
      value: ref,
      description: `${familyText} · ${describeModel(one)}`,
      footer: held ? "In allowlist" : costLabelOf(one),
      category: one.providerID,
      disabled: held,
    };
  });

  const pending = input.dialog.select({
    title: "Add a model to the allowlist",
    placeholder: "Search compatible provider models",
    options,
    search: matches,
  });
  input.dialog.set({ size: "xlarge", centered: true });
  const ref = await pending;
  if (ref === undefined) return undefined;

  const model = compatible.find((one) => refOf(one) === ref);
  if (model === undefined) return undefined;

  const alias = await aliasPrompt({
    dialog: input.dialog,
    ref,
    proposed: proposeAlias(model, taken),
    taken,
  });
  if (alias === undefined) return undefined;

  return { kind: "model", alias, ref };
};
