const RFC_SOURCE = "\\bRFC[\\s-]*0*([1-9]\\d{0,4})\\b";

export const RFC_EDITOR_BASE = "https://www.rfc-editor.org/rfc/rfc";

export const rfcUrl = (number: number | string): string =>
  `${RFC_EDITOR_BASE}${Number(number)}.html`;

export const rfcLabel = (number: number | string): string => `RFC ${Number(number)}`;

const eachRfc = (text: string, replace: (label: string, number: string) => string): string =>
  text.replace(new RegExp(RFC_SOURCE, "gi"), (_match, digits: string) => {
    const number = String(Number(digits));
    return replace(rfcLabel(number), number);
  });

export const linkRfcsInText = (text: string): string =>
  eachRfc(Bun.escapeHTML(text), (label, number) => `<a href="${rfcUrl(number)}">${label}</a>`);

const PROTECTED = /`+[^`]*`+|!?\[[^\]]*\]\([^)]*\)|<https?:\/\/[^>\s]+>|<[^>\s]+@[^>\s]+>/g;

const linkInline = (line: string): string => {
  if (/^\s*\[[^\]]+\]:\s+\S+/.test(line)) return line;
  let out = "";
  let at = 0;
  for (const match of line.matchAll(PROTECTED)) {
    const index = match.index ?? 0;
    out += eachRfc(line.slice(at, index), (label, number) => `[${label}](${rfcUrl(number)})`);
    out += match[0];
    at = index + match[0].length;
  }
  return out + eachRfc(line.slice(at), (label, number) => `[${label}](${rfcUrl(number)})`);
};

export const linkRfcsInMarkdown = (markdown: string): string => {
  const out: Array<string> = [];
  let fence: string | undefined;
  for (const line of markdown.split("\n")) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence === undefined) {
      if (marker !== undefined) {
        fence = marker;
        out.push(line);
        continue;
      }
      out.push(linkInline(line));
      continue;
    }
    out.push(line);
    if (marker !== undefined) {
      const closes =
        marker.startsWith(fence.charAt(0)) &&
        marker.length >= fence.length &&
        line.trim() === marker;
      if (closes) fence = undefined;
    }
  }
  return out.join("\n");
};

export const unlinkedRfcReferences = (html: string): ReadonlyArray<string> => {
  const body = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(html)?.[1] ?? html;
  const text = body
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, " ")
    .replace(/<pre\b[\s\S]*?<\/pre>/gi, " ")
    .replace(/<code\b[\s\S]*?<\/code>/gi, " ")
    .replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, " ")
    .replace(/<[^>]*>/g, " ");
  const found = new Set<string>();
  for (const match of text.matchAll(new RegExp(RFC_SOURCE, "gi"))) {
    const number = match[1];
    if (number !== undefined) found.add(rfcLabel(number));
  }
  return [...found];
};
