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

export const designProblem = (html: string): string | undefined => {
  const violations = designViolations(html);
  if (violations.length === 0) return undefined;
  const shown = violations.slice(0, 4).map((one) => `[${one.rule}] ${one.message}`);
  const rest =
    violations.length > shown.length ? ` (+${violations.length - shown.length} more)` : "";
  return `the page breaks the Spectre canvas design system: ${shown.join("; ")}${rest}`;
};

export const MAP_KIT_PATH = "vendor/spectre-map.css";

const MAP_RULES = `.spectre-map {
  --map-block-pad-top: 16px;
  --map-block-pad-inline: 20px;
  --map-block-content-top: 58px;
  --map-block-pad-bottom: 24px;
  --map-block-gap: 40px;
  --map-sub-pad-top: 10px;
  --map-sub-pad-inline: 14px;
  --map-sub-content-top: 42px;
  --map-sub-pad-bottom: 22px;
  --map-node-pad-block: 10px;
  --map-node-pad-inline: 12px;
  --map-chip-pad-block: 3px;
  --map-chip-pad-inline: 9px;
  --map-wire-clearance: 20px;
  --map-channel: 60px;
  position: relative;
  border-radius: 16px;
  border: 1px solid var(--border);
  background-color: var(--bg);
  background-image: linear-gradient(color-mix(in srgb, var(--border) 22%, transparent) 1px, transparent 1px), linear-gradient(90deg, color-mix(in srgb, var(--border) 22%, transparent) 1px, transparent 1px);
  background-size: 28px 28px;
  overflow: hidden;
}
.tone-ui { --tone: var(--relates); }
.tone-agent { --tone: var(--feature); }
.tone-policy { --tone: var(--constraint); }
.tone-tool { --tone: var(--cortex); }
.tone-trace { --tone: var(--lesson); }
.tone-external { --tone: var(--shell); }
.tone-muted { --tone: var(--muted); }
.map-phases { display: grid; grid-template-columns: 1fr 1.1fr 1.2fr; gap: 18px; margin: 0 0 calc(var(--space) * 2); }
.map-phase { display: flex; align-items: center; gap: 10px; }
.map-phase::before, .map-phase::after { content: ""; flex: 1; height: 1px; background: color-mix(in srgb, var(--tone) 45%, var(--border)); }
.map-phase span { border: 1px solid color-mix(in srgb, var(--tone) 42%, var(--border)); border-radius: 999px; padding: 3px 12px; background: var(--bg); color: var(--tone); font: 600 var(--text-sm)/1.3 var(--mono); letter-spacing: 0.06em; text-transform: uppercase; white-space: nowrap; }
.map-block { position: absolute; z-index: 1; border-radius: 16px; border: 1.5px solid color-mix(in srgb, var(--tone) 30%, var(--border)); background: color-mix(in srgb, var(--tone) 4%, var(--surface)); }
.map-block.is-dashed { border-style: dashed; border-color: color-mix(in srgb, var(--tone) 45%, var(--border)); background: color-mix(in srgb, var(--tone) 3%, var(--surface)); }
.map-block-label { position: absolute; top: var(--map-block-pad-top); left: var(--map-block-pad-inline); font: 700 var(--text-sm)/1.3 var(--mono); letter-spacing: 0.07em; text-transform: uppercase; color: var(--tone); }
.map-subblock { position: absolute; z-index: 2; border-radius: 12px; border: 1px dashed color-mix(in srgb, var(--tone) 40%, var(--border)); background: color-mix(in srgb, var(--tone) 2%, transparent); }
.map-subblock-label { position: absolute; top: var(--map-sub-pad-top); left: var(--map-sub-pad-inline); font: 600 0.7rem/1.2 var(--mono); letter-spacing: 0.04em; color: color-mix(in srgb, var(--tone) 70%, var(--fg)); z-index: 1; }
.map-node { position: absolute; z-index: 4; display: flex; align-items: center; gap: 10px; padding: var(--map-node-pad-block) var(--map-node-pad-inline); border-radius: 11px; border: 1.5px solid color-mix(in srgb, var(--tone) 48%, var(--border)); background: color-mix(in srgb, var(--tone) 7%, var(--surface)); }
.map-node-icon { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; flex: none; color: var(--tone); }
.map-node-icon svg { width: 18px; height: 18px; display: block; }
.map-node-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.map-node-text strong { font: 650 0.9rem/1.25 var(--font); color: var(--fg); overflow-wrap: anywhere; }
.map-node-text small { font: 400 0.72rem/1.3 var(--font); color: var(--muted); overflow-wrap: anywhere; }
.map-wires { position: absolute; inset: 0; z-index: 3; width: 100%; height: 100%; pointer-events: none; }
.map-wire { fill: none; stroke: var(--tone); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.map-wire.is-muted { stroke: color-mix(in srgb, var(--muted) 55%, var(--border)); }
.map-wire.is-dashed { stroke-dasharray: 5 4; }
.map-edge { position: absolute; z-index: 5; transform: translate(-50%, -50%); padding: var(--map-chip-pad-block) var(--map-chip-pad-inline); border-radius: 999px; border: 1px solid color-mix(in srgb, var(--tone) 35%, var(--border)); background: var(--bg); color: var(--tone); font: 600 0.625rem/1.25 var(--mono); white-space: nowrap; }
.map-legend { margin-top: calc(var(--space) * 2); border: 1px solid var(--border); border-radius: 10px; background: var(--surface); padding: calc(var(--space) * 2) calc(var(--space) * 2.5); }
.map-legend h2 { margin: 0 0 var(--space); font: 700 var(--text-sm)/1.3 var(--mono); letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
.map-legend-items { display: flex; flex-wrap: wrap; gap: calc(var(--space) * 1.5) calc(var(--space) * 3); list-style: none; margin: 0; padding: 0; }
.map-legend-items li { display: inline-flex; align-items: center; gap: 8px; color: var(--muted); font: 500 var(--text-sm)/1.3 var(--font); }
.map-legend-swatch { width: 14px; height: 10px; border-radius: 3px; border: 1.5px solid color-mix(in srgb, var(--tone) 55%, var(--border)); background: color-mix(in srgb, var(--tone) 10%, var(--surface)); }`;

export const MAP_KIT_CSS = `${TOKEN_CSS}\n${MAP_RULES}\n`;

export const EXPLAINER_KIT_PATH = "vendor/spectre-explainer.css";

const EXPLAINER_RULES = `.spectre-explainer {
  --tone: var(--accent);
  display: flex;
  flex-direction: column;
  gap: 24px;
}
.spectre-explainer .kicker-mark { display: inline-block; width: 0.55rem; height: 0.55rem; border-radius: 999px; background: var(--accent); flex: none; }
.spectre-explainer .summary-label { display: flex; align-items: center; gap: var(--space); margin: 0 0 calc(var(--space) * 1.5); color: var(--accent); font: 700 var(--text-sm)/1.3 var(--mono); letter-spacing: 0.12em; text-transform: uppercase; }
.spectre-explainer .summary-text { margin: 0; font-size: 1.35rem; line-height: 1.5; }
.spectre-explainer .answer-lead { margin: 0 0 calc(var(--space) * 2.5); font-size: 1.55rem; line-height: 1.45; max-width: 95ch; }
.spectre-explainer .scope { margin: 0 0 calc(var(--space) * 3); }
.spectre-explainer .scope-text { margin: 0; color: var(--muted); font-size: var(--text-sm); line-height: 1.5; }
.spectre-explainer .block-section { margin: 0; }
.spectre-explainer .metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
.spectre-explainer .metric { --tone: var(--accent); display: flex; align-items: center; justify-content: center; padding: 14px 16px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); }
.spectre-explainer .metric-body { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; text-align: left; }
.spectre-explainer .metric-label { font: 600 0.68rem/1.2 var(--mono); letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
.spectre-explainer .metric-value { font: 650 1.35rem/1.15 var(--mono); color: var(--fg); }
.spectre-explainer .metric-delta { font: 600 0.72rem/1.25 var(--mono); color: var(--tone); }
.spectre-explainer .grid { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 18px; align-items: stretch; }
.spectre-explainer .panel { --tone: var(--accent); grid-column: span 12; min-width: 0; padding: 18px 20px; border: 1px solid var(--border); border-radius: 14px; background: var(--surface); }
.spectre-explainer .span-5 { grid-column: span 5; }
.spectre-explainer .span-7 { grid-column: span 7; }
.spectre-explainer .panel-head { display: flex; align-items: center; gap: 12px; padding-bottom: 12px; margin-bottom: 14px; border-bottom: 1px solid var(--border); }
.spectre-explainer .panel-index { font: 700 0.7rem/1.3 var(--mono); letter-spacing: 0.06em; color: var(--tone); border: 1px solid color-mix(in srgb, var(--tone) 38%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); border-radius: 6px; padding: 2px 7px; white-space: nowrap; }
.spectre-explainer .panel-title { flex: 1; min-width: 0; }
.spectre-explainer .panel-head h2 { margin: 0; font-size: 1.05rem; line-height: 1.3; }
.spectre-explainer .panel-info { position: relative; flex: none; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border: 1px solid var(--border); border-radius: 999px; background: var(--bg); color: var(--muted); font: 700 0.68rem/1 var(--mono); cursor: help; }
.spectre-explainer .panel-info:hover, .spectre-explainer .panel-info:focus-visible { border-color: var(--tone); color: var(--tone); outline: none; }
.spectre-explainer .panel-info::after { content: attr(data-tip); position: absolute; right: 0; top: calc(100% + 8px); z-index: 10; width: 240px; max-width: 70vw; padding: 8px 10px; border: 1px solid color-mix(in srgb, var(--tone) 36%, var(--border)); border-radius: 8px; background: var(--bg); color: var(--fg); font: 400 0.75rem/1.45 var(--font); letter-spacing: 0; text-transform: none; white-space: normal; opacity: 0; visibility: hidden; pointer-events: none; }
.spectre-explainer .panel-info:hover::after, .spectre-explainer .panel-info:focus-visible::after { opacity: 1; visibility: visible; }
.spectre-explainer .tone-neutral { --tone: var(--muted); }
.spectre-explainer .tone-warn { --tone: var(--cortex); }
.spectre-explainer .tone-bad { --tone: var(--constraint); }
.spectre-explainer .tone-good { --tone: var(--feature); }
.spectre-explainer .tone-measure { --tone: var(--decision); }
.spectre-explainer .tone-cause { --tone: var(--constraint); }
.spectre-explainer .tone-action { --tone: var(--feature); }
.spectre-explainer .tone-diff { --tone: var(--cortex); }
.spectre-explainer .tone-question { --tone: var(--gotcha); }
.spectre-explainer .tone-source { --tone: var(--lesson); }
.spectre-explainer .numbered-list { list-style: none; display: grid; gap: 0; margin: 0; padding: 0; }
.spectre-explainer .numbered-step { display: grid; grid-template-columns: 32px minmax(0, 1fr); gap: 12px; align-items: start; padding: 8px 0; position: relative; min-width: 0; }
.spectre-explainer .numbered-num { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 9px; border: 1px solid color-mix(in srgb, var(--tone) 45%, var(--border)); background: color-mix(in srgb, var(--tone) 10%, var(--surface)); color: var(--tone); font: 700 0.78rem/1 var(--mono); flex: none; }
.spectre-explainer .numbered-copy { min-width: 0; }
.spectre-explainer .numbered-title { display: block; font: 650 0.86rem/1.3 var(--font); color: var(--fg); }
.spectre-explainer .numbered-text { margin: 2px 0 0; color: var(--muted); font-size: 0.78rem; line-height: 1.5; }
.spectre-explainer .numbered-text code { padding: 1px 5px; border-radius: 4px; background: var(--surface-alt); font-size: 0.72rem; }
.spectre-explainer .numbered-step:not(:last-child)::before { content: ""; position: absolute; left: 15px; top: 38px; bottom: -8px; width: 2px; background: color-mix(in srgb, var(--tone) 35%, var(--border)); }
.spectre-explainer .checks { list-style: none; display: grid; gap: 10px; margin: 0; padding: 0; }
.spectre-explainer .checks li { display: grid; grid-template-columns: 24px minmax(0, 1fr); gap: 10px; }
.spectre-explainer .checks li::before { content: "✓"; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--tone) 42%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); color: var(--tone); font: 700 0.72rem/1 var(--mono); }
.spectre-explainer .checks strong { display: block; margin-bottom: 2px; font-size: 0.86rem; }
.spectre-explainer .checks p { margin: 0; color: var(--muted); font-size: 0.8rem; line-height: 1.5; }
.spectre-explainer .questions { list-style: none; display: grid; gap: 10px; margin: 0; padding: 0; }
.spectre-explainer .questions li { position: relative; padding-left: 34px; color: var(--muted); font-size: 0.82rem; line-height: 1.5; }
.spectre-explainer .questions li::before { content: "?"; position: absolute; left: 0; top: 0; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--tone) 42%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); color: var(--tone); font: 700 0.72rem/1 var(--mono); }
.spectre-explainer .chart { display: grid; gap: 12px; padding: 14px 16px; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); }
.spectre-explainer .bar-row { display: grid; grid-template-columns: 46px minmax(0, 1fr) auto; gap: 12px; align-items: center; }
.spectre-explainer .bar-label { font: 700 var(--text-sm)/1.2 var(--mono); color: var(--fg); }
.spectre-explainer .bar-track { display: grid; gap: 5px; }
.spectre-explainer .bar { height: 11px; border-radius: 999px; min-width: 4px; }
.spectre-explainer .bar-before { background: color-mix(in srgb, var(--muted) 38%, var(--border)); }
.spectre-explainer .bar-after { background: var(--tone); }
.spectre-explainer .bar-values { display: grid; gap: 3px; font: 500 0.72rem/1.1 var(--mono); color: var(--muted); text-align: right; white-space: nowrap; }
.spectre-explainer .chart-key { display: flex; gap: 16px; flex-wrap: wrap; margin: 4px 0 0; padding-top: 10px; border-top: 1px solid var(--border); color: var(--muted); font: 500 0.78rem/1.3 var(--font); }
.spectre-explainer .key-swatch { display: inline-block; width: 18px; height: 8px; border-radius: 999px; margin-right: 6px; vertical-align: middle; }
.spectre-explainer .key-before { background: color-mix(in srgb, var(--muted) 38%, var(--border)); }
.spectre-explainer .key-after { background: var(--tone); }
.spectre-explainer .cite { display: inline-block; margin-left: 4px; padding: 1px 6px; border: 1px solid var(--border); border-radius: 4px; background: var(--bg); color: var(--muted); font: 600 0.68rem/1.3 var(--mono); text-decoration: none; overflow-wrap: anywhere; }
.spectre-explainer a.cite:hover { border-color: var(--accent); color: var(--fg); }
.spectre-explainer .code-path { display: inline-block; margin-bottom: 10px; padding: 2px 7px; border: 1px solid var(--border); border-radius: 4px; background: var(--bg); color: var(--muted); font: 600 0.72rem/1.3 var(--mono); }
.spectre-explainer .diff { overflow-x: auto; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); font-family: var(--mono); font-size: 0.78rem; line-height: 1.55; }
.spectre-explainer .diff-line { display: grid; grid-template-columns: 44px 20px minmax(0, 1fr); gap: 6px; padding: 2px 10px; }
.spectre-explainer .diff-line .ln { color: var(--muted); text-align: right; user-select: none; }
.spectre-explainer .diff-line .mark { color: var(--muted); text-align: center; }
.spectre-explainer .diff-line code { padding: 0; background: none; color: inherit; font: inherit; white-space: pre-wrap; overflow-wrap: anywhere; }
.spectre-explainer .diff-line.add { background: var(--add-bg); color: var(--add-fg); }
.spectre-explainer .diff-line.del { background: var(--del-bg); color: var(--del-fg); }
@media (max-width: 980px) {
  .spectre-explainer .metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .spectre-explainer .span-5, .spectre-explainer .span-7 { grid-column: span 12; }
}`;

export const EXPLAINER_KIT_CSS = `${TOKEN_CSS}\n${EXPLAINER_RULES}\n`;

export const COMPARISON_KIT_PATH = "vendor/spectre-comparison.css";

const COMPARISON_RULES = `main { max-width: 1320px; }
.page-header .header-inner, .page-footer { max-width: 1320px; }
.spectre-comparison {
  --tone: var(--accent);
  display: flex;
  flex-direction: column;
  gap: 24px;
}
.spectre-comparison .kicker-mark { display: inline-block; width: 0.55rem; height: 0.55rem; border-radius: 999px; background: var(--accent); flex: none; }
.spectre-comparison .summary-label { display: flex; align-items: center; gap: var(--space); margin: 0 0 calc(var(--space) * 1.5); color: var(--accent); font: 700 var(--text-sm)/1.3 var(--mono); letter-spacing: 0.12em; text-transform: uppercase; }
.spectre-comparison .answer-lead { margin: 0 0 calc(var(--space) * 2.5); font-size: 1.55rem; line-height: 1.45; max-width: 95ch; }
.spectre-comparison .decision-meta { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px 20px; padding-top: 14px; border-top: 1px solid var(--border); }
.spectre-comparison .meta-item { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.spectre-comparison .meta-key { color: var(--muted); font: 700 0.68rem/1.2 var(--mono); letter-spacing: 0.06em; text-transform: uppercase; }
.spectre-comparison .meta-value { color: var(--fg); font-size: 0.86rem; line-height: 1.4; overflow-wrap: anywhere; }
.spectre-comparison .options { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; align-items: stretch; }
.spectre-comparison .option-card { --tone: var(--accent); display: grid; grid-template-rows: auto auto auto 1fr auto; gap: 12px; padding: 16px 18px; border: 1px solid color-mix(in srgb, var(--tone) 38%, var(--border)); border-radius: 14px; background: var(--surface); }
.spectre-comparison .option-card > * { min-width: 0; }
.spectre-comparison .option-head { display: flex; flex-direction: column; gap: 10px; padding-bottom: 12px; margin-bottom: 2px; border-bottom: 1px solid var(--border); }
.spectre-comparison .option-kicker { display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%; }
.spectre-comparison .option-index { font: 700 0.68rem/1.2 var(--mono); letter-spacing: 0.06em; text-transform: uppercase; color: var(--tone); border: 1px solid color-mix(in srgb, var(--tone) 38%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); border-radius: 6px; padding: 2px 7px; white-space: nowrap; }
.spectre-comparison .option-head h2 { margin: 0; font-size: 1.3rem; line-height: 1.25; }
.spectre-comparison .option-badge { padding: 2px 8px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--tone) 42%, var(--border)); background: color-mix(in srgb, var(--tone) 10%, var(--surface)); color: var(--tone); font: 700 0.68rem/1.2 var(--mono); white-space: nowrap; }
.spectre-comparison .option-summary { margin: 0; color: var(--muted); font-size: 0.82rem; line-height: 1.5; }
.spectre-comparison .stat-row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; padding: 10px 0; border-top: 1px solid var(--border); border-bottom: 1px solid var(--border); }
.spectre-comparison .stat-cell { display: grid; gap: 5px; justify-items: start; min-width: 0; }
.spectre-comparison .stat-label { color: var(--muted); font: 600 0.66rem/1.2 var(--mono); letter-spacing: 0.05em; text-transform: uppercase; }
.spectre-comparison .level-bars { display: inline-flex; flex: none; gap: 3px; }
.spectre-comparison .level-bars span { width: 9px; height: 9px; border-radius: 2px; border: 1px solid var(--border); background: transparent; }
.spectre-comparison .level-bars span.is-on { background: var(--tone); border-color: var(--tone); }
.spectre-comparison .pros-cons { list-style: none; display: grid; gap: 6px; margin: 0; padding: 0; }
.spectre-comparison .pros-cons li { display: grid; grid-template-columns: 18px minmax(0, 1fr); gap: 8px; font-size: 0.78rem; line-height: 1.45; }
.spectre-comparison .pc-mark { font: 700 0.75rem/1.4 var(--mono); text-align: center; }
.spectre-comparison .pro .pc-mark { color: var(--feature); }
.spectre-comparison .con .pc-mark { color: var(--constraint); }
.spectre-comparison .option-footer { display: grid; gap: 4px; padding-top: 12px; border-top: 1px solid var(--border); }
.spectre-comparison .option-footer p { margin: 0; color: var(--muted); font-size: 0.78rem; line-height: 1.5; }
.spectre-comparison .option-footer strong { color: var(--fg); }
.spectre-comparison .grid { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 18px; align-items: stretch; }
.spectre-comparison .panel { --tone: var(--accent); grid-column: span 12; min-width: 0; padding: 18px 20px; border: 1px solid var(--border); border-radius: 14px; background: var(--surface); }
.spectre-comparison .span-7 { grid-column: span 7; }
.spectre-comparison .span-5 { grid-column: span 5; }
.spectre-comparison .panel-head { display: flex; align-items: center; gap: 12px; padding-bottom: 12px; margin-bottom: 14px; border-bottom: 1px solid var(--border); }
.spectre-comparison .panel-index { font: 700 0.7rem/1.3 var(--mono); letter-spacing: 0.06em; color: var(--tone); border: 1px solid color-mix(in srgb, var(--tone) 38%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); border-radius: 6px; padding: 2px 7px; white-space: nowrap; }
.spectre-comparison .panel-title { flex: 1; min-width: 0; }
.spectre-comparison .panel-head h2 { margin: 0; font-size: 1.05rem; line-height: 1.3; }
.spectre-comparison .panel-info { position: relative; flex: none; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border: 1px solid var(--border); border-radius: 999px; background: var(--bg); color: var(--muted); font: 700 0.68rem/1 var(--mono); cursor: help; }
.spectre-comparison .panel-info:hover, .spectre-comparison .panel-info:focus-visible { border-color: var(--tone); color: var(--tone); outline: none; }
.spectre-comparison .panel-info::after { content: attr(data-tip); position: absolute; right: 0; top: calc(100% + 8px); z-index: 10; width: 240px; max-width: 70vw; padding: 8px 10px; border: 1px solid color-mix(in srgb, var(--tone) 36%, var(--border)); border-radius: 8px; background: var(--bg); color: var(--fg); font: 400 0.75rem/1.45 var(--font); letter-spacing: 0; text-transform: none; white-space: normal; opacity: 0; visibility: hidden; pointer-events: none; }
.spectre-comparison .panel-info:hover::after, .spectre-comparison .panel-info:focus-visible::after { opacity: 1; visibility: visible; }
.spectre-comparison .tone-neutral { --tone: var(--muted); }
.spectre-comparison .tone-warn { --tone: var(--cortex); }
.spectre-comparison .tone-bad { --tone: var(--constraint); }
.spectre-comparison .tone-good { --tone: var(--feature); }
.spectre-comparison .tone-measure { --tone: var(--decision); }
.spectre-comparison .tone-cause { --tone: var(--constraint); }
.spectre-comparison .tone-action { --tone: var(--feature); }
.spectre-comparison .tone-diff { --tone: var(--cortex); }
.spectre-comparison .tone-question { --tone: var(--gotcha); }
.spectre-comparison .tone-source { --tone: var(--lesson); }
.spectre-comparison .matrix-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); }
.spectre-comparison table.matrix { border-collapse: collapse; table-layout: fixed; width: 100%; min-width: 620px; font-size: 0.78rem; }
.spectre-comparison table.matrix col.col-criterion { width: 22%; }
.spectre-comparison table.matrix col.col-option { width: 26%; }
.spectre-comparison table.matrix th, .spectre-comparison table.matrix td { text-align: left; padding: 10px 12px; border-bottom: 1px solid var(--border); vertical-align: top; }
.spectre-comparison table.matrix thead th { background: var(--surface); color: var(--muted); font: 700 0.68rem/1.3 var(--mono); letter-spacing: 0.05em; text-transform: uppercase; }
.spectre-comparison table.matrix tbody tr:last-child td { border-bottom: 0; }
.spectre-comparison table.matrix td.criterion { color: var(--fg); font-weight: 600; white-space: normal; }
.spectre-comparison .matrix .fact { display: block; color: var(--fg); font-weight: 600; line-height: 1.35; }
.spectre-comparison .matrix .effort { display: inline-flex; align-items: center; }
.spectre-comparison .matrix .level-bars { flex: none; gap: 2px; }
.spectre-comparison .matrix .level-bars span { width: 7px; height: 7px; border-radius: 2px; border: 1px solid var(--border); background: transparent; }
.spectre-comparison .matrix .level-bars span.is-on { background: var(--tone); border-color: var(--tone); }
.spectre-comparison .matrix .note { display: block; margin-top: 4px; color: var(--muted); line-height: 1.4; }
.spectre-comparison .numbered-list { list-style: none; display: grid; gap: 0; margin: 0; padding: 0; }
.spectre-comparison .numbered-step { display: grid; grid-template-columns: 32px minmax(0, 1fr); gap: 12px; align-items: start; padding: 8px 0; position: relative; min-width: 0; }
.spectre-comparison .numbered-num { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 9px; border: 1px solid color-mix(in srgb, var(--tone) 45%, var(--border)); background: color-mix(in srgb, var(--tone) 10%, var(--surface)); color: var(--tone); font: 700 0.78rem/1 var(--mono); flex: none; }
.spectre-comparison .numbered-copy { min-width: 0; }
.spectre-comparison .numbered-title { display: block; font: 650 0.86rem/1.3 var(--font); color: var(--fg); }
.spectre-comparison .numbered-text { margin: 2px 0 0; color: var(--muted); font-size: 0.78rem; line-height: 1.5; }
.spectre-comparison .numbered-text code { padding: 1px 5px; border-radius: 4px; background: var(--surface-alt); font-size: 0.72rem; }
.spectre-comparison .numbered-step:not(:last-child)::before { content: ""; position: absolute; left: 15px; top: 38px; bottom: -8px; width: 2px; background: color-mix(in srgb, var(--tone) 35%, var(--border)); }
.spectre-comparison .checks { list-style: none; display: grid; gap: 10px; margin: 0; padding: 0; }
.spectre-comparison .checks li { display: grid; grid-template-columns: 24px minmax(0, 1fr); gap: 10px; }
.spectre-comparison .checks li::before { content: "✓"; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--tone) 42%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); color: var(--tone); font: 700 0.72rem/1 var(--mono); }
.spectre-comparison .checks strong { display: block; margin-bottom: 2px; font-size: 0.86rem; }
.spectre-comparison .checks p { margin: 0; color: var(--muted); font-size: 0.8rem; line-height: 1.5; }
.spectre-comparison .cite { display: inline-block; margin-left: 4px; padding: 1px 6px; border: 1px solid var(--border); border-radius: 4px; background: var(--bg); color: var(--muted); font: 600 0.68rem/1.3 var(--mono); text-decoration: none; overflow-wrap: anywhere; }
.spectre-comparison a.cite:hover { border-color: var(--accent); color: var(--fg); }
@media (max-width: 980px) {
  .spectre-comparison .options { grid-template-columns: 1fr; }
  .spectre-comparison .decision-meta { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .spectre-comparison .span-7, .spectre-comparison .span-5 { grid-column: span 12; }
}`;

export const COMPARISON_KIT_CSS = `${TOKEN_CSS}\n${COMPARISON_RULES}\n`;

export const PR_STORY_KIT_PATH = "vendor/spectre-pr-story.css";

const PR_STORY_RULES = `main { max-width: 1320px; }
.page-header .header-inner, .page-footer { max-width: 1320px; }
.spectre-pr-story {
  --tone: var(--accent);
  display: flex;
  flex-direction: column;
  gap: 24px;
}
.spectre-pr-story .kicker-mark { display: inline-block; width: 0.55rem; height: 0.55rem; border-radius: 999px; background: var(--accent); flex: none; }
.spectre-pr-story .summary-label { display: flex; align-items: center; gap: var(--space); margin: 0 0 calc(var(--space) * 1.5); color: var(--accent); font: 700 var(--text-sm)/1.3 var(--mono); letter-spacing: 0.12em; text-transform: uppercase; }
.spectre-pr-story .answer-lead { margin: 0 0 calc(var(--space) * 2.5); font-size: 1.55rem; line-height: 1.45; max-width: 95ch; }
.spectre-pr-story .decision-meta { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px 20px; padding-top: 14px; border-top: 1px solid var(--border); }
.spectre-pr-story .meta-item { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.spectre-pr-story .meta-key { color: var(--muted); font: 700 0.68rem/1.2 var(--mono); letter-spacing: 0.06em; text-transform: uppercase; }
.spectre-pr-story .meta-value { color: var(--fg); font-size: 0.86rem; line-height: 1.4; overflow-wrap: anywhere; }
.spectre-pr-story .meta-value code { padding: 1px 5px; border-radius: 4px; background: var(--surface-alt); font-size: 0.76rem; }
.spectre-pr-story .grid { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 18px; align-items: stretch; }
.spectre-pr-story .panel { --tone: var(--accent); grid-column: span 12; min-width: 0; padding: 18px 20px; border: 1px solid var(--border); border-radius: 14px; background: var(--surface); }
.spectre-pr-story .span-7 { grid-column: span 7; }
.spectre-pr-story .span-5 { grid-column: span 5; }
.spectre-pr-story .panel-head { display: flex; align-items: center; gap: 12px; padding-bottom: 12px; margin-bottom: 14px; border-bottom: 1px solid var(--border); }
.spectre-pr-story .panel-index { font: 700 0.7rem/1.3 var(--mono); letter-spacing: 0.06em; color: var(--tone); border: 1px solid color-mix(in srgb, var(--tone) 38%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); border-radius: 6px; padding: 2px 7px; white-space: nowrap; }
.spectre-pr-story .panel-title { flex: 1; min-width: 0; }
.spectre-pr-story .panel-head h2 { margin: 0; font-size: 1.05rem; line-height: 1.3; }
.spectre-pr-story .panel-info { position: relative; flex: none; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border: 1px solid var(--border); border-radius: 999px; background: var(--bg); color: var(--muted); font: 700 0.68rem/1 var(--mono); cursor: help; }
.spectre-pr-story .panel-info:hover, .spectre-pr-story .panel-info:focus-visible { border-color: var(--tone); color: var(--tone); outline: none; }
.spectre-pr-story .panel-info::after { content: attr(data-tip); position: absolute; right: 0; top: calc(100% + 8px); z-index: 10; width: 240px; max-width: 70vw; padding: 8px 10px; border: 1px solid color-mix(in srgb, var(--tone) 36%, var(--border)); border-radius: 8px; background: var(--bg); color: var(--fg); font: 400 0.75rem/1.45 var(--font); letter-spacing: 0; text-transform: none; white-space: normal; opacity: 0; visibility: hidden; pointer-events: none; }
.spectre-pr-story .panel-info:hover::after, .spectre-pr-story .panel-info:focus-visible::after { opacity: 1; visibility: visible; }
.spectre-pr-story .tone-neutral { --tone: var(--muted); }
.spectre-pr-story .tone-warn { --tone: var(--cortex); }
.spectre-pr-story .tone-bad { --tone: var(--constraint); }
.spectre-pr-story .tone-good { --tone: var(--feature); }
.spectre-pr-story .tone-measure { --tone: var(--decision); }
.spectre-pr-story .tone-cause { --tone: var(--constraint); }
.spectre-pr-story .tone-action { --tone: var(--feature); }
.spectre-pr-story .tone-diff { --tone: var(--cortex); }
.spectre-pr-story .tone-question { --tone: var(--gotcha); }
.spectre-pr-story .tone-source { --tone: var(--lesson); }
.spectre-pr-story .story-list { list-style: none; display: grid; gap: 0; margin: 0; padding: 0; }
.spectre-pr-story .story-step { display: grid; grid-template-columns: 32px minmax(0, 0.9fr) minmax(0, 1.1fr); gap: 16px; align-items: start; padding: 14px 0; position: relative; min-width: 0; }
.spectre-pr-story .story-num { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 9px; border: 1px solid color-mix(in srgb, var(--tone) 45%, var(--border)); background: color-mix(in srgb, var(--tone) 10%, var(--surface)); color: var(--tone); font: 700 0.78rem/1 var(--mono); flex: none; }
.spectre-pr-story .story-step:not(:last-child)::before { content: ""; position: absolute; left: 15px; top: 46px; bottom: -14px; width: 2px; background: color-mix(in srgb, var(--tone) 35%, var(--border)); }
.spectre-pr-story .story-copy { min-width: 0; }
.spectre-pr-story .story-title { display: block; font: 650 0.9rem/1.3 var(--font); color: var(--fg); }
.spectre-pr-story .story-text { margin: 4px 0 8px; color: var(--muted); font-size: 0.8rem; line-height: 1.5; }
.spectre-pr-story .story-chips { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.spectre-pr-story .code-chip { display: inline-block; padding: 2px 7px; border: 1px solid var(--border); border-radius: 4px; background: var(--bg); color: var(--muted); font: 600 0.7rem/1.35 var(--mono); overflow-wrap: anywhere; }
.spectre-pr-story .story-evidence { min-width: 0; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); overflow: hidden; }
.spectre-pr-story .snippet-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 10px; border-bottom: 1px solid var(--border); background: var(--surface); font: 600 0.68rem/1.3 var(--mono); color: var(--muted); }
.spectre-pr-story .snippet-file { min-width: 0; overflow-wrap: anywhere; }
.spectre-pr-story .snippet-lines, .spectre-pr-story .annot-source-head > span { flex: none; padding: 1px 6px; border-radius: 999px; border: 1px solid var(--border); background: var(--bg); color: var(--muted); font: 700 0.64rem/1.3 var(--mono); letter-spacing: 0.04em; text-transform: uppercase; }
.spectre-pr-story .snippet-lines.is-new, .spectre-pr-story .annot-source-head > span.is-new, .spectre-pr-story .snippet-lines.is-pass { color: var(--feature); border-color: color-mix(in srgb, var(--feature) 40%, var(--border)); background: color-mix(in srgb, var(--feature) 10%, var(--surface)); }
.spectre-pr-story .snippet-lines.is-modified, .spectre-pr-story .annot-source-head > span.is-modified { color: var(--decision); border-color: color-mix(in srgb, var(--decision) 40%, var(--border)); background: color-mix(in srgb, var(--decision) 10%, var(--surface)); }
.spectre-pr-story pre.snippet { margin: 0; padding: 10px 12px; overflow-x: auto; border-radius: 0; background: none; font: 500 0.74rem/1.55 var(--mono); color: var(--fg); }
.spectre-pr-story pre.snippet code { padding: 0; background: none; font: inherit; }
.spectre-pr-story .diff { overflow-x: auto; background: var(--bg); font-family: var(--mono); font-size: 0.74rem; line-height: 1.55; }
.spectre-pr-story .diff-line { display: grid; grid-template-columns: 30px 16px minmax(0, 1fr); gap: 6px; padding: 1px 10px; }
.spectre-pr-story .diff-line .ln { color: var(--muted); text-align: right; user-select: none; }
.spectre-pr-story .diff-line .mark { color: var(--muted); text-align: center; }
.spectre-pr-story .diff-line code { padding: 0; background: none; color: inherit; font: inherit; white-space: pre-wrap; overflow-wrap: anywhere; }
.spectre-pr-story .diff-line.add { background: var(--add-bg); color: var(--add-fg); }
.spectre-pr-story .diff-line.del { background: var(--del-bg); color: var(--del-fg); }
.spectre-pr-story .trace-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 10px; border-bottom: 1px solid var(--border); background: var(--surface); font: 600 0.68rem/1.3 var(--mono); color: var(--muted); }
.spectre-pr-story .trace { display: grid; gap: 5px; padding: 10px 12px; }
.spectre-pr-story .trace-row { display: grid; grid-template-columns: minmax(86px, 0.8fr) minmax(0, 2fr) 56px; gap: 8px; align-items: center; min-width: 0; }
.spectre-pr-story .trace-name { color: var(--muted); font: 600 0.68rem/1.3 var(--mono); overflow-wrap: anywhere; }
.spectre-pr-story .trace-1 .trace-name { color: var(--fg); }
.spectre-pr-story .trace-track { position: relative; height: 10px; border-radius: 999px; background: var(--surface-alt); overflow: hidden; }
.spectre-pr-story .trace-bar { position: absolute; top: 0; bottom: 0; border-radius: 999px; background: var(--tone); }
.spectre-pr-story .trace-bar.is-root { background: color-mix(in srgb, var(--tone) 45%, var(--border)); }
.spectre-pr-story .trace-bar.is-wait { background: color-mix(in srgb, var(--tone) 30%, var(--border)); }
.spectre-pr-story .trace-bar.is-blocked { background: var(--constraint); }
.spectre-pr-story .trace-1 .trace-bar { left: 0; width: 100%; }
.spectre-pr-story .trace-2 .trace-bar { left: 0; width: 33%; }
.spectre-pr-story .trace-3 .trace-bar { left: 33%; width: 25%; }
.spectre-pr-story .trace-4 .trace-bar { left: 58%; width: 33%; }
.spectre-pr-story .trace-5 .trace-bar { left: 91%; width: 9%; }
.spectre-pr-story .trace-ms { color: var(--muted); font: 600 0.66rem/1.3 var(--mono); text-align: right; white-space: nowrap; }
.spectre-pr-story .trace-5 .trace-ms { color: var(--constraint); }
.spectre-pr-story .trace-note { margin: 0; padding: 0 12px 12px; color: var(--muted); font-size: 0.75rem; line-height: 1.4; }
.spectre-pr-story .test-lines { list-style: none; display: grid; gap: 6px; margin: 0; padding: 10px 12px; font: 500 0.75rem/1.45 var(--mono); }
.spectre-pr-story .test-lines li { display: grid; grid-template-columns: 16px minmax(0, 1fr); gap: 6px; }
.spectre-pr-story .test-mark { color: var(--feature); font-weight: 700; }
.spectre-pr-story .checks { list-style: none; display: grid; gap: 10px; margin: 0; padding: 0; }
.spectre-pr-story .checks li { display: grid; grid-template-columns: 24px minmax(0, 1fr); gap: 10px; }
.spectre-pr-story .checks li::before { content: "✓"; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--tone) 42%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); color: var(--tone); font: 700 0.72rem/1 var(--mono); }
.spectre-pr-story .checks strong { display: block; margin-bottom: 2px; font-size: 0.86rem; }
.spectre-pr-story .checks p { margin: 0; color: var(--muted); font-size: 0.8rem; line-height: 1.5; }
.spectre-pr-story .checks code { padding: 1px 5px; border-radius: 4px; background: var(--surface-alt); font-size: 0.72rem; }
.spectre-pr-story .check-facts { display: grid; gap: 4px; margin: 6px 0 0; }
.spectre-pr-story .check-facts div { display: grid; grid-template-columns: 62px minmax(0, 1fr); gap: 8px; align-items: baseline; min-width: 0; }
.spectre-pr-story .check-facts dt { color: var(--muted); font: 700 0.64rem/1.4 var(--mono); letter-spacing: 0.05em; text-transform: uppercase; }
.spectre-pr-story .check-facts dd { margin: 0; color: var(--muted); font-size: 0.78rem; line-height: 1.5; min-width: 0; }
.spectre-pr-story .check-facts dd .cite { margin-left: 0; }
.spectre-pr-story .cmd-code { display: inline-block; max-width: 100%; padding: 1px 5px; border-radius: 4px; background: var(--surface-alt); font: 500 0.72rem/1.5 var(--mono); overflow-wrap: anywhere; white-space: normal; }
.spectre-pr-story .command-row { margin-top: 4px; }
.spectre-pr-story .commit-link { overflow-wrap: anywhere; }
.spectre-pr-story .annot-sources { display: grid; grid-template-columns: 1fr; gap: 14px; align-items: start; }
.spectre-pr-story .annot-source { overflow: hidden; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); min-width: 0; }
.spectre-pr-story .annot-source-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 10px; border-bottom: 1px solid var(--border); background: var(--surface); color: var(--muted); font: 600 0.68rem/1.3 var(--mono); }
.spectre-pr-story .annot-source-head .code-chip { padding: 0; border: 0; background: none; font-size: 0.68rem; }
.spectre-pr-story .annot-diff { background: var(--bg); font-family: var(--mono); font-size: 0.72rem; line-height: 1.5; }
.spectre-pr-story .annot-line { display: grid; grid-template-columns: 28px 14px minmax(0, 1fr); gap: 6px; padding: 1px 10px; color: var(--fg); }
.spectre-pr-story .annot-line .ln { color: var(--muted); text-align: right; user-select: none; }
.spectre-pr-story .annot-line .mark { color: var(--muted); text-align: center; }
.spectre-pr-story .annot-line code { padding: 0; background: none; color: inherit; font: inherit; white-space: pre-wrap; overflow-wrap: anywhere; }
.spectre-pr-story .annot-line.is-add { background: var(--add-bg); color: var(--add-fg); }
.spectre-pr-story .annot-line.is-del { background: var(--del-bg); color: var(--del-fg); }
.spectre-pr-story .annot-note { display: flex; align-items: baseline; gap: 8px; padding: 7px 10px 8px 36px; border-left: 3px solid var(--tone); background: color-mix(in srgb, var(--tone) 6%, var(--bg)); font-family: var(--font); }
.spectre-pr-story .note-q { flex: none; color: var(--tone); font: 700 0.64rem/1.4 var(--mono); letter-spacing: 0.05em; }
.spectre-pr-story .annot-note p { margin: 0; color: var(--muted); font-size: 0.78rem; line-height: 1.45; }
.spectre-pr-story .numbered-list { list-style: none; display: grid; gap: 0; margin: 0; padding: 0; }
.spectre-pr-story .numbered-step { display: grid; grid-template-columns: 32px minmax(0, 1fr); gap: 12px; align-items: start; padding: 8px 0; position: relative; min-width: 0; }
.spectre-pr-story .numbered-num { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 9px; border: 1px solid color-mix(in srgb, var(--tone) 45%, var(--border)); background: color-mix(in srgb, var(--tone) 10%, var(--surface)); color: var(--tone); font: 700 0.78rem/1 var(--mono); flex: none; }
.spectre-pr-story .numbered-copy { min-width: 0; }
.spectre-pr-story .numbered-title { display: block; font: 650 0.86rem/1.3 var(--font); color: var(--fg); }
.spectre-pr-story .numbered-text { margin: 2px 0 0; color: var(--muted); font-size: 0.78rem; line-height: 1.5; }
.spectre-pr-story .numbered-text code { padding: 1px 5px; border-radius: 4px; background: var(--surface-alt); font-size: 0.72rem; }
.spectre-pr-story .numbered-step:not(:last-child)::before { content: ""; position: absolute; left: 15px; top: 38px; bottom: -8px; width: 2px; background: color-mix(in srgb, var(--tone) 35%, var(--border)); }
.spectre-pr-story .cite { display: inline-block; margin-left: 4px; padding: 1px 6px; border: 1px solid var(--border); border-radius: 4px; background: var(--bg); color: var(--muted); font: 600 0.68rem/1.3 var(--mono); text-decoration: none; overflow-wrap: anywhere; }
.spectre-pr-story a.cite:hover { border-color: var(--accent); color: var(--fg); }
@media (max-width: 980px) {
  .spectre-pr-story .span-7, .spectre-pr-story .span-5 { grid-column: span 12; }
  .spectre-pr-story .decision-meta { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .spectre-pr-story .story-step { grid-template-columns: 32px minmax(0, 1fr); }
  .spectre-pr-story .story-evidence { grid-column: 2; }
}`;

export const PR_STORY_KIT_CSS = `${TOKEN_CSS}\n${PR_STORY_RULES}\n`;

export const PLAN_KIT_PATH = "vendor/spectre-plan.css";

const PLAN_RULES = `
main { max-width: 1320px; }
.page-header .header-inner, .page-footer { max-width: 1320px; }
.spectre-plan { --tone: var(--accent); display: flex; flex-direction: column; gap: 24px; }
.spectre-plan .kicker-mark { display: inline-block; width: 0.55rem; height: 0.55rem; border-radius: 999px; background: var(--accent); flex: none; }
.spectre-plan .summary-label { display: flex; align-items: center; gap: var(--space); margin: 0 0 calc(var(--space) * 1.5); color: var(--accent); font: 700 var(--text-sm)/1.3 var(--mono); letter-spacing: 0.12em; text-transform: uppercase; }
.spectre-plan .answer-lead { margin: 0 0 calc(var(--space) * 2.5); font-size: 1.55rem; line-height: 1.45; max-width: 95ch; }
.spectre-plan .decision-meta { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px 20px; padding-top: 14px; border-top: 1px solid var(--border); }
.spectre-plan .meta-item { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.spectre-plan .meta-key { color: var(--muted); font: 700 0.68rem/1.2 var(--mono); letter-spacing: 0.06em; text-transform: uppercase; }
.spectre-plan .meta-value { color: var(--fg); font-size: 0.86rem; line-height: 1.4; overflow-wrap: anywhere; }
.spectre-plan .tone-good { --tone: var(--feature); }
.spectre-plan .tone-measure { --tone: var(--decision); }
.spectre-plan .tone-question { --tone: var(--gotcha); }
.spectre-plan .tone-source { --tone: var(--lesson); }
.spectre-plan .tone-action { --tone: var(--feature); }
.spectre-plan .grid { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 18px; align-items: stretch; }
.spectre-plan .panel { grid-column: span 12; min-width: 0; padding: 18px 20px; border: 1px solid var(--border); border-radius: 14px; background: var(--surface); }
.spectre-plan .span-7 { grid-column: span 7; }
.spectre-plan .span-5 { grid-column: span 5; }
.spectre-plan .panel-head { display: flex; align-items: center; gap: 12px; padding-bottom: 12px; margin-bottom: 14px; border-bottom: 1px solid var(--border); }
.spectre-plan .panel-index { font: 700 0.7rem/1.3 var(--mono); letter-spacing: 0.06em; color: var(--tone); border: 1px solid color-mix(in srgb, var(--tone) 38%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); border-radius: 6px; padding: 2px 7px; white-space: nowrap; }
.spectre-plan .panel-title { flex: 1; min-width: 0; }
.spectre-plan .panel-head h2 { margin: 0; font-size: 1.05rem; line-height: 1.3; }
.spectre-plan .panel-info { position: relative; flex: none; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border: 1px solid var(--border); border-radius: 999px; background: var(--bg); color: var(--muted); font: 700 0.68rem/1 var(--mono); cursor: help; }
.spectre-plan .panel-info:hover, .spectre-plan .panel-info:focus-visible { border-color: var(--tone); color: var(--tone); outline: none; }
.spectre-plan .panel-info::after { content: attr(data-tip); position: absolute; right: 0; top: calc(100% + 8px); z-index: 10; width: 240px; max-width: 70vw; padding: 8px 10px; border: 1px solid color-mix(in srgb, var(--tone) 36%, var(--border)); border-radius: 8px; background: var(--bg); color: var(--fg); font: 400 0.75rem/1.45 var(--font); letter-spacing: 0; text-transform: none; white-space: normal; opacity: 0; visibility: hidden; pointer-events: none; }
.spectre-plan .panel-info:hover::after, .spectre-plan .panel-info:focus-visible::after { opacity: 1; visibility: visible; }
.spectre-plan .gantt { display: grid; gap: 6px; }
.spectre-plan .gantt-head, .spectre-plan .gantt-row { display: grid; grid-template-columns: 170px repeat(5, minmax(0, 1fr)); gap: 6px; align-items: center; min-width: 0; }
.spectre-plan .gantt-head { padding: 0 0 6px; color: var(--muted); font: 700 0.66rem/1.3 var(--mono); letter-spacing: 0.05em; text-transform: uppercase; }
.spectre-plan .gantt-head span:not(.gantt-label) { text-align: center; padding: 4px 0; border: 1px solid var(--border); border-radius: 6px; background: var(--bg); }
.spectre-plan .gantt-label { color: var(--muted); font: 700 0.68rem/1.3 var(--mono); letter-spacing: 0.04em; text-transform: uppercase; }
.spectre-plan .gantt-row { padding: 4px 0; }
.spectre-plan .gantt-slot { min-width: 0; }
.spectre-plan .gantt-p1 .gantt-bar { --bar-tone: var(--decision); }
.spectre-plan .gantt-p2 .gantt-bar { --bar-tone: var(--feature); }
.spectre-plan .gantt-p3 .gantt-bar { --bar-tone: var(--lesson); }
.spectre-plan .gantt-p1 .gantt-slot { grid-column: 2 / span 2; }
.spectre-plan .gantt-p2 .gantt-slot { grid-column: 3 / span 2; }
.spectre-plan .gantt-p3 .gantt-slot { grid-column: 5 / span 2; }
.spectre-plan .gantt-row { grid-column: 1 / -1; }
.spectre-plan .gantt-row > .gantt-label { grid-column: 1; }
.spectre-plan .gantt-row > .gantt-slot { grid-column: 2 / span 2; }
.spectre-plan .gantt-row.gantt-p2 > .gantt-slot { grid-column: 3 / span 2; }
.spectre-plan .gantt-row.gantt-p3 > .gantt-slot { grid-column: 5 / span 2; }
.spectre-plan .gantt-bar { display: flex; align-items: center; gap: 8px; min-width: 0; padding: 7px 10px; border: 1px solid color-mix(in srgb, var(--bar-tone) 42%, var(--border)); border-radius: 8px; background: color-mix(in srgb, var(--bar-tone) 10%, var(--surface)); color: var(--fg); font: 600 0.72rem/1.35 var(--mono); overflow-wrap: anywhere; }
.spectre-plan .gantt-bar::before { content: ""; flex: none; width: 7px; height: 7px; border-radius: 999px; background: var(--bar-tone); }
.spectre-plan .gantt-gates { grid-column: 2 / -1; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px; }
.spectre-plan .gantt-gate { display: inline-flex; align-items: center; justify-content: center; padding: 4px 8px; border: 1px dashed color-mix(in srgb, var(--decision) 45%, var(--border)); border-radius: 8px; background: color-mix(in srgb, var(--decision) 6%, var(--bg)); color: var(--fg); font: 600 0.68rem/1.3 var(--mono); text-align: center; overflow-wrap: anywhere; }
.spectre-plan .gantt-gates .gate-1 { grid-column: 2; }
.spectre-plan .gantt-gates .gate-2 { grid-column: 4; }
.spectre-plan .gantt-note { margin: 10px 0 0; color: var(--muted); font-size: 0.76rem; line-height: 1.45; }
.spectre-plan .phases { display: grid; gap: 12px; }
.spectre-plan .phase-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; align-items: stretch; }
.spectre-plan .phase-card { display: grid; grid-template-rows: auto auto 1fr auto; gap: 12px; min-width: 0; padding: 16px 18px; border: 1px solid color-mix(in srgb, var(--tone) 38%, var(--border)); border-radius: 14px; background: var(--surface); }
.spectre-plan .phase-head { display: flex; flex-direction: column; gap: 8px; padding-bottom: 12px; border-bottom: 1px solid var(--border); }
.spectre-plan .phase-kicker { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.spectre-plan .phase-index, .spectre-plan .phase-window { display: inline-flex; align-items: center; padding: 2px 7px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--tone) 38%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); color: var(--tone); font: 700 0.68rem/1.2 var(--mono); letter-spacing: 0.05em; text-transform: uppercase; white-space: nowrap; }
.spectre-plan .phase-head h3 { margin: 0; font-size: 1.25rem; line-height: 1.25; }
.spectre-plan .phase-goal { margin: 0; color: var(--muted); font-size: 0.82rem; line-height: 1.5; }
.spectre-plan .phase-list { list-style: none; display: grid; gap: 8px; margin: 0; padding: 0; }
.spectre-plan .phase-list li { display: grid; grid-template-columns: 20px minmax(0, 1fr); gap: 8px; align-items: start; color: var(--fg); font-size: 0.78rem; line-height: 1.45; }
.spectre-plan .phase-list li::before { content: "✓"; display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; margin-top: 1px; border-radius: 5px; border: 1px solid color-mix(in srgb, var(--tone) 42%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); color: var(--tone); font: 700 0.64rem/1 var(--mono); }
.spectre-plan .phase-exit { margin: 0; padding-top: 12px; border-top: 1px solid var(--border); color: var(--muted); font-size: 0.76rem; line-height: 1.5; }
.spectre-plan .phase-exit strong { color: var(--fg); }
.spectre-plan .metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 16px; }
.spectre-plan .metric { display: flex; flex-direction: column; gap: 4px; min-width: 0; padding: 12px 14px; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); }
.spectre-plan .metric-label { color: var(--muted); font: 600 0.66rem/1.2 var(--mono); letter-spacing: 0.06em; text-transform: uppercase; }
.spectre-plan .metric-value { color: var(--fg); font: 650 1.05rem/1.2 var(--mono); }
.spectre-plan .metric-delta { color: var(--tone); font: 600 0.7rem/1.3 var(--mono); }
.spectre-plan .numbered-list { list-style: none; display: grid; gap: 0; margin: 0; padding: 0; }
.spectre-plan .numbered-step { display: grid; grid-template-columns: 32px minmax(0, 1fr); gap: 12px; align-items: start; padding: 8px 0; position: relative; min-width: 0; }
.spectre-plan .numbered-num { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 9px; border: 1px solid color-mix(in srgb, var(--tone) 45%, var(--border)); background: color-mix(in srgb, var(--tone) 10%, var(--surface)); color: var(--tone); font: 700 0.78rem/1 var(--mono); flex: none; }
.spectre-plan .numbered-copy { min-width: 0; }
.spectre-plan .numbered-title { display: block; font: 650 0.86rem/1.3 var(--font); color: var(--fg); }
.spectre-plan .numbered-text { margin: 2px 0 0; color: var(--muted); font-size: 0.78rem; line-height: 1.5; }
.spectre-plan .numbered-text code { padding: 1px 5px; border-radius: 4px; background: var(--surface-alt); font-size: 0.72rem; }
.spectre-plan .subsection-title { display: flex; align-items: center; gap: 8px; margin: 18px 0 12px; padding-top: 16px; border-top: 1px solid var(--border); color: var(--fg); font: 650 0.95rem/1.3 var(--font); }
.spectre-plan .subsection-title::before { content: ""; flex: none; width: 6px; height: 6px; border-radius: 999px; background: var(--tone); }
.spectre-plan .gate-badge { display: inline-flex; align-items: center; padding: 2px 7px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--tone) 42%, var(--border)); background: color-mix(in srgb, var(--tone) 10%, var(--surface)); color: var(--tone); font: 700 0.66rem/1.2 var(--mono); letter-spacing: 0.05em; text-transform: uppercase; white-space: nowrap; }
.spectre-plan .gate-when { color: var(--muted); font: 600 0.68rem/1.3 var(--mono); }
.spectre-plan .gate-option-footer { margin: 10px 0 0; padding-top: 10px; border-top: 1px solid var(--border); color: var(--muted); font-size: 0.76rem; line-height: 1.45; }
.spectre-plan .gate-option-footer strong { color: var(--fg); }
.spectre-plan .gate-ticket { overflow: hidden; border: 1px solid color-mix(in srgb, var(--tone) 38%, var(--border)); border-radius: 10px; background: var(--bg); }
.spectre-plan .gate-ticket-band { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 7px 10px; border-bottom: 1px solid var(--border); background: var(--surface); }
.spectre-plan .gate-ticket-body { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 14px; align-items: center; padding: 12px; }
.spectre-plan .gate-date-block { display: grid; gap: 2px; padding-right: 14px; border-right: 1px solid var(--border); }
.spectre-plan .gate-big-date { color: var(--tone); font: 700 1.4rem/1.1 var(--mono); }
.spectre-plan .gate-time { color: var(--muted); font: 600 0.68rem/1.2 var(--mono); }
.spectre-plan .gate-ticket-copy strong { display: block; color: var(--fg); font-size: 0.86rem; }
.spectre-plan .gate-ticket-copy p { margin: 3px 0 7px; color: var(--muted); font-size: 0.78rem; line-height: 1.45; }
.spectre-plan .gate-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.spectre-plan .gate-chip { display: inline-flex; padding: 2px 6px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--tone) 36%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); color: var(--tone); font: 700 0.64rem/1.3 var(--mono); }
.spectre-plan .gate-ticket .gate-option-footer { margin: 0; padding: 0 12px 12px; border-top: 0; }
.spectre-plan .measure-table-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); }
.spectre-plan table.measure-table { border-collapse: collapse; table-layout: fixed; width: 100%; min-width: 560px; font-size: 0.78rem; }
.spectre-plan table.measure-table col.col-signal { width: 24%; }
.spectre-plan table.measure-table col.col-rule { width: 44%; }
.spectre-plan table.measure-table col.col-dest { width: 32%; }
.spectre-plan table.measure-table th, .spectre-plan table.measure-table td { text-align: left; padding: 9px 12px; border-bottom: 1px solid var(--border); vertical-align: top; }
.spectre-plan table.measure-table thead th { background: var(--surface); color: var(--muted); font: 700 0.66rem/1.3 var(--mono); letter-spacing: 0.05em; text-transform: uppercase; }
.spectre-plan table.measure-table tbody tr:last-child td { border-bottom: 0; }
.spectre-plan table.measure-table td { color: var(--muted); line-height: 1.45; }
.spectre-plan table.measure-table td:first-child { color: var(--fg); font-weight: 600; }
.spectre-plan .numbered-step:not(:last-child)::before { content: ""; position: absolute; left: 15px; top: 38px; bottom: -8px; width: 2px; background: color-mix(in srgb, var(--tone) 35%, var(--border)); }
.spectre-plan .checks { list-style: none; display: grid; gap: 10px; margin: 0; padding: 0; }
.spectre-plan .checks li { display: grid; grid-template-columns: 24px minmax(0, 1fr); gap: 10px; }
.spectre-plan .checks li::before { content: "✓"; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--tone) 42%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); color: var(--tone); font: 700 0.72rem/1 var(--mono); }
.spectre-plan .checks strong { display: block; margin-bottom: 2px; font-size: 0.86rem; }
.spectre-plan .checks p { margin: 0; color: var(--muted); font-size: 0.8rem; line-height: 1.5; }
.spectre-plan .checks code { padding: 1px 5px; border-radius: 4px; background: var(--surface-alt); font-size: 0.72rem; }
.spectre-plan .commit-link { overflow-wrap: anywhere; }
@media (max-width: 980px) {
  .spectre-plan .span-7, .spectre-plan .span-5 { grid-column: span 12; }
  .spectre-plan .phase-grid { grid-template-columns: 1fr; }
  .spectre-plan .decision-meta { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .spectre-plan .metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .spectre-plan .gantt-head, .spectre-plan .gantt-row { grid-template-columns: 130px repeat(5, minmax(0, 1fr)); }
}`;

export const PLAN_KIT_CSS = `${TOKEN_CSS}\n${PLAN_RULES}\n`;

export const DASHBOARD_KIT_PATH = "vendor/spectre-dashboard.css";

const DASHBOARD_RULES = `
main { max-width: 1320px; }
.page-header .header-inner, .page-footer { max-width: 1320px; }
.spectre-dashboard { --tone: var(--accent); display: flex; flex-direction: column; gap: 24px; }
.spectre-dashboard .kicker-mark { display: inline-block; width: 0.55rem; height: 0.55rem; border-radius: 999px; background: var(--accent); flex: none; }
.spectre-dashboard .summary-label { display: flex; align-items: center; gap: var(--space); margin: 0 0 calc(var(--space) * 1.5); color: var(--accent); font: 700 var(--text-sm)/1.3 var(--mono); letter-spacing: 0.12em; text-transform: uppercase; }
.spectre-dashboard .answer-lead { margin: 0 0 calc(var(--space) * 2.5); font-size: 1.55rem; line-height: 1.45; max-width: 95ch; }
.spectre-dashboard .decision-meta { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px 20px; padding-top: 14px; border-top: 1px solid var(--border); }
.spectre-dashboard .meta-item { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.spectre-dashboard .meta-key { color: var(--muted); font: 700 0.68rem/1.2 var(--mono); letter-spacing: 0.06em; text-transform: uppercase; }
.spectre-dashboard .meta-value { color: var(--fg); font-size: 0.86rem; line-height: 1.4; overflow-wrap: anywhere; }
.spectre-dashboard .tone-good { --tone: var(--feature); }
.spectre-dashboard .tone-measure { --tone: var(--decision); }
.spectre-dashboard .tone-question { --tone: var(--gotcha); }
.spectre-dashboard .tone-source { --tone: var(--lesson); }
.spectre-dashboard .tone-action { --tone: var(--feature); }
.spectre-dashboard .kpi-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
.spectre-dashboard .kpi { display: grid; gap: 4px; min-width: 0; padding: 14px 16px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); }
.spectre-dashboard .kpi-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.spectre-dashboard .kpi-label { color: var(--muted); font: 600 0.68rem/1.2 var(--mono); letter-spacing: 0.06em; text-transform: uppercase; }
.spectre-dashboard .kpi-value { color: var(--fg); font: 650 1.45rem/1.15 var(--mono); }
.spectre-dashboard .kpi-delta { color: var(--tone); font: 600 0.72rem/1.25 var(--mono); }
.spectre-dashboard .spark { width: 64px; height: 22px; flex: none; overflow: visible; }
.spectre-dashboard .spark polyline { fill: none; stroke: var(--tone); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.spectre-dashboard .grid { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 18px; align-items: stretch; }
.spectre-dashboard .panel { grid-column: span 12; min-width: 0; padding: 18px 20px; border: 1px solid var(--border); border-radius: 14px; background: var(--surface); }
.spectre-dashboard .span-7 { grid-column: span 7; }
.spectre-dashboard .span-5 { grid-column: span 5; }
.spectre-dashboard .panel-head { display: flex; align-items: center; gap: 12px; padding-bottom: 12px; margin-bottom: 14px; border-bottom: 1px solid var(--border); }
.spectre-dashboard .panel-index { font: 700 0.7rem/1.3 var(--mono); letter-spacing: 0.06em; color: var(--tone); border: 1px solid color-mix(in srgb, var(--tone) 38%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); border-radius: 6px; padding: 2px 7px; white-space: nowrap; }
.spectre-dashboard .panel-title { flex: 1; min-width: 0; }
.spectre-dashboard .panel-head h2 { margin: 0; font-size: 1.05rem; line-height: 1.3; }
.spectre-dashboard .panel-info { position: relative; flex: none; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border: 1px solid var(--border); border-radius: 999px; background: var(--bg); color: var(--muted); font: 700 0.68rem/1 var(--mono); cursor: help; }
.spectre-dashboard .panel-info:hover, .spectre-dashboard .panel-info:focus-visible { border-color: var(--tone); color: var(--tone); outline: none; }
.spectre-dashboard .panel-info::after { content: attr(data-tip); position: absolute; right: 0; top: calc(100% + 8px); z-index: 10; width: 240px; max-width: 70vw; padding: 8px 10px; border: 1px solid color-mix(in srgb, var(--tone) 36%, var(--border)); border-radius: 8px; background: var(--bg); color: var(--fg); font: 400 0.75rem/1.45 var(--font); letter-spacing: 0; text-transform: none; white-space: normal; opacity: 0; visibility: hidden; pointer-events: none; }
.spectre-dashboard .panel-info:hover::after, .spectre-dashboard .panel-info:focus-visible::after { opacity: 1; visibility: visible; }
.spectre-dashboard .chart-frame { padding: 10px 10px 8px; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); }
.spectre-dashboard svg.chart { display: block; width: 100%; height: auto; }
.spectre-dashboard .chart-grid { stroke: var(--border); stroke-width: 1; }
.spectre-dashboard .chart-target { stroke: var(--feature); stroke-width: 1.5; stroke-dasharray: 4 4; }
.spectre-dashboard .chart-marker { stroke: var(--muted); stroke-width: 1; stroke-dasharray: 2 4; }
.spectre-dashboard .chart-line { fill: none; stroke: var(--tone); stroke-width: 2.5; stroke-linecap: round; stroke-linejoin: round; }
.spectre-dashboard .chart-dot { fill: var(--tone); }
.spectre-dashboard .chart-text { fill: var(--muted); font: 600 11px/1 var(--mono); }
.spectre-dashboard .chart-label { fill: var(--fg); font: 600 11px/1 var(--mono); }
.spectre-dashboard .chart-key { display: flex; flex-wrap: wrap; gap: 16px; margin: 6px 0 0; padding-top: 8px; border-top: 1px solid var(--border); color: var(--muted); font: 500 0.78rem/1.3 var(--font); }
.spectre-dashboard .key-line { display: inline-block; width: 18px; height: 0; margin-right: 6px; border-top: 2px solid var(--tone); vertical-align: middle; }
.spectre-dashboard .key-target { border-top: 2px dashed var(--feature); }
.spectre-dashboard .status-list { list-style: none; display: grid; gap: 0; margin: 0; padding: 0; }
.spectre-dashboard .status-list li { display: grid; grid-template-columns: 10px minmax(0, 1fr) auto auto; gap: 10px; align-items: center; padding: 10px 0; border-bottom: 1px solid var(--border); font-size: 0.8rem; }
.spectre-dashboard .status-list li:first-child { padding-top: 0; }
.spectre-dashboard .status-list li:last-child { border-bottom: 0; padding-bottom: 0; }
.spectre-dashboard .status-dot { width: 8px; height: 8px; border-radius: 999px; background: var(--muted); }
.spectre-dashboard .status-dot.is-good { background: var(--feature); }
.spectre-dashboard .status-dot.is-watch { background: var(--cortex); }
.spectre-dashboard .status-name { color: var(--fg); font-weight: 600; overflow-wrap: anywhere; }
.spectre-dashboard .status-metric { color: var(--muted); font: 600 0.72rem/1.3 var(--mono); white-space: nowrap; }
.spectre-dashboard .status-label { color: var(--muted); font: 700 0.64rem/1.2 var(--mono); letter-spacing: 0.04em; text-transform: uppercase; }
.spectre-dashboard .status-label.is-watch { color: var(--cortex); }
.spectre-dashboard .table-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); }
.spectre-dashboard table.dash-table { border-collapse: collapse; table-layout: fixed; width: 100%; min-width: 520px; font-size: 0.78rem; }
.spectre-dashboard table.dash-table col.col-endpoint { width: 34%; }
.spectre-dashboard table.dash-table col.col-req { width: 16%; }
.spectre-dashboard table.dash-table col.col-p99 { width: 16%; }
.spectre-dashboard table.dash-table col.col-err { width: 16%; }
.spectre-dashboard table.dash-table col.col-trend { width: 18%; }
.spectre-dashboard table.dash-table th, .spectre-dashboard table.dash-table td { text-align: left; padding: 9px 12px; border-bottom: 1px solid var(--border); vertical-align: top; }
.spectre-dashboard table.dash-table thead th { background: var(--surface); color: var(--muted); font: 700 0.66rem/1.3 var(--mono); letter-spacing: 0.05em; text-transform: uppercase; }
.spectre-dashboard table.dash-table tbody tr:last-child td { border-bottom: 0; }
.spectre-dashboard table.dash-table td { color: var(--muted); line-height: 1.45; }
.spectre-dashboard table.dash-table td:first-child { color: var(--fg); font: 600 0.74rem/1.4 var(--mono); overflow-wrap: anywhere; }
.spectre-dashboard .delta-good { color: var(--feature); font-weight: 600; }
.spectre-dashboard .delta-watch { color: var(--cortex); font-weight: 600; }
.spectre-dashboard .numbered-list { list-style: none; display: grid; gap: 0; margin: 0; padding: 0; }
.spectre-dashboard .numbered-step { display: grid; grid-template-columns: 32px minmax(0, 1fr); gap: 12px; align-items: start; padding: 8px 0; position: relative; min-width: 0; }
.spectre-dashboard .numbered-num { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 9px; border: 1px solid color-mix(in srgb, var(--tone) 45%, var(--border)); background: color-mix(in srgb, var(--tone) 10%, var(--surface)); color: var(--tone); font: 700 0.78rem/1 var(--mono); flex: none; }
.spectre-dashboard .numbered-copy { min-width: 0; }
.spectre-dashboard .numbered-title { display: block; font: 650 0.86rem/1.3 var(--font); color: var(--fg); }
.spectre-dashboard .numbered-text { margin: 2px 0 0; color: var(--muted); font-size: 0.78rem; line-height: 1.5; }
.spectre-dashboard .numbered-text code { padding: 1px 5px; border-radius: 4px; background: var(--surface-alt); font-size: 0.72rem; }
.spectre-dashboard .numbered-step:not(:last-child)::before { content: ""; position: absolute; left: 15px; top: 38px; bottom: -8px; width: 2px; background: color-mix(in srgb, var(--tone) 35%, var(--border)); }
.spectre-dashboard .capacity { display: grid; gap: 14px; }
.spectre-dashboard .meter-row { display: grid; gap: 6px; }
.spectre-dashboard .meter-head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.spectre-dashboard .meter-label { color: var(--fg); font-size: 0.82rem; font-weight: 600; }
.spectre-dashboard .meter-value { color: var(--muted); font: 600 0.72rem/1.3 var(--mono); }
.spectre-dashboard .meter-track { height: 10px; border-radius: 999px; background: var(--surface-alt); overflow: hidden; }
.spectre-dashboard .meter-fill { height: 100%; border-radius: 999px; background: var(--tone); }
.spectre-dashboard .meter-cpu { width: 42%; }
.spectre-dashboard .meter-db { width: 61%; }
.spectre-dashboard .meter-queue { width: 18%; }
.spectre-dashboard .meter-note { margin: 12px 0 0; color: var(--muted); font-size: 0.74rem; line-height: 1.45; }
.spectre-dashboard .alert-list { list-style: none; display: grid; gap: 8px; margin: 0; padding: 0; }
.spectre-dashboard .alert-item { display: grid; grid-template-columns: 18px minmax(0, 1fr); gap: 10px; align-items: start; padding: 10px 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); }
.spectre-dashboard .alert-dot { width: 10px; height: 10px; margin-top: 3px; border-radius: 999px; background: var(--feature); }
.spectre-dashboard .alert-item.is-watch .alert-dot { background: var(--cortex); }
.spectre-dashboard .change-pr { color: var(--fg); font-weight: 600; }
.spectre-dashboard .alert-title { display: block; color: var(--fg); font-size: 0.82rem; font-weight: 600; line-height: 1.4; }
.spectre-dashboard .alert-meta { margin: 3px 0 0; color: var(--muted); font-size: 0.74rem; line-height: 1.45; }
.spectre-dashboard .commit-link { overflow-wrap: anywhere; }
.spectre-dashboard .recent-rail { list-style: none; display: grid; gap: 0; margin: 0; padding: 0; }
.spectre-dashboard .recent-rail li { display: grid; grid-template-columns: 72px 12px minmax(0, 1fr); gap: 8px; align-items: start; position: relative; padding: 10px 0; }
.spectre-dashboard .recent-rail li:first-child { padding-top: 0; }
.spectre-dashboard .recent-rail li:last-child { padding-bottom: 0; }
.spectre-dashboard .recent-rail li:not(:last-child)::before { content: ""; position: absolute; left: 85px; top: 20px; bottom: -4px; width: 2px; background: color-mix(in srgb, var(--tone) 35%, var(--border)); }
.spectre-dashboard .rail-time { color: var(--tone); font: 700 0.66rem/1.5 var(--mono); white-space: nowrap; }
.spectre-dashboard .rail-dot { width: 10px; height: 10px; margin: 4px auto 0; border-radius: 999px; border: 2px solid var(--tone); background: var(--bg); }
.spectre-dashboard .rail-copy strong { display: block; color: var(--fg); font-size: 0.82rem; line-height: 1.4; }
.spectre-dashboard .rail-copy p { margin: 2px 0 0; color: var(--muted); font-size: 0.76rem; line-height: 1.45; }
@media (max-width: 980px) {
  .spectre-dashboard .span-7, .spectre-dashboard .span-5 { grid-column: span 12; }
  .spectre-dashboard .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .spectre-dashboard .decision-meta { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}`;

export const DASHBOARD_KIT_CSS = `${TOKEN_CSS}\n${DASHBOARD_RULES}\n`;

export const RUNBOOK_KIT_PATH = "vendor/spectre-runbook.css";

const RUNBOOK_RULES = `
main { max-width: 1160px; }
.page-header .header-inner, .page-footer { max-width: 1160px; }
.spectre-runbook { --tone: var(--accent); display: flex; flex-direction: column; gap: 24px; }
.spectre-runbook .kicker-mark { display: inline-block; width: 0.55rem; height: 0.55rem; border-radius: 999px; background: var(--accent); flex: none; }
.spectre-runbook .summary-label { display: flex; align-items: center; gap: var(--space); margin: 0 0 calc(var(--space) * 1.5); color: var(--accent); font: 700 var(--text-sm)/1.3 var(--mono); letter-spacing: 0.12em; text-transform: uppercase; }
.spectre-runbook .answer-lead { margin: 0 0 calc(var(--space) * 2.5); font-size: 1.55rem; line-height: 1.45; max-width: 95ch; }
.spectre-runbook .decision-meta { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px 20px; padding-top: 14px; border-top: 1px solid var(--border); }
.spectre-runbook .meta-item { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.spectre-runbook .meta-key { color: var(--muted); font: 700 0.68rem/1.2 var(--mono); letter-spacing: 0.06em; text-transform: uppercase; }
.spectre-runbook .meta-value { color: var(--fg); font-size: 0.86rem; line-height: 1.4; overflow-wrap: anywhere; }
.spectre-runbook .tone-good { --tone: var(--feature); }
.spectre-runbook .tone-measure { --tone: var(--decision); }
.spectre-runbook .tone-question { --tone: var(--gotcha); }
.spectre-runbook .tone-source { --tone: var(--lesson); }
.spectre-runbook .tone-action { --tone: var(--feature); }
.spectre-runbook .grid { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 18px; align-items: stretch; }
.spectre-runbook .panel { grid-column: span 12; min-width: 0; padding: 18px 20px; border: 1px solid var(--border); border-radius: 14px; background: var(--surface); }
.spectre-runbook .span-7 { grid-column: span 7; }
.spectre-runbook .span-5 { grid-column: span 5; }
.spectre-runbook .panel-head { display: flex; align-items: center; gap: 12px; padding-bottom: 12px; margin-bottom: 14px; border-bottom: 1px solid var(--border); }
.spectre-runbook .panel-index { font: 700 0.7rem/1.3 var(--mono); letter-spacing: 0.06em; color: var(--tone); border: 1px solid color-mix(in srgb, var(--tone) 38%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); border-radius: 6px; padding: 2px 7px; white-space: nowrap; }
.spectre-runbook .panel-title { flex: 1; min-width: 0; }
.spectre-runbook .panel-head h2 { margin: 0; font-size: 1.05rem; line-height: 1.3; }
.spectre-runbook .panel-info { position: relative; flex: none; display: inline-flex; align-items: center; justify-content: center; width: 20px; height: 20px; border: 1px solid var(--border); border-radius: 999px; background: var(--bg); color: var(--muted); font: 700 0.68rem/1 var(--mono); cursor: help; }
.spectre-runbook .panel-info:hover, .spectre-runbook .panel-info:focus-visible { border-color: var(--tone); color: var(--tone); outline: none; }
.spectre-runbook .panel-info::after { content: attr(data-tip); position: absolute; right: 0; top: calc(100% + 8px); z-index: 10; width: 240px; max-width: 70vw; padding: 8px 10px; border: 1px solid color-mix(in srgb, var(--tone) 36%, var(--border)); border-radius: 8px; background: var(--bg); color: var(--fg); font: 400 0.75rem/1.45 var(--font); letter-spacing: 0; text-transform: none; white-space: normal; opacity: 0; visibility: hidden; pointer-events: none; }
.spectre-runbook .panel-info:hover::after, .spectre-runbook .panel-info:focus-visible::after { opacity: 1; visibility: visible; }
.spectre-runbook .trigger-list { list-style: none; display: grid; gap: 10px; margin: 0; padding: 0; }
.spectre-runbook .trigger-list li { display: grid; grid-template-columns: 24px minmax(0, 1fr); gap: 10px; align-items: start; color: var(--muted); font-size: 0.82rem; line-height: 1.5; }
.spectre-runbook .trigger-list strong { color: var(--fg); }
.spectre-runbook .trigger-mark { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--tone) 42%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); color: var(--tone); font: 700 0.72rem/1 var(--mono); }
.spectre-runbook .trigger-note { margin: 12px 0 0; color: var(--muted); font-size: 0.76rem; line-height: 1.45; }
.spectre-runbook .glance-facts { display: grid; gap: 8px; margin: 0; }
.spectre-runbook .glance-facts div { display: grid; grid-template-columns: 86px minmax(0, 1fr); gap: 10px; align-items: baseline; padding: 8px 0; border-bottom: 1px solid var(--border); }
.spectre-runbook .glance-facts div:first-child { padding-top: 0; }
.spectre-runbook .glance-facts div:last-child { border-bottom: 0; padding-bottom: 0; }
.spectre-runbook .glance-facts dt { color: var(--muted); font: 700 0.64rem/1.4 var(--mono); letter-spacing: 0.05em; text-transform: uppercase; }
.spectre-runbook .glance-facts dd { margin: 0; color: var(--fg); font-size: 0.82rem; line-height: 1.45; overflow-wrap: anywhere; }
.spectre-runbook .glance-facts code { padding: 1px 5px; border-radius: 4px; background: var(--surface-alt); font-size: 0.72rem; }
.spectre-runbook .run-list { list-style: none; display: grid; gap: 0; margin: 0; padding: 0; }
.spectre-runbook .run-step { display: grid; grid-template-columns: 32px minmax(0, 1fr); gap: 16px; align-items: start; position: relative; padding: 16px 0; min-width: 0; }
.spectre-runbook .run-step:first-child { padding-top: 0; }
.spectre-runbook .run-step:last-child { padding-bottom: 0; }
.spectre-runbook .run-step:not(:last-child)::before { content: ""; position: absolute; left: 15px; top: 52px; bottom: -6px; width: 2px; background: color-mix(in srgb, var(--tone) 35%, var(--border)); }
.spectre-runbook .run-num { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 9px; border: 1px solid color-mix(in srgb, var(--tone) 45%, var(--border)); background: color-mix(in srgb, var(--tone) 10%, var(--surface)); color: var(--tone); font: 700 0.78rem/1 var(--mono); flex: none; }
.spectre-runbook .run-body { display: grid; gap: 10px; min-width: 0; }
.spectre-runbook .run-title { color: var(--fg); font: 650 1rem/1.3 var(--font); }
.spectre-runbook .run-text { margin: 0; color: var(--muted); font-size: 0.84rem; line-height: 1.55; }
.spectre-runbook .run-warning { display: flex; align-items: flex-start; gap: 8px; margin: 0; padding: 8px 10px; border: 1px dashed color-mix(in srgb, var(--cortex) 45%, var(--border)); border-radius: 8px; background: color-mix(in srgb, var(--cortex) 6%, var(--bg)); color: var(--muted); font-size: 0.78rem; line-height: 1.45; }
.spectre-runbook .run-warning::before { content: "!"; flex: none; color: var(--cortex); font: 700 0.72rem/1.45 var(--mono); }
.spectre-runbook .cmd-block { overflow: hidden; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); }
.spectre-runbook .cmd-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 10px; border-bottom: 1px solid var(--border); background: var(--surface); color: var(--muted); font: 600 0.68rem/1.3 var(--mono); }
.spectre-runbook pre.cmd-code { margin: 0; padding: 10px 12px; overflow-x: auto; border-radius: 0; background: none; color: var(--fg); font: 500 0.78rem/1.55 var(--mono); white-space: pre-wrap; overflow-wrap: anywhere; }
.spectre-runbook pre.cmd-code code { padding: 0; background: none; font: inherit; }
.spectre-runbook .run-verify { display: flex; align-items: flex-start; gap: 8px; margin: 0; color: var(--muted); font-size: 0.78rem; line-height: 1.5; }
.spectre-runbook .run-verify::before { content: "✓"; flex: none; display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; margin-top: 1px; border-radius: 5px; border: 1px solid color-mix(in srgb, var(--feature) 42%, var(--border)); background: color-mix(in srgb, var(--feature) 8%, var(--surface)); color: var(--feature); font: 700 0.64rem/1 var(--mono); }
.spectre-runbook .run-verify strong { color: var(--fg); }
.spectre-runbook .run-verify code { padding: 1px 5px; border-radius: 4px; background: var(--surface-alt); font-size: 0.72rem; }
.spectre-runbook .checks { list-style: none; display: grid; gap: 10px; margin: 0; padding: 0; }
.spectre-runbook .checks li { display: grid; grid-template-columns: 24px minmax(0, 1fr); gap: 10px; }
.spectre-runbook .checks li::before { content: "✓"; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--tone) 42%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); color: var(--tone); font: 700 0.72rem/1 var(--mono); }
.spectre-runbook .checks strong { display: block; margin-bottom: 2px; font-size: 0.86rem; }
.spectre-runbook .checks p { margin: 0; color: var(--muted); font-size: 0.8rem; line-height: 1.5; }
.spectre-runbook .checks code { padding: 1px 5px; border-radius: 4px; background: var(--surface-alt); font-size: 0.72rem; }
.spectre-runbook .numbered-list { list-style: none; display: grid; gap: 0; margin: 0; padding: 0; }
.spectre-runbook .numbered-step { display: grid; grid-template-columns: 32px minmax(0, 1fr); gap: 12px; align-items: start; padding: 8px 0; position: relative; min-width: 0; }
.spectre-runbook .numbered-num { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 9px; border: 1px solid color-mix(in srgb, var(--tone) 45%, var(--border)); background: color-mix(in srgb, var(--tone) 10%, var(--surface)); color: var(--tone); font: 700 0.78rem/1 var(--mono); flex: none; }
.spectre-runbook .numbered-copy { min-width: 0; }
.spectre-runbook .numbered-title { display: block; font: 650 0.86rem/1.3 var(--font); color: var(--fg); }
.spectre-runbook .numbered-text { margin: 2px 0 0; color: var(--muted); font-size: 0.78rem; line-height: 1.5; }
.spectre-runbook .numbered-text code { padding: 1px 5px; border-radius: 4px; background: var(--surface-alt); font-size: 0.72rem; }
.spectre-runbook .numbered-step:not(:last-child)::before { content: ""; position: absolute; left: 15px; top: 38px; bottom: -8px; width: 2px; background: color-mix(in srgb, var(--tone) 35%, var(--border)); }
.spectre-runbook .commit-link { overflow-wrap: anywhere; }
.spectre-runbook .verify-table-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); }
.spectre-runbook table.verify-table { border-collapse: collapse; table-layout: fixed; width: 100%; min-width: 420px; font-size: 0.78rem; }
.spectre-runbook table.verify-table col.col-signal { width: 34%; }
.spectre-runbook table.verify-table col.col-target { width: 34%; }
.spectre-runbook table.verify-table col.col-window { width: 32%; }
.spectre-runbook table.verify-table th, .spectre-runbook table.verify-table td { text-align: left; padding: 9px 12px; border-bottom: 1px solid var(--border); vertical-align: top; }
.spectre-runbook table.verify-table thead th { background: var(--surface); color: var(--muted); font: 700 0.66rem/1.3 var(--mono); letter-spacing: 0.05em; text-transform: uppercase; }
.spectre-runbook table.verify-table tbody tr:last-child td { border-bottom: 0; }
.spectre-runbook table.verify-table td { color: var(--muted); line-height: 1.45; }
.spectre-runbook table.verify-table td:first-child { color: var(--fg); font-weight: 600; }
.spectre-runbook table.verify-table td:nth-child(2) { color: var(--tone); font: 650 0.78rem/1.45 var(--mono); }
.spectre-runbook .esc-ladder { list-style: none; display: grid; gap: 0; margin: 0; padding: 0; }
.spectre-runbook .esc-ladder li { display: grid; grid-template-columns: 76px 12px minmax(0, 1fr); gap: 8px; align-items: start; position: relative; padding: 10px 0; }
.spectre-runbook .esc-ladder li:first-child { padding-top: 0; }
.spectre-runbook .esc-ladder li:last-child { padding-bottom: 0; }
.spectre-runbook .esc-ladder li:not(:last-child)::before { content: ""; position: absolute; left: 89px; top: 22px; bottom: -4px; width: 2px; background: color-mix(in srgb, var(--tone) 35%, var(--border)); }
.spectre-runbook .ladder-time { color: var(--tone); font: 700 0.64rem/1.5 var(--mono); white-space: nowrap; }
.spectre-runbook .ladder-dot { width: 10px; height: 10px; margin: 4px auto 0; border-radius: 999px; border: 2px solid var(--tone); background: var(--bg); }
.spectre-runbook .ladder-copy strong { display: block; color: var(--fg); font-size: 0.82rem; line-height: 1.35; }
.spectre-runbook .ladder-copy p { margin: 2px 0 0; color: var(--muted); font-size: 0.75rem; line-height: 1.45; }
.spectre-runbook .follow-tickets { list-style: none; display: grid; gap: 0; margin: 0; padding: 0; }
.spectre-runbook .follow-tickets li { display: grid; gap: 3px; padding: 10px 0; border-bottom: 1px solid var(--border); }
.spectre-runbook .follow-tickets li:first-child { padding-top: 0; }
.spectre-runbook .follow-tickets li:last-child { border-bottom: 0; padding-bottom: 0; }
.spectre-runbook .ticket-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.spectre-runbook .ticket-id { color: var(--tone); font: 700 0.66rem/1.2 var(--mono); letter-spacing: 0.04em; }
.spectre-runbook .ticket-state { display: inline-flex; padding: 1px 6px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--tone) 38%, var(--border)); background: color-mix(in srgb, var(--tone) 8%, var(--surface)); color: var(--tone); font: 700 0.64rem/1.3 var(--mono); letter-spacing: 0.04em; text-transform: uppercase; }
.spectre-runbook .follow-tickets strong { color: var(--fg); font-size: 0.8rem; line-height: 1.35; }
.spectre-runbook .follow-tickets p { margin: 0; color: var(--muted); font-size: 0.74rem; line-height: 1.45; }
@media (max-width: 980px) {
  .spectre-runbook .span-7, .spectre-runbook .span-5 { grid-column: span 12; }
  .spectre-runbook .decision-meta { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}`;

export const RUNBOOK_KIT_CSS = `${TOKEN_CSS}\n${RUNBOOK_RULES}\n`;

export type KitId =
  | "map"
  | "explainer"
  | "comparison"
  | "pr-story"
  | "plan"
  | "dashboard"
  | "runbook";

export type Kit = {
  readonly id: KitId;
  readonly label: string;
  readonly path: string;
  readonly css: string;
};

export const KITS: Readonly<Record<KitId, Kit>> = {
  map: { id: "map", label: "workflow map", path: MAP_KIT_PATH, css: MAP_KIT_CSS },
  explainer: {
    id: "explainer",
    label: "explainer",
    path: EXPLAINER_KIT_PATH,
    css: EXPLAINER_KIT_CSS,
  },
  comparison: {
    id: "comparison",
    label: "comparison",
    path: COMPARISON_KIT_PATH,
    css: COMPARISON_KIT_CSS,
  },
  "pr-story": { id: "pr-story", label: "PR story", path: PR_STORY_KIT_PATH, css: PR_STORY_KIT_CSS },
  plan: { id: "plan", label: "plan", path: PLAN_KIT_PATH, css: PLAN_KIT_CSS },
  dashboard: {
    id: "dashboard",
    label: "dashboard",
    path: DASHBOARD_KIT_PATH,
    css: DASHBOARD_KIT_CSS,
  },
  runbook: { id: "runbook", label: "runbook", path: RUNBOOK_KIT_PATH, css: RUNBOOK_KIT_CSS },
};

export const KIT_IDS: ReadonlyArray<KitId> = [
  "map",
  "explainer",
  "comparison",
  "pr-story",
  "plan",
  "dashboard",
  "runbook",
];

/** The kit's rules without the repeated token block, for inlining beside the shell tokens. */
export const kitRules = (id: KitId): string => {
  const css = KITS[id].css;
  const prefix = `${TOKEN_CSS}\n`;
  return css.startsWith(prefix) ? css.slice(prefix.length) : css;
};
