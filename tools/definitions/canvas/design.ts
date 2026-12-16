/**
 * The one design system every canvas artifact renders through. It owns the
 * token palette, the document shell, and the consistency rules that reject a
 * page whose CSS, fonts, sizes, or tokens drift from the system. The rules run
 * at compose time, so a drifted page never reaches publish.
 */

import { rfcUrl, unlinkedRfcReferences } from "./rfc";

export const DESIGN_SYSTEM_ID = "spectre-canvas";

export const FOUNDATION_TOKENS = {
  "--font": 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  "--mono": 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
  "--text-sm": "0.8125rem",
  "--text-base": "1rem",
  "--text-lg": "1.25rem",
  "--text-xl": "1.75rem",
  "--space": "0.5rem",
  "--tap": "2.75rem",
} as const;

export const ALIAS_TOKENS = {
  "--pele-bg": "var(--bg)",
  "--pele-fg": "var(--fg)",
  "--pele-muted": "var(--muted)",
  "--pele-line": "var(--border)",
  "--pele-surface": "var(--surface)",
  "--pele-surface-alt": "var(--surface-alt)",
  "--pele-border": "var(--border)",
  "--pele-accent": "var(--accent)",
  "--pele-radius": "4px",
  "--pele-font": "var(--font)",
  "--pele-font-mono": "var(--mono)",
} as const;

export const LIGHT_COLORS = {
  "--bg": "#fbfbf9",
  "--surface": "#f3f3ef",
  "--surface-alt": "#e8e8e2",
  "--fg": "#191917",
  "--muted": "#55554f",
  "--border": "#c9c9c1",
  "--accent": "#7a4b00",
  "--add-bg": "#e6f4ea",
  "--add-fg": "#14532d",
  "--del-bg": "#fbe9e7",
  "--del-fg": "#7a1f1f",
  "--hl-k": "#8b3400",
  "--hl-s": "#14532d",
  "--hl-c": "#5f5f58",
  "--hl-n": "#0f4c81",
  "--hl-t": "#6b21a8",
  "--hl-f": "#0b5394",
  "--hl-p": "#7a4b00",
  "--decision": "#2563eb",
  "--gotcha": "#b45309",
  "--constraint": "#c81e1e",
  "--feature": "#047857",
  "--lesson": "#7c3aed",
  "--relates": "#0e7490",
  "--supersedes": "#6b645f",
  "--contradicts": "#c81e1e",
  "--derived": "#7c3aed",
  "--latent": "#646b77",
  "--alert": "#c81e1e",
  "--cortex": "#9a5b0a",
  "--prompt": "#047857",
  "--step": "#2563eb",
  "--tool": "#0e7490",
  "--subagent": "#7c3aed",
  "--compaction": "#b45309",
  "--idle": "#6b645f",
  "--shell": "#586082",
  "--error": "#c81e1e",
} as const;

export type ColorToken = keyof typeof LIGHT_COLORS;

export const DARK_COLORS = {
  "--bg": "#161615",
  "--surface": "#1f1f1d",
  "--surface-alt": "#292927",
  "--fg": "#ecece7",
  "--muted": "#a8a8a0",
  "--border": "#44443f",
  "--accent": "#f0b45e",
  "--add-bg": "#14301d",
  "--add-fg": "#b9f0c8",
  "--del-bg": "#3a1919",
  "--del-fg": "#ffc9c4",
  "--hl-k": "#f0b45e",
  "--hl-s": "#98e2b1",
  "--hl-c": "#9a9a92",
  "--hl-n": "#86c5ff",
  "--hl-t": "#d4a5ff",
  "--hl-f": "#7cc4ff",
  "--hl-p": "#f2c97d",
  "--decision": "#60a5fa",
  "--gotcha": "#fbbf24",
  "--constraint": "#f87171",
  "--feature": "#34d399",
  "--lesson": "#c084fc",
  "--relates": "#22d3ee",
  "--supersedes": "#9ca3af",
  "--contradicts": "#fb7185",
  "--derived": "#c084fc",
  "--latent": "#8a919c",
  "--alert": "#fb7185",
  "--cortex": "#facc15",
  "--prompt": "#34d399",
  "--step": "#60a5fa",
  "--tool": "#22d3ee",
  "--subagent": "#c084fc",
  "--compaction": "#fbbf24",
  "--idle": "#9ca3af",
  "--shell": "#a5b4fc",
  "--error": "#fb7185",
} satisfies Record<ColorToken, string>;

export const PRINT_COLORS = {
  "--bg": "#ffffff",
  "--surface": "#f6f6f4",
  "--surface-alt": "#ebebe7",
  "--fg": "#000000",
  "--muted": "#3a3a36",
  "--border": "#9a9a94",
  "--accent": "#5a3700",
  "--add-bg": "#f0f8f2",
  "--add-fg": "#0f3d21",
  "--del-bg": "#fbf0ef",
  "--del-fg": "#5e1717",
  "--hl-k": "#5a3700",
  "--hl-s": "#0f3d21",
  "--hl-c": "#55554f",
  "--hl-n": "#0a355c",
  "--hl-t": "#4c1778",
  "--hl-f": "#083b6a",
  "--hl-p": "#5a3700",
  "--decision": "#2563eb",
  "--gotcha": "#b45309",
  "--constraint": "#c81e1e",
  "--feature": "#047857",
  "--lesson": "#7c3aed",
  "--relates": "#0e7490",
  "--supersedes": "#6b645f",
  "--contradicts": "#c81e1e",
  "--derived": "#7c3aed",
  "--latent": "#646b77",
  "--alert": "#c81e1e",
  "--cortex": "#9a5b0a",
  "--prompt": "#047857",
  "--step": "#2563eb",
  "--tool": "#0e7490",
  "--subagent": "#7c3aed",
  "--compaction": "#b45309",
  "--idle": "#6b645f",
  "--shell": "#586082",
  "--error": "#c81e1e",
} satisfies Record<ColorToken, string>;

export const RUNTIME_TOKENS = ["--tone"] as const;

export const SIGNAL_TOKENS = [
  "--decision",
  "--gotcha",
  "--constraint",
  "--feature",
  "--lesson",
  "--relates",
  "--supersedes",
  "--contradicts",
  "--derived",
  "--latent",
  "--alert",
  "--cortex",
  "--prompt",
  "--step",
  "--tool",
  "--subagent",
  "--compaction",
  "--idle",
  "--shell",
  "--error",
] as const;

const CSS_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["--fg", "--bg"],
  ["--fg", "--surface"],
  ["--fg", "--surface-alt"],
  ["--muted", "--bg"],
  ["--muted", "--surface"],
  ["--muted", "--surface-alt"],
  ["--accent", "--bg"],
  ["--accent", "--surface"],
  ["--add-fg", "--add-bg"],
  ["--del-fg", "--del-bg"],
  ["--hl-k", "--surface-alt"],
  ["--hl-s", "--surface-alt"],
  ["--hl-c", "--surface-alt"],
  ["--hl-n", "--surface-alt"],
  ["--hl-t", "--surface-alt"],
  ["--hl-f", "--surface-alt"],
  ["--hl-p", "--surface-alt"],
  ...SIGNAL_TOKENS.flatMap(
    (token): ReadonlyArray<readonly [string, string]> => [
      [token, "--bg"],
      [token, "--surface"],
    ],
  ),
];

export const CONTRAST_PAIRS = CSS_PAIRS;

export const MIN_CONTRAST = 4.5;

export const MIN_FONT_SIZE_PX = 10;

export const THEMES = {
  light: LIGHT_COLORS,
  dark: DARK_COLORS,
  print: PRINT_COLORS,
} as const;

const hexChannels = (hex: string): ReadonlyArray<number> | undefined => {
  const match = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(hex.trim());
  if (match === null) return undefined;
  const raw = match[1] ?? "";
  const expanded =
    raw.length === 3
      ? raw
          .split("")
          .map((one) => `${one}${one}`)
          .join("")
      : raw;
  const channels: Array<number> = [];
  for (const at of [0, 2, 4]) {
    const channel = Number.parseInt(expanded.slice(at, at + 2), 16) / 255;
    channels.push(channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  }
  return channels;
};

const luminance = (hex: string): number | undefined => {
  const channels = hexChannels(hex);
  if (channels === undefined) return undefined;
  const [r = 0, g = 0, b = 0] = channels;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export const contrastRatio = (foreground: string, background: string): number => {
  const a = luminance(foreground);
  const b = luminance(background);
  if (a === undefined || b === undefined) return Number.NaN;
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
};

export const contrastViolations = (): ReadonlyArray<string> => {
  const problems: Array<string> = [];
  for (const [themeName, theme] of Object.entries(THEMES) as ReadonlyArray<
    readonly [string, Readonly<Record<string, string>>]
  >) {
    for (const [foreground, background] of CONTRAST_PAIRS) {
      const fg = theme[foreground];
      const bg = theme[background];
      if (fg === undefined || bg === undefined) {
        problems.push(`${themeName}: token pair ${foreground}/${background} is missing`);
        continue;
      }
      const ratio = contrastRatio(fg, bg);
      if (!(ratio >= MIN_CONTRAST)) {
        problems.push(
          `${themeName}: ${foreground} (${fg}) on ${background} (${bg}) is ${ratio.toFixed(2)}:1, below ${MIN_CONTRAST}:1`,
        );
      }
    }
  }
  return problems;
};

const declarationLines = (tokens: Readonly<Record<string, string>>): string =>
  Object.entries(tokens)
    .map(([name, value]) => `  ${name}: ${value};`)
    .join("\n");

const ROOT_TOKENS = { ...FOUNDATION_TOKENS, ...ALIAS_TOKENS, ...LIGHT_COLORS };

export const TOKEN_CSS = `:root {
  color-scheme: light dark;
${declarationLines(ROOT_TOKENS)}
}
@media (prefers-color-scheme: dark) {
  :root {
${declarationLines(DARK_COLORS)}
  }
}
@media print {
  :root {
    color-scheme: light;
${declarationLines(PRINT_COLORS)}
  }
}`;

export type DocumentShellInput = {
  readonly title: string;
  readonly styles: string;
  readonly body: string;
  readonly head?: string;
  readonly scripts?: string;
};

export const documentShell = ({
  title,
  styles,
  body,
  head = "",
  scripts = "",
}: DocumentShellInput): string => `<!doctype html>
<html lang="en" data-design-system="${DESIGN_SYSTEM_ID}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${Bun.escapeHTML(title)}</title>${head === "" ? "" : `\n${head}`}
<style>${styles}</style>
</head>
<body>
${body}${scripts === "" ? "" : `\n${scripts}`}
</body>
</html>
`;

export type DesignViolation = {
  readonly rule: string;
  readonly message: string;
};

const canonical = (value: string): string =>
  value
    .split(/\s+/)
    .filter((one) => one !== "")
    .join(" ");

const declarationsOf = (block: string): Map<string, string> => {
  const found = new Map<string, string>();
  for (const match of block.matchAll(/(--[a-zA-Z0-9-]+)\s*:\s*([^;]+);?/g)) {
    const name = match[1];
    const value = match[2];
    if (name !== undefined && value !== undefined) found.set(name, canonical(value));
  }
  return found;
};

const compareTokens = (
  themeName: string,
  actual: ReadonlyMap<string, string>,
  expected: Readonly<Record<string, string>>,
  problems: Array<DesignViolation>,
): void => {
  for (const [name, value] of actual) {
    const wanted = expected[name];
    if (wanted === undefined) {
      problems.push({
        rule: "design-system/unknown-token",
        message: `${themeName} block declares --${name.slice(2)} which is not part of the design system`,
      });
      continue;
    }
    if (canonical(wanted) !== value) {
      problems.push({
        rule: "design-system/drifted-token",
        message: `${themeName} block sets ${name} to ${value}; the design system defines ${wanted}`,
      });
    }
  }
  for (const [name, value] of Object.entries(expected)) {
    if (!actual.has(name)) {
      problems.push({
        rule: "design-system/missing-token",
        message: `${themeName} block does not define ${name} (${value})`,
      });
    }
  }
};

const STYLE_BLOCK = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
const ROOT_BLOCK = /:root\s*\{([^}]*)\}/gi;
const RAW_COLOR =
  /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![0-9a-zA-Z_-])|\b(?:rgba?|hsla?)\(/g;
const VAR_REFERENCE = /var\(\s*(--[a-zA-Z0-9-]+)/gi;
const CUSTOM_DECLARATION = /(--[a-zA-Z0-9-]+)\s*:/g;
const FONT_DECLARATION = /(?:^|[;{\s])(font-family|font-size|font)\s*:\s*([^;{}]+)/gi;
const SVG_FONT_SIZE = /<[^>]*\bfont-size\s*=\s*["']?(\d+(?:\.\d+)?)(?:px)?["'\s>]/gi;
const ID_ATTR = /(?<![\w-])id\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
const CONTROL = /<(button|a)\b((?:"[^"]*"|'[^']*'|[^>"'])*)>([\s\S]*?)<\/\1>/gi;
const HTML_TAG = /<html\b[^>]*>/i;
const TITLE = /<title[^>]*>([\s\S]*?)<\/title>/i;
const VIEWPORT = /<meta\s+name="viewport"\s+content="[^"]+"/i;
const DOCTYPE = /^\s*<!doctype\b/i;

const stripBlocks = (html: string, pattern: RegExp): string => html.replace(pattern, " ");

const unitPx = (rawAmount: string | undefined, rawUnit: string | undefined): number | undefined => {
  const amount = Number(rawAmount);
  const unit = (rawUnit ?? "").toLowerCase();
  if (!Number.isFinite(amount)) return undefined;
  if (unit === "px") return amount;
  if (unit === "rem" || unit === "em") return amount * 16;
  if (unit === "pt") return (amount * 96) / 72;
  if (unit === "%") return (amount / 100) * 16;
  return undefined;
};

const tokenPx = (value: string): number | undefined => {
  const token = /var\((--text-[a-z]+)\)/.exec(value)?.[1];
  if (token === undefined) return undefined;
  const raw = (FOUNDATION_TOKENS as Readonly<Record<string, string>>)[token];
  if (raw === undefined) return undefined;
  const match = /^(\d*\.?\d+)([a-z]+)$/.exec(raw.trim());
  return match === null ? undefined : unitPx(match[1], match[2]);
};

const fontSizePx = (value: string): number | undefined => {
  const fromToken = tokenPx(value);
  if (fromToken !== undefined) return fromToken;
  const match = /(?:^|[\s/])(\d*\.?\d+)(px|rem|em|pt|%)(?:[\s/;]|$)/i.exec(value);
  return match === null ? undefined : unitPx(match[1], match[2]);
};

const fontShorthandSizePx = (value: string): number | undefined => {
  const fromToken = tokenPx(value);
  if (fromToken !== undefined) return fromToken;
  const match = /(?:^|\s|\d\s*\/?)(\d*\.?\d+)(px|rem|em|pt|%)/.exec(value);
  return match === null ? undefined : unitPx(match[1], match[2]);
};

const belowFloor = (size: number | undefined): boolean =>
  size !== undefined && size < MIN_FONT_SIZE_PX - 0.001;

const documentProblems = (html: string, problems: Array<DesignViolation>): string => {
  if (!DOCTYPE.test(html))
    problems.push({
      rule: "design-system/doctype",
      message: "the document does not start with a <!doctype html> declaration",
    });

  const htmlTag = HTML_TAG.exec(html)?.[0] ?? "";
  if (!/\blang\s*=\s*["'][^"']+["']/i.test(htmlTag))
    problems.push({
      rule: "design-system/lang",
      message: "the <html> element does not declare a lang attribute",
    });
  if (!new RegExp(`\\bdata-design-system\\s*=\\s*["']${DESIGN_SYSTEM_ID}["']`, "i").test(htmlTag))
    problems.push({
      rule: "design-system/marker",
      message: `the <html> element lacks data-design-system="${DESIGN_SYSTEM_ID}"`,
    });
  if (!VIEWPORT.test(html))
    problems.push({
      rule: "design-system/viewport",
      message:
        'the document has no <meta name="viewport" content="width=device-width, initial-scale=1">',
    });
  if ((TITLE.exec(html)?.[1] ?? "").trim() === "")
    problems.push({
      rule: "design-system/title",
      message: "the document has no non-empty <title>",
    });

  const styleTexts = [...html.matchAll(STYLE_BLOCK)].map((match) => match[1] ?? "");
  if (styleTexts.length !== 1)
    problems.push({
      rule: "design-system/style-block",
      message: `the document has ${styleTexts.length} <style> blocks; the design system requires exactly one`,
    });
  return styleTexts.join("\n");
};

const colorCountIn = (block: ReadonlyMap<string, string>): number =>
  [...block.keys()].filter((name) => Object.hasOwn(LIGHT_COLORS, name)).length;

const tokenBlockProblems = (styleText: string, problems: Array<DesignViolation>): void => {
  const roots = [...styleText.matchAll(ROOT_BLOCK)].map((match) => declarationsOf(match[1] ?? ""));
  if (roots.length !== 3) {
    problems.push({
      rule: "design-system/token-block",
      message: `the stylesheet has ${roots.length} :root token blocks; the design system emits three (light, dark, print)`,
    });
  }
  const [lightBlock, darkBlock, printBlock] = roots;
  if (lightBlock === undefined || darkBlock === undefined || printBlock === undefined) {
    problems.push({
      rule: "design-system/token-block",
      message:
        "the stylesheet is missing the light, dark, or print token block from the design system",
    });
    return;
  }
  compareTokens("light", lightBlock, ROOT_TOKENS, problems);
  compareTokens("dark", darkBlock, DARK_COLORS, problems);
  compareTokens("print", printBlock, PRINT_COLORS, problems);

  const expected = Object.keys(LIGHT_COLORS).length;
  for (const [name, count] of [
    ["light", colorCountIn(lightBlock)],
    ["dark", colorCountIn(darkBlock)],
  ] as const) {
    if (count !== expected)
      problems.push({
        rule: "design-system/theme-parity",
        message: `the ${name} block defines ${count} of ${expected} color tokens`,
      });
  }
  for (const problem of contrastViolations())
    problems.push({ rule: "design-system/contrast", message: problem });
};

const styleCss = (html: string, styleText: string): string => {
  const stylesheet = styleText.replace(ROOT_BLOCK, " ");
  const withoutSvg = stripBlocks(html, /<svg\b[\s\S]*?<\/svg>/gi);
  const styleAttributes = [...withoutSvg.matchAll(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map(
    (match) => match[1] ?? match[2] ?? "",
  );
  return [stylesheet, ...styleAttributes].join("\n");
};

const rawColorProblems = (css: string, problems: Array<DesignViolation>): void => {
  const rawColors = new Set<string>();
  for (const match of css.matchAll(RAW_COLOR)) rawColors.add(match[0]);
  for (const color of rawColors)
    problems.push({
      rule: "design-system/raw-color",
      message: `raw color ${color} outside the token block; use a var(--token) from the design system`,
    });
};

const undefinedTokenProblems = (html: string, problems: Array<DesignViolation>): void => {
  const defined = new Set<string>([
    ...Object.keys(ROOT_TOKENS),
    ...Object.keys(DARK_COLORS),
    ...Object.keys(PRINT_COLORS),
    ...RUNTIME_TOKENS,
  ]);
  for (const match of html.matchAll(CUSTOM_DECLARATION)) {
    const name = match[1];
    if (name !== undefined) defined.add(name);
  }
  const undefinedTokens = new Set<string>();
  for (const match of html.matchAll(VAR_REFERENCE)) {
    const name = match[1];
    if (name !== undefined && !defined.has(name)) undefinedTokens.add(name);
  }
  for (const name of undefinedTokens)
    problems.push({
      rule: "design-system/undefined-token",
      message: `var(${name}) is referenced but no token defines it`,
    });
};

const fontRuleProblems = (css: string, html: string, problems: Array<DesignViolation>): void => {
  const oneVoice = new Set<string>();
  const legibility = new Set<string>();
  for (const match of css.matchAll(FONT_DECLARATION)) {
    const property = (match[1] ?? "").toLowerCase();
    const value = canonical(match[2] ?? "");
    if (property === "font-family") {
      if (!/^var\(--/i.test(value) && !/^(inherit|initial|unset|revert)$/i.test(value))
        oneVoice.add(
          `font-family "${value}" breaks the one-voice rule; use var(--font) or var(--mono)`,
        );
      continue;
    }
    if (property === "font") {
      if (!/var\(--/.test(value) && !/^(inherit|initial|unset|revert)$/i.test(value)) {
        oneVoice.add(
          `font shorthand "${value}" breaks the one-voice rule; use var(--font) or var(--mono)`,
        );
        continue;
      }
      const size = fontShorthandSizePx(value);
      if (belowFloor(size))
        legibility.add(
          `font "${value}" falls below the ${MIN_FONT_SIZE_PX}px legibility floor (${(size ?? 0).toFixed(2)}px)`,
        );
      continue;
    }
    const size = fontSizePx(value);
    if (belowFloor(size))
      legibility.add(
        `font-size ${value} falls below the ${MIN_FONT_SIZE_PX}px legibility floor (${(size ?? 0).toFixed(2)}px)`,
      );
  }
  for (const match of html.matchAll(SVG_FONT_SIZE)) {
    const size = Number(match[1]);
    if (Number.isFinite(size) && size < MIN_FONT_SIZE_PX)
      legibility.add(
        `SVG font-size ${size} falls below the ${MIN_FONT_SIZE_PX}px legibility floor`,
      );
  }
  for (const message of oneVoice) problems.push({ rule: "design-system/one-voice", message });
  for (const message of legibility)
    problems.push({ rule: "design-system/legibility-floor", message });
};

const duplicateIdProblems = (html: string, problems: Array<DesignViolation>): void => {
  const markup = stripBlocks(
    stripBlocks(
      stripBlocks(html, /<script\b[^>]*>[\s\S]*?<\/script>/gi),
      /<svg\b[\s\S]*?<\/svg>/gi,
    ),
    /<style\b[^>]*>[\s\S]*?<\/style>/gi,
  );
  const seen = new Map<string, number>();
  for (const match of markup.matchAll(ID_ATTR)) {
    const id = match[1] ?? match[2] ?? match[3];
    if (id === undefined || id === "") continue;
    const count = (seen.get(id) ?? 0) + 1;
    seen.set(id, count);
    if (count === 2)
      problems.push({
        rule: "design-system/duplicate-id",
        message: `id "${id}" appears more than once in the document`,
      });
  }
};

const controlLabelProblems = (html: string, problems: Array<DesignViolation>): void => {
  const markup = stripBlocks(
    stripBlocks(html, /<script\b[^>]*>[\s\S]*?<\/script>/gi),
    /<svg\b[\s\S]*?<\/svg>/gi,
  );
  for (const match of markup.matchAll(CONTROL)) {
    const tag = (match[1] ?? "").toLowerCase();
    const attrs = match[2] ?? "";
    const inner = match[3] ?? "";
    if (tag === "a" && !/\bhref\s*=/i.test(attrs)) continue;
    if (/\b(aria-label|aria-labelledby|title)\s*=/i.test(attrs)) continue;
    const text = inner
      .replace(/<[^>]*>/g, " ")
      .replace(/&[a-zA-Z0-9#]+;/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (text === "")
      problems.push({
        rule: "design-system/control-label",
        message: `<${tag}> has no text, aria-label, or title for assistive technology`,
      });
  }
};

const rfcLinkProblems = (html: string, problems: Array<DesignViolation>): void => {
  for (const mention of unlinkedRfcReferences(html)) {
    const number = mention.replace(/\D/g, "");
    problems.push({
      rule: "canvas/rfc-link",
      message: `${mention} is referenced without a link to ${rfcUrl(number)}`,
    });
  }
};

export const designViolations = (html: string): ReadonlyArray<DesignViolation> => {
  const problems: Array<DesignViolation> = [];
  const styleText = documentProblems(html, problems);
  tokenBlockProblems(styleText, problems);
  const css = styleCss(html, styleText);
  rawColorProblems(css, problems);
  undefinedTokenProblems(html, problems);
  fontRuleProblems(css, html, problems);
  duplicateIdProblems(html, problems);
  controlLabelProblems(html, problems);
  rfcLinkProblems(html, problems);
  return problems;
};

const ADVISORY_RULES = new Set([
  "design-system/raw-color",
  "design-system/undefined-token",
  "design-system/one-voice",
  "design-system/legibility-floor",
  "design-system/duplicate-id",
  "design-system/control-label",
  "canvas/rfc-link",
]);

export const designAdvisories = (html: string): ReadonlyArray<string> =>
  designViolations(html)
    .filter((one) => ADVISORY_RULES.has(one.rule))
    .map((one) => `${one.rule}: ${one.message}`);

export const designProblem = (html: string): string | undefined => {
  const violations = designViolations(html);
  if (violations.length === 0) return undefined;
  const shown = violations.slice(0, 4).map((one) => `[${one.rule}] ${one.message}`);
  const rest =
    violations.length > shown.length ? ` (+${violations.length - shown.length} more)` : "";
  return `the page breaks the Spectre canvas design system: ${shown.join("; ")}${rest}`;
};
