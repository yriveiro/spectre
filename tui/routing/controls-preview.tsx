/**
 * The preview and profile-creation controls: the JSON preview of the draft
 * and the prompts that add a custom profile. One cluster, so the creation
 * flow and the preview it writes cannot drift apart.
 */
import type { Dialog } from "@opencode/plugin/tui/context";
import type { ResolvedTheme } from "@opencode/theme/tui";
import { type RGBA, TextAttributes } from "@opentui/core";
import type { JSX } from "@opentui/solid";
import { h, type Palette, palette } from "../render.ts";
import {
  findCatalogModel,
  formatConfig,
  usableDraft,
  type Draft,
  type Model,
} from "./data.ts";
import type { Edit } from "./controls.tsx";
import { rungsOf } from "./controls-models.tsx";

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
