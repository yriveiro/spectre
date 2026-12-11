import { usePlugin } from "@opencode/plugin/tui";
import type { Dialog, DialogSelectOption } from "@opencode/plugin/tui/context";
import type { ResolvedTheme } from "@opencode/theme/tui";
import { type KeyEvent, type RGBA, TextAttributes } from "@opentui/core";
import type { JSX } from "@opentui/solid";
import {
  candidates,
  DEFAULT_AGENT,
  DEFAULT_TIMEOUT_MS,
  effortOf,
  fit,
  isDefaultProfile,
  isFree,
  JEV_MODEL,
  judgeRef,
  KNOWN_ORDER,
  ladderOf,
  proposeAlias,
  resolveProfile,
  rungs,
} from "../../tools/definitions/routing/index.ts";
import { bindKeyboard, field, h, type Palette, palette, show } from "../render.ts";
import {
  type Draft,
  findCatalogModel,
  formatConfig,
  formatCost,
  isModelUsable,
  isProfileEnabled,
  type Model,
  normalizeCost,
  type Profile,
  type Resolution,
  resolve as resolveDraft,
  spendRef,
  usableDraft,
} from "./data.ts";
import { listModal } from "./list-modal.tsx";
import { rungsOf, selectedModelFor } from "./controls-models.tsx";


export const isJevAvailable = (draft: Draft, decisions: ReadonlySet<string>): boolean =>
  decisions.has(judgeRef(draft.judge?.model));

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

export type Edit =
  | {
      readonly kind: "effort";
      readonly profile: string;
      readonly effort: string;
      readonly pinned?: string | undefined;
    }
  | {
      readonly kind: "pin";
      readonly profile: string;
      readonly alias: string | undefined;
      readonly effort?: string | undefined;
    }
  | { readonly kind: "model"; readonly alias: string; readonly ref: string }
  | { readonly kind: "remove-model"; readonly alias: string }
  | {
      readonly kind: "move-model";
      readonly alias: string;
      readonly delta: -1 | 1;
    }
  | {
      readonly kind: "toggle-crosscheck";
      readonly alias: string;
      readonly enabled?: boolean | undefined;
    }
  | {
      readonly kind: "move-crosscheck";
      readonly alias: string;
      readonly delta: -1 | 1;
    }
  | {
      readonly kind: "toggle-profile";
      readonly profile: string;
      readonly enabled?: boolean | undefined;
    }
  | {
      readonly kind: "add-profile";
      readonly name: string;
      readonly effort: string;
      readonly match: string | undefined;
      readonly why: string | undefined;
    }
  | { readonly kind: "remove-profile"; readonly profile: string }
  | {
      readonly kind: "crosscheck";
      readonly profile: string;
      readonly crosscheck: Profile["crosscheck"];
    }
  | { readonly kind: "judge"; readonly enabled: boolean }
  | { readonly kind: "provider"; readonly provider: string };

const applyEffort = (
  draft: Draft,
  edit: Extract<Edit, { readonly kind: "effort" }>,
): Draft => ({
  ...draft,
  profiles: draft.profiles.map((one) =>
    one.name === edit.profile
      ? { ...one, effort: edit.effort, pinned: one.pinned ?? edit.pinned }
      : one,
  ),
});

const applyPin = (draft: Draft, edit: Extract<Edit, { readonly kind: "pin" }>): Draft => ({
  ...draft,
  profiles: draft.profiles.map((one) =>
    one.name === edit.profile
      ? { ...one, pinned: edit.alias, effort: edit.effort ?? one.effort }
      : one,
  ),
});

const applyToggleProfile = (
  draft: Draft,
  edit: Extract<Edit, { readonly kind: "toggle-profile" }>,
): Draft => ({
  ...draft,
  profiles: draft.profiles.map((one) =>
    one.name === edit.profile
      ? { ...one, enabled: edit.enabled ?? !isProfileEnabled(one) }
      : one,
  ),
});

const applyAddProfile = (
  draft: Draft,
  edit: Extract<Edit, { readonly kind: "add-profile" }>,
): Draft => ({
  ...draft,
  profiles: [
    ...draft.profiles,
    {
      name: edit.name,
      effort: edit.effort,
      match: edit.match,
      why: edit.why,
      crosscheck: undefined,
      agent: DEFAULT_AGENT,
      pinned: undefined,
      enabled: true,
    },
  ],
});

const applyRemoveProfile = (
  draft: Draft,
  edit: Extract<Edit, { readonly kind: "remove-profile" }>,
): Draft => {
  if (isDefaultProfile(edit.profile)) return draft;
  return {
    ...draft,
    profiles: draft.profiles.filter((one) => one.name !== edit.profile),
  };
};

const applyCrosscheck = (
  draft: Draft,
  edit: Extract<Edit, { readonly kind: "crosscheck" }>,
): Draft => ({
  ...draft,
  profiles: draft.profiles.map((one) =>
    one.name === edit.profile ? { ...one, crosscheck: edit.crosscheck } : one,
  ),
});

const applyJudge = (draft: Draft, edit: Extract<Edit, { readonly kind: "judge" }>): Draft => ({
  ...draft,
  judge: edit.enabled
    ? {
        kind: "jev",
        model: draft.judge?.model ?? JEV_MODEL,
        timeout: draft.judge?.timeout ?? DEFAULT_TIMEOUT_MS,
        threshold: draft.judge?.threshold,
      }
    : undefined,
});

const applyProvider = (
  draft: Draft,
  edit: Extract<Edit, { readonly kind: "provider" }>,
): Draft => {
  const models = draft.models.filter((one) => one.ref.startsWith(`${edit.provider}/`));
  const held = new Set(models.map((one) => one.alias));
  return {
    ...draft,
    provider: edit.provider,
    models: models.map((one, index) => ({ ...one, priority: index + 1 })),
    crosscheck: draft.crosscheck.filter((alias) => held.has(alias)),
    profiles: draft.profiles.map((one) =>
      one.pinned !== undefined && !held.has(one.pinned) ? { ...one, pinned: undefined } : one,
    ),
  };
};

const applyRemoveModel = (
  draft: Draft,
  edit: Extract<Edit, { readonly kind: "remove-model" }>,
): Draft => ({
  ...draft,
  models: draft.models
    .filter((one) => one.alias !== edit.alias)
    .map((one, index) => ({ ...one, priority: index + 1 })),
  crosscheck: draft.crosscheck.filter((alias) => alias !== edit.alias),
  profiles: draft.profiles.map((one) =>
    one.pinned === edit.alias ? { ...one, pinned: undefined } : one,
  ),
});

const applyMoveModel = (
  draft: Draft,
  edit: Extract<Edit, { readonly kind: "move-model" }>,
): Draft => {
  const at = draft.models.findIndex((one) => one.alias === edit.alias);
  const to = at + edit.delta;
  if (at === -1 || to < 0 || to >= draft.models.length) return draft;
  const models = [...draft.models];
  const [moved] = models.splice(at, 1);
  if (moved === undefined) return draft;
  models.splice(to, 0, moved);
  return {
    ...draft,
    models: models.map((one, index) => ({ ...one, priority: index + 1 })),
  };
};

const applyToggleCrosscheck = (
  draft: Draft,
  edit: Extract<Edit, { readonly kind: "toggle-crosscheck" }>,
): Draft => {
  const on = draft.crosscheck.includes(edit.alias);
  const enabled = edit.enabled ?? !on;
  if (enabled === on) return draft;
  return {
    ...draft,
    crosscheck: enabled
      ? [...draft.crosscheck, edit.alias]
      : draft.crosscheck.filter((alias) => alias !== edit.alias),
  };
};

const applyMoveCrosscheck = (
  draft: Draft,
  edit: Extract<Edit, { readonly kind: "move-crosscheck" }>,
): Draft => {
  const at = draft.crosscheck.indexOf(edit.alias);
  const to = at + edit.delta;
  if (at === -1 || to < 0 || to >= draft.crosscheck.length) return draft;
  const crosscheck = [...draft.crosscheck];
  const [moved] = crosscheck.splice(at, 1);
  if (moved === undefined) return draft;
  crosscheck.splice(to, 0, moved);
  return { ...draft, crosscheck };
};

const applyAddModel = (draft: Draft, edit: Extract<Edit, { readonly kind: "model" }>): Draft => ({
  ...draft,
  models: [
    ...draft.models,
    { alias: edit.alias, ref: edit.ref, priority: draft.models.length + 1 },
  ],
  crosscheck: draft.crosscheck.includes(edit.alias)
    ? draft.crosscheck
    : [...draft.crosscheck, edit.alias],
});

export const applied = (draft: Draft, edit: Edit): Draft => {
  switch (edit.kind) {
    case "effort":
      return applyEffort(draft, edit);
    case "pin":
      return applyPin(draft, edit);
    case "toggle-profile":
      return applyToggleProfile(draft, edit);
    case "add-profile":
      return applyAddProfile(draft, edit);
    case "remove-profile":
      return applyRemoveProfile(draft, edit);
    case "crosscheck":
      return applyCrosscheck(draft, edit);
    case "judge":
      return applyJudge(draft, edit);
    case "provider":
      return applyProvider(draft, edit);
    case "remove-model":
      return applyRemoveModel(draft, edit);
    case "move-model":
      return applyMoveModel(draft, edit);
    case "toggle-crosscheck":
      return applyToggleCrosscheck(draft, edit);
    case "move-crosscheck":
      return applyMoveCrosscheck(draft, edit);
    default:
      return applyAddModel(draft, edit);
  }
};


export const profileInfoModal = (input: {
  readonly profile: Profile;
  readonly resolution: Resolution | undefined;
  readonly draft: Draft;
  readonly models: ReadonlyArray<Model>;
  readonly onClose: () => void;
}): JSX.Element => {
  const context = usePlugin();
  const dialogTheme =
    typeof context.theme.surface === "function" ? context.theme.surface("dialog") : context.theme;
  const colors = palette(context.theme, dialogTheme);
  const { profile, resolution } = input;
  const selected = selectedModelFor(input.draft, input.models, profile);
  const effortText =
    profile.effort ?? (profile.pinned !== undefined ? `Pinned to ${profile.pinned}` : "Not set");
  const modelText =
    resolution?.ref ??
    (selected?.model !== undefined ? refOf(selected.model) : (selected?.ref ?? "Unresolved"));
  const crosscheckConfig =
    profile.crosscheck === undefined
      ? "None"
      : (profile.crosscheck.effort ?? profile.effort ?? "default");
  const costText = normalizeCost(resolution?.cost) ?? "-";

  bindKeyboard(context.renderer, (event: KeyEvent) => {
    const key = event.name || event.sequence || "";
    if (key === "escape" || key === "return" || key === "enter" || key === "i") {
      event.preventDefault();
      event.stopPropagation();
      input.onClose();
    }
  });

  return h(
    "box",
    {
      flexDirection: "column",
      width: "100%",
      height: "100%",
      border: true,
      borderStyle: "rounded",
      borderColor: colors.borderOuter,
      backgroundColor: colors.modalBg,
    },
    h(
      "box",
      {
        flexDirection: "column",
        flexShrink: 0,
        paddingLeft: 3,
        paddingRight: 3,
        paddingTop: 1,
        paddingBottom: 1,
        border: ["bottom"],
        borderColor: colors.border,
      },
      h(
        "box",
        {
          flexDirection: "row",
          justifyContent: "space-between",
          width: "100%",
          paddingBottom: 1,
        },
        h(
          "text",
          { fg: colors.cyan, attributes: TextAttributes.BOLD },
          `Profile "${profile.name}"`,
        ),
        h("text", { fg: colors.teal, onMouseUp: input.onClose }, "Esc"),
      ),
      h(
        "box",
        {
          flexDirection: "row",
          justifyContent: "space-between",
          width: "100%",
          paddingBottom: 1,
        },
        field(dialogTheme, "Effort", () => effortText),
        field(dialogTheme, "Agent", () => profile.agent),
      ),
      h(
        "box",
        {
          flexDirection: "row",
          justifyContent: "space-between",
          width: "100%",
          paddingBottom: 1,
        },
        field(dialogTheme, "Selected model", () => modelText),
        field(dialogTheme, "Cost", () => costText),
      ),
      field(dialogTheme, "Crosscheck", () => {
        if (resolution?.crosscheck === undefined) return crosscheckConfig;
        const cost = normalizeCost(resolution.crosscheckCost);
        const spend = `${crosscheckConfig} → ${resolution.crosscheck}`;
        return cost === undefined ? spend : `${spend} · ${cost}`;
      }),
    ),
    h(
      "scrollbox",
      {
        width: "100%",
        flexGrow: 1,
        flexShrink: 1,
        minHeight: 0,
        paddingLeft: 3,
        paddingRight: 3,
        paddingTop: 1,
        paddingBottom: 1,
        contentOptions: { flexDirection: "column", gap: 1, width: "100%" },
        focused: () => false,
      },
      h(
        "box",
        {
          flexDirection: "column",
          border: true,
          borderStyle: "rounded",
          borderColor: colors.border,
          backgroundColor: colors.insetBg,
          paddingLeft: 2,
          paddingRight: 2,
          paddingTop: 1,
          paddingBottom: 1,
          gap: 1,
        },
        h("text", { fg: colors.blue, attributes: TextAttributes.BOLD }, "When to use (match)"),
        h(
          "text",
          { fg: colors.text, wrapMode: "word" },
          profile.match ?? "No match rule configured for this profile.",
        ),
      ),
      h(
        "box",
        {
          flexDirection: "column",
          border: true,
          borderStyle: "rounded",
          borderColor: colors.border,
          backgroundColor: colors.insetBg,
          paddingLeft: 2,
          paddingRight: 2,
          paddingTop: 1,
          paddingBottom: 1,
          gap: 1,
        },
        h("text", { fg: colors.blue, attributes: TextAttributes.BOLD }, "Why (rationale)"),
        h(
          "text",
          { fg: colors.muted, wrapMode: "word" },
          profile.why ?? "No rationale recorded for this profile.",
        ),
      ),
      show(
        () => resolution?.problem !== undefined,
        () =>
          h(
            "box",
            {
              flexDirection: "column",
              border: true,
              borderStyle: "rounded",
              borderColor: colors.warning,
              paddingLeft: 2,
              paddingRight: 2,
              paddingTop: 1,
              paddingBottom: 1,
            },
            h("text", { fg: colors.warning, wrapMode: "word" }, resolution?.problem ?? ""),
          ),
      ),
    ),
    h(
      "box",
      {
        flexDirection: "row",
        justifyContent: "space-between",
        flexShrink: 0,
        backgroundColor: colors.insetBg,
        border: ["top"],
        borderColor: colors.border,
        paddingLeft: 3,
        paddingRight: 3,
        paddingTop: 1,
        paddingBottom: 1,
      },
      h(
        "text",
        { fg: colors.text, attributes: TextAttributes.BOLD, onMouseUp: input.onClose },
        "i / Enter ",
        h("span", { style: { fg: colors.muted } }, "Return to profiles"),
      ),
      h(
        "text",
        { fg: colors.text, attributes: TextAttributes.BOLD, onMouseUp: input.onClose },
        "Esc ",
        h("span", { style: { fg: colors.muted } }, "Close"),
      ),
    ),
  );
};

export const profileInfo = async (input: {
  readonly dialog: Dialog;
  readonly profile: Profile;
  readonly resolution: Resolution | undefined;
  readonly draft: Draft;
  readonly models: ReadonlyArray<Model>;
}): Promise<undefined> =>
  new Promise<undefined>((resolve) => {
    let settled = false;
    const finish = (): void => {
      if (settled) return;
      settled = true;
      resolve(undefined);
    };

    input.dialog.show(
      () =>
        profileInfoModal({
          profile: input.profile,
          resolution: input.resolution,
          draft: input.draft,
          models: input.models,
          onClose: finish,
        }),
      finish,
    );
    input.dialog.set({ size: "large", centered: true });
  });




const profileNameProblem = (name: string, taken: ReadonlyArray<string>): string | undefined => {
  if (name === "") return "Type a profile name. Use lowercase letters, digits and hyphens only.";
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name))
    return "Use lowercase letters, digits and hyphens only. The first character is a letter or a digit.";
  if (taken.includes(name)) return `A profile named "${name}" already exists. Choose another name.`;
  return undefined;
};

export const profileNamePrompt = async (input: {
  readonly dialog: Dialog;
  readonly taken: ReadonlyArray<string>;
}): Promise<string | undefined> => {
  let value = "";

  for (;;) {
    const pending = input.dialog.prompt({
      title: "The name for the custom profile",
      description:
        "Use lowercase letters, digits and hyphens only. The first character is a letter or a digit.",
      placeholder: "custom-profile",
      value,
    });
    input.dialog.set({ size: "large", centered: true });
    const answer = await pending;
    if (answer === undefined) return undefined;
    const trimmed = answer.trim();

    const problem = profileNameProblem(trimmed, input.taken);
    if (problem === undefined) return trimmed;

    value = trimmed;
    await input.dialog.alert({ title: "The profile name is not valid", message: problem });
  }
};

const defaultEffortForDraft = (draft: Draft, models: ReadonlyArray<Model>): string => {
  const cleanDraft = usableDraft(draft, models);
  for (const entry of cleanDraft.models) {
    const model = findCatalogModel(models, entry.ref);
    if (model !== undefined) {
      const declared = rungsOf(model);
      if (declared.includes("medium")) return "medium";
      if (declared.includes("low")) return "low";
      if (declared[0] !== undefined) return declared[0];
    }
  }
  return "medium";
};

export const addProfilePrompt = async (input: {
  readonly dialog: Dialog;
  readonly draft: Draft;
  readonly models: ReadonlyArray<Model>;
}): Promise<Edit | undefined> => {
  const taken = input.draft.profiles.map((one) => one.name);
  const name = await profileNamePrompt({ dialog: input.dialog, taken });
  if (name === undefined) return undefined;

  const matchPending = input.dialog.prompt({
    title: `When to use "${name}" (match)`,
    description: "Describe the moment when this profile fits, with the nouns a prompt would carry.",
    placeholder: "Use when the task is ...",
    value: "",
  });
  input.dialog.set({ size: "large", centered: true });
  const matchAnswer = await matchPending;
  if (matchAnswer === undefined) return undefined;

  const whyPending = input.dialog.prompt({
    title: `Why "${name}" exists (rationale)`,
    description: "One sentence of rationale for the human.",
    placeholder: "Why this profile exists ...",
    value: "",
  });
  input.dialog.set({ size: "large", centered: true });
  const whyAnswer = await whyPending;
  if (whyAnswer === undefined) return undefined;

  const match = matchAnswer.trim() === "" ? undefined : matchAnswer.trim();
  const why = whyAnswer.trim() === "" ? undefined : whyAnswer.trim();
  return {
    kind: "add-profile",
    name,
    effort: defaultEffortForDraft(input.draft, input.models),
    match,
    why,
  };
};

export const removeProfilePicker = async (input: {
  readonly dialog: Dialog;
  readonly draft: Draft;
}): Promise<Edit | undefined> => {
  const custom = input.draft.profiles.filter((one) => !isDefaultProfile(one.name));
  if (custom.length === 0) return undefined;

  const options: Array<DialogSelectOption<string>> = custom.map((profile) => ({
    title: profile.name,
    value: profile.name,
    description: profile.match ?? profile.why ?? `Effort: ${profile.effort ?? "-"}`,
    footer: isProfileEnabled(profile) ? "Enabled" : "Disabled",
  }));

  const pending = input.dialog.select({
    title: "Remove a custom profile",
    placeholder: "Search custom profiles",
    options,
    search: matches,
  });
  input.dialog.set({ size: "large", centered: true });
  const chosen = await pending;
  if (chosen === undefined) return undefined;

  return { kind: "remove-profile", profile: chosen };
};

export type JsonTokenKind = "key" | "string" | "number" | "keyword" | "punctuation" | "whitespace";

export type JsonToken = {
  readonly kind: JsonTokenKind;
  readonly text: string;
};

const JSON_WHITESPACE = /[ \t]+/y;
const JSON_STRING = /"(?:\\.|[^"\\])*"/sy;
const JSON_NUMBER = /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const JSON_KEYWORD = /\b(?:true|false|null)\b/y;

const matchAt = (pattern: RegExp, line: string, at: number): string | undefined => {
  pattern.lastIndex = at;
  return pattern.exec(line)?.[0];
};

const isJsonKeyAfter = (line: string, afterQuote: number): boolean => {
  let at = afterQuote;
  while (at < line.length && (line[at] === " " || line[at] === "\t")) {
    at += 1;
  }
  return line[at] === ":";
};

const nextJsonToken = (line: string, at: number): JsonToken => {
  const ws = matchAt(JSON_WHITESPACE, line, at);
  if (ws !== undefined) return { kind: "whitespace", text: ws };
  const str = line[at] === '"' ? matchAt(JSON_STRING, line, at) : undefined;
  if (str !== undefined) {
    return { kind: isJsonKeyAfter(line, at + str.length) ? "key" : "string", text: str };
  }
  const num = matchAt(JSON_NUMBER, line, at);
  if (num !== undefined) return { kind: "number", text: num };
  const kw = matchAt(JSON_KEYWORD, line, at);
  if (kw !== undefined) return { kind: "keyword", text: kw };
  return { kind: "punctuation", text: line.slice(at, at + 1) };
};

export const tokenizeJsonLine = (line: string): ReadonlyArray<JsonToken> => {
  const tokens: Array<JsonToken> = [];
  for (let at = 0; at < line.length; ) {
    const token = nextJsonToken(line, at);
    tokens.push(token);
    at += token.text.length;
  }
  return tokens;
};

const colorFor = (kind: JsonTokenKind, colors: Palette): RGBA => {
  switch (kind) {
    case "key":
      return colors.jsonKey;
    case "string":
      return colors.jsonString;
    case "number":
      return colors.jsonNumber;
    case "keyword":
      return colors.jsonKeyword;
    case "punctuation":
      return colors.jsonPunctuation;
    case "whitespace":
      return colors.text;
  }
};

export const preview = (input: {
  readonly theme: ResolvedTheme;
  readonly draft: Draft;
  readonly models: ReadonlyArray<Model>;
}): JSX.Element => {
  const colors = palette(input.theme);
  const lines = formatConfig(usableDraft(input.draft, input.models)).split("\n");
  const gutterWidth = Math.max(2, String(lines.length).length);

  return h(
    "box",
    { flexDirection: "column", width: "100%" },
    ...lines.map((line, at) =>
      h(
        "box",
        { flexDirection: "row", width: "100%", columnGap: 1 },
        h(
          "text",
          { fg: colors.faint, flexShrink: 0, wrapMode: "none" },
          `${String(at + 1).padStart(gutterWidth)} │`,
        ),
        h(
          "text",
          { fg: colors.text, flexGrow: 1, flexShrink: 1, minWidth: 0, wrapMode: "word" },
          ...tokenizeJsonLine(line).map((token) =>
            h("span", { style: { fg: colorFor(token.kind, colors) } }, token.text),
          ),
        ),
      ),
    ),
  );
};
