import { dirname, join } from "node:path";
import { Context, Effect, Layer, Option, Schema } from "effect";
import { type Diagnostic, diagnostic, fail, type Outcome, succeed } from "./problem";
import { KIT_IDS, KITS, type KitId } from "./render/design";
import brainClient from "./static/brain.client.js" with { type: "text" };
import sessionClient from "./static/session.client.js" with { type: "text" };
import shellRuntime from "./static/shell.js" with { type: "text" };

/**
 * Canvas asset resolution and attachment. `Assets` memoizes the installed d3
 * UMD bundle once per layer; kit CSS and d3 are attached only when a plan's
 * demand or a raw page's references ask for them. No code here reaches the
 * network.
 */

export type AssetDemand = { readonly kind: "d3" } | { readonly kind: "kit"; readonly id: KitId };

/** The plan fields asset attachment reads; plans satisfy it structurally. */
export type AttachPlan = {
  readonly frame: "canvas" | "bare" | "raw";
  readonly demands: ReadonlyArray<AssetDemand>;
  readonly html?: string;
};

export type Bundle = {
  readonly version: string;
  readonly content: string;
};

export type BundleResult =
  | { readonly ok: true; readonly value: Bundle }
  | { readonly ok: false; readonly problem: string };

export type D3Resolver = () => Effect.Effect<BundleResult, never, never>;

const INSTALL_HINT = "run `bun install` (or `bun update d3` to upgrade the installed copy)";

/** Static browser scripts, imported once as text and inlined into pages. */
export const staticScripts = {
  shell: shellRuntime,
  brain: brainClient,
  session: sessionClient,
} as const;

export type StaticScriptName = keyof typeof staticScripts;

export const scriptText = (name: StaticScriptName): string => staticScripts[name];

const PackageMeta = Schema.Struct({
  name: Schema.optionalKey(Schema.String),
  version: Schema.optionalKey(Schema.String),
});
type PackageMeta = Schema.Schema.Type<typeof PackageMeta>;

/**
 * Resolve the installed d3 package from this module. `Bun.resolveSync` lands
 * on the package's ESM entry (measured at d3 7.9.2:
 * `node_modules/d3/dist/d3.mjs`), so the package root is the entry's parent
 * taken twice with `dirname`. An unresolvable package is `undefined`.
 */
const packageRoot = (): string | undefined => {
  let resolved: string;
  try {
    resolved = Bun.resolveSync("d3", import.meta.dir);
  } catch {
    return undefined;
  }
  return dirname(dirname(resolved));
};

const readMeta = Effect.fn("spectre.canvas.assets.readMeta")(function* (root: string) {
  const text = yield* Effect.result(
    Effect.tryPromise({
      try: () => Bun.file(join(root, "package.json")).text(),
      catch: (cause) => cause,
    }),
  );
  if (text._tag === "Failure") return Option.none<PackageMeta>();
  let raw: unknown;
  try {
    raw = JSON.parse(text.success);
  } catch {
    return Option.none<PackageMeta>();
  }
  return Schema.decodeUnknownOption(PackageMeta)(raw);
});

/**
 * Read a d3 package root: `package.json` for the version, `dist/d3.min.js`
 * for the UMD bundle. A missing package or bundle is a refusal, never a throw,
 * so the page composer can report it without catching.
 */
export const readBundle = Effect.fn("spectre.canvas.assets.readBundle")(function* (root: string) {
  const exists = (path: string) =>
    Effect.result(
      Effect.tryPromise({ try: () => Bun.file(path).exists(), catch: (cause) => cause }),
    ).pipe(Effect.map((one) => one._tag === "Success" && one.success));
  if (!(yield* exists(join(root, "package.json")))) {
    return { ok: false as const, problem: `d3 is not installed at ${root}; ${INSTALL_HINT}.` };
  }
  const meta = yield* readMeta(root);
  const version = meta._tag === "Some" ? meta.value.version : undefined;
  if (typeof version !== "string" || version.length === 0) {
    return {
      ok: false as const,
      problem: `d3 at ${root} has no version in its package.json; ${INSTALL_HINT}.`,
    };
  }
  const bundlePath = join(root, "dist", "d3.min.js");
  if (!(yield* exists(bundlePath))) {
    return {
      ok: false as const,
      problem: `d3 ${version} at ${root} has no dist/d3.min.js; ${INSTALL_HINT}.`,
    };
  }
  const content = yield* Effect.result(
    Effect.tryPromise({ try: () => Bun.file(bundlePath).text(), catch: (cause) => cause }),
  );
  if (content._tag === "Failure")
    return {
      ok: false as const,
      problem: `d3 ${version} at ${root} could not be read: ${content.failure instanceof Error ? content.failure.message : String(content.failure)}`,
    };
  if (content.success.length === 0) {
    return {
      ok: false as const,
      problem: `d3 ${version} at ${root} has an empty dist/d3.min.js; ${INSTALL_HINT}.`,
    };
  }
  return { ok: true as const, value: { version, content: content.success } };
});

export const bundle: D3Resolver = Effect.fn("spectre.canvas.assets.bundle")(function* () {
  const root = packageRoot();
  if (root === undefined) {
    return { ok: false as const, problem: `d3 is not installed; ${INSTALL_HINT}.` };
  }
  const meta = yield* readMeta(root);
  if (meta._tag === "None" || meta.value.name !== "d3") {
    return {
      ok: false as const,
      problem:
        `d3 resolved to an unexpected layout (${root}); ` +
        `expected a d3 package two levels up. ${INSTALL_HINT}.`,
    };
  }
  return yield* readBundle(root);
});

export const version = Effect.fn("spectre.canvas.assets.version")(function* () {
  const root = packageRoot();
  if (root === undefined) return undefined;
  const meta = yield* readMeta(root);
  if (meta._tag === "None") return undefined;
  const value = meta.value.version;
  return typeof value === "string" && value.length > 0 ? value : undefined;
});

const ASSET_REF =
  /<(?:script|link)\b[^>]*\b(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/gi;

/** True when the HTML references the given artifact-relative asset path. */
export const referencesAsset = (html: string, target: string): boolean => {
  for (const match of html.matchAll(ASSET_REF)) {
    const value = (match[1] ?? match[2] ?? match[3] ?? "")
      .trim()
      .replace(/^\.\//, "")
      .split(/[?#]/)[0];
    if (value === target) return true;
  }
  return false;
};

const withD3Version = (html: string, version: string): string =>
  html.replace(
    /<head(\s[^>]*)?>/i,
    (head) => `${head}\n<meta name="d3-version" content="${Bun.escapeHTML(version)}">`,
  );

export type AssetAttachment = {
  readonly files: Readonly<Record<string, string>>;
  readonly notices: ReadonlyArray<Diagnostic>;
  readonly attached: ReadonlyArray<string>;
};

const attachDemands = (
  demands: ReadonlyArray<AssetDemand>,
  rawHtml: string,
  files: Record<string, string>,
  d3: D3Resolver,
): Effect.Effect<Outcome<AssetAttachment>, never, never> =>
  Effect.gen(function* () {
    const notices: Array<Diagnostic> = [];
    const attached: Array<string> = [];
    const seen = new Set<string>();
    const kitIds: Array<(typeof KIT_IDS)[number]> = [];
    let wantsD3 = false;

    for (const demand of demands) {
      const name = demand.kind === "d3" ? "d3" : `kit:${demand.id}`;
      if (seen.has(name)) continue;
      seen.add(name);
      if (demand.kind === "d3") wantsD3 = true;
      else kitIds.push(demand.id);
    }

    // Raw pages name their assets directly; resolve those references in the
    // same order the old page composer attached them (d3, then kits).
    if (referencesAsset(rawHtml, "vendor/d3.min.js")) wantsD3 = true;
    for (const id of KIT_IDS) {
      if (!seen.has(`kit:${id}`) && referencesAsset(rawHtml, KITS[id].path)) {
        seen.add(`kit:${id}`);
        kitIds.push(id);
      }
    }
    // Preserve registry order regardless of demand order.
    kitIds.sort((a, b) => KIT_IDS.indexOf(a) - KIT_IDS.indexOf(b));

    let html = rawHtml;
    if (wantsD3) {
      const resolved = yield* d3();
      if (!resolved.ok)
        return fail(
          diagnostic("canvas/d3-unavailable", resolved.problem, {
            repair: INSTALL_HINT,
          }),
        );
      files["vendor/d3.min.js"] = resolved.value.content;
      html = withD3Version(html, resolved.value.version);
      files["index.html"] = html;
      notices.push(
        diagnostic(
          "canvas/asset-attached",
          `attached the installed d3 ${resolved.value.version} at vendor/d3.min.js`,
        ),
      );
      attached.push("vendor/d3.min.js");
    }

    for (const id of kitIds) {
      const kit = KITS[id];
      files[kit.path] = kit.css;
      notices.push(
        diagnostic("canvas/asset-attached", `attached the Spectre ${kit.label} kit at ${kit.path}`),
      );
      attached.push(kit.path);
    }

    return succeed({ files, notices, attached });
  });

/**
 * Attach d3 and kit assets for a rendered plan. Pure apart from reading the
 * installed d3 package; returns the complete file map with notices.
 */
export const attachAssets = (
  plan: AttachPlan,
  files: Readonly<Record<string, string>>,
  d3: D3Resolver,
): Effect.Effect<Outcome<AssetAttachment>, never, never> => {
  const next: Record<string, string> = { ...files };
  const html = next["index.html"] ?? (plan.frame === "raw" ? (plan.html ?? "") : "");
  if (next["index.html"] === undefined && html !== "") next["index.html"] = html;
  const demands: ReadonlyArray<AssetDemand> = plan.demands;
  return attachDemands(demands, html, next, d3);
};

export type AssetsShape = {
  readonly d3: D3Resolver;
  readonly script: (name: StaticScriptName) => string;
  readonly attach: (
    plan: AttachPlan,
    files: Readonly<Record<string, string>>,
  ) => Effect.Effect<Outcome<AssetAttachment>, never, never>;
};

export class Assets extends Context.Service<Assets, AssetsShape>()("spectre/CanvasAssets") {}

/** One memoized d3 resolution per layer. */
export const assetsLayer = Layer.effect(
  Assets,
  Effect.gen(function* () {
    let memo: BundleResult | undefined;
    const d3: D3Resolver = Effect.fn("spectre.canvas.assets.d3.memo")(function* () {
      if (memo !== undefined) return memo;
      const resolved = yield* bundle();
      if (resolved.ok) memo = resolved;
      return resolved;
    });
    return {
      d3,
      script: scriptText,
      attach: (plan, files) => attachAssets(plan, files, d3),
    };
  }),
);
