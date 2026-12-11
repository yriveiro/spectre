const ENTITY = /&(#x[0-9a-f]+|#[0-9]+|[a-z][a-z0-9]*);/gi;

const PROSE: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

const SCHEME: Readonly<Record<string, string>> = {
  ...PROSE,
  colon: ":",
  sol: "/",
  bsol: "\\",
  tab: "\t",
  newline: "\n",
  lpar: "(",
  rpar: ")",
  period: ".",
  comma: ",",
  percnt: "%",
  quest: "?",
  equals: "=",
  num: "#",
};

const decodeWith = (text: string, named: Readonly<Record<string, string>>): string =>
  text.replace(ENTITY, (match, body: string) => {
    const lower = body.toLowerCase();
    if (lower.startsWith("#x")) {
      const point = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(point) ? String.fromCodePoint(point) : match;
    }
    if (lower.startsWith("#")) {
      const point = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(point) ? String.fromCodePoint(point) : match;
    }
    return named[lower] ?? match;
  });

export const decodeEntities = (text: string): string => decodeWith(text, PROSE);

export const decodeSchemeEntities = (text: string): string => decodeWith(text, SCHEME);
