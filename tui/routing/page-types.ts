/**
 * The routing page's data: the tab and row types, the pure row filters, and
 * the layout metrics every band reads. No JSX, so every table computes the
 * same columns without rendering anything.
 */
import { KNOWN_ORDER } from "../../tools/definitions/routing/index.ts";
import {
  type Draft,
  type FallbackReason,
  formatCost,
  isModelUsable,
  type Model,
  normalizeCost,
  type Profile,
  type Resolution,
} from "./data.ts";

export type TabId = "configured" | "profiles" | "allowlist" | "crosscheck" | "preview";

export const TABS: ReadonlyArray<TabId> = [
  "configured",
  "profiles",
  "allowlist",
  "crosscheck",
  "preview",
];

export type ProfileRow = {
  readonly profile: Profile;
  readonly resolution: Resolution | undefined;
};

export type EntryRow = {
  readonly alias: string;
  readonly ref: string;
  readonly priority: number;
  readonly model: Model | undefined;
  readonly problem?: string | undefined;
};

export type PageInput = {
  readonly rows: ReadonlyArray<ProfileRow>;
  readonly models: ReadonlyArray<EntryRow>;
  readonly catalogue: ReadonlyArray<Model>;
  readonly source?: string | undefined;
  readonly fallback?: FallbackReason | undefined;
  readonly sessionModel?: string | undefined;
  readonly draft: Draft;
  readonly tab?: TabId | undefined;
  readonly onTabChange?: ((tab: TabId) => void) | undefined;
  readonly selectedRow?: number | undefined;
  readonly onRowChange?: ((row: number) => void) | undefined;
  readonly selectedProfileListRow?: number | undefined;
  readonly onProfileListRowChange?: ((row: number) => void) | undefined;
  readonly selectedEntryRow?: number | undefined;
  readonly onEntryRowChange?: ((row: number) => void) | undefined;
  readonly selectedCrosscheckRow?: number | undefined;
  readonly onCrosscheckRowChange?: ((row: number) => void) | undefined;
  /** True while the directory's config is being read. */
  readonly loading?: boolean | undefined;
  readonly jevAvailable: boolean;
  readonly terminalWidth?: number | undefined;
  readonly terminalHeight?: number | undefined;
  readonly onChange: (next: Draft) => void;
  readonly onProviderChange?: ((next: Draft) => void) | undefined;
  readonly onSave: () => void;
  readonly onClose?: () => void;
};

const ORDER: ReadonlyArray<string> = KNOWN_ORDER;

export const rungsView = (rungs: ReadonlyArray<string>): string => {
  const ranked = rungs
    .filter((one) => ORDER.includes(one))
    .sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  const unranked = rungs.filter((one) => !ORDER.includes(one));
  return [...ranked, ...unranked].join(", ");
};

export const isExpensiveCost = (cost: string | undefined): boolean => {
  if (cost === undefined) return false;
  for (const match of cost.matchAll(/\$(\d+(?:\.\d+)?)/g)) {
    if (Number(match[1]) >= 1) return true;
  }
  return false;
};

export const usableEntryRows = (
  entries: ReadonlyArray<EntryRow>,
  provider: string | undefined,
): ReadonlyArray<EntryRow> =>
  entries.filter((row) => {
    if (provider !== undefined && !row.ref.startsWith(`${provider}/`)) return false;
    if (!isModelUsable(row.model, provider)) return false;
    const hash = row.ref.indexOf("#");
    const variant = hash === -1 ? undefined : row.ref.slice(hash + 1);
    if (variant !== undefined && !row.model.rungs.includes(variant)) return false;
    return true;
  });

export type CrosscheckRow = EntryRow & {
  readonly enabled: boolean;
  /** The fallback position for an enabled row; absent when the row is off. */
  readonly order: number | undefined;
};

/**
 * The crosscheck tab: enabled rows in fallback order, then every other
 * allowlist row in allowlist order. A model that is not in the allowlist is
 * not a row.
 */
export const crosscheckRows = (
  models: ReadonlyArray<EntryRow>,
  enabled: ReadonlyArray<string>,
): ReadonlyArray<CrosscheckRow> => {
  const held = new Set(enabled);
  const byAlias = new Map(models.map((one) => [one.alias, one]));
  const on = enabled.flatMap((alias) => {
    const row = byAlias.get(alias);
    return row === undefined ? [] : [{ ...row, enabled: true, order: 0 }];
  });
  const off = models
    .filter((one) => !held.has(one.alias))
    .map((one) => ({ ...one, enabled: false, order: undefined }));
  return [...on.map((one, index) => ({ ...one, order: index + 1 })), ...off];
};

export const INDENT = 2;

export type LayoutMetrics = {
  readonly modalWidth: number;
  readonly bodyHeight: number;
  readonly profileColumns: {
    readonly gutter: number;
    readonly name: number;
    readonly info: number;
    readonly effort: number;
    readonly model: number;
    readonly cost: number;
  };
  readonly profileListColumns: {
    readonly gutter: number;
    readonly name: number;
    readonly info: number;
    readonly kind: number;
    readonly status: number;
    readonly summary: number;
    readonly remove: number;
  };
  readonly entryColumns: {
    readonly gutter: number;
    readonly priority: number;
    readonly alias: number;
    readonly family: number;
    readonly rungs: number;
    readonly model: number;
    readonly cost: number;
    readonly remove: number;
  };
};

export const layoutMetrics = (input: {
  readonly terminalWidth?: number | undefined;
  readonly terminalHeight?: number | undefined;
  readonly rows: ReadonlyArray<ProfileRow>;
  readonly profiles?: ReadonlyArray<Profile> | undefined;
  readonly models: ReadonlyArray<EntryRow>;
}): LayoutMetrics => {
  const termWidth = input.terminalWidth ?? 116;
  const termHeight = input.terminalHeight ?? 40;
  const modalWidth = Math.min(116, Math.max(76, termWidth));
  const bodyHeight = Math.max(16, Math.min(34, termHeight - 14));
  const innerWidth = Math.max(60, modalWidth - 9);

  const pGutter = 2;
  const pInfo = 4;
  const maxProfileName = input.rows.reduce((max, one) => Math.max(max, one.profile.name.length), 7);
  const pName = Math.max(10, Math.min(16, maxProfileName + 1));

  const maxEffort = input.rows.reduce((max, one) => {
    const label = one.profile.effort ?? (one.profile.pinned !== undefined ? "Pinned" : "-");
    return Math.max(max, label.length);
  }, 6);
  const pEffort = Math.max(12, Math.min(15, maxEffort + 4));

  const maxProfileCost = input.rows.reduce(
    (max, one) =>
      Math.max(
        max,
        (normalizeCost(one.resolution?.cost) ?? "-").length,
        (normalizeCost(one.resolution?.crosscheckCost) ?? "-").length,
      ),
    4,
  );
  const pCost = Math.max(8, Math.min(14, maxProfileCost));
  const pGaps = 5;
  const pModel = Math.max(20, innerWidth - pGutter - pName - pInfo - pEffort - pCost - pGaps);

  const listProfiles = input.profiles ?? input.rows.map((one) => one.profile);
  const plGutter = 2;
  const plInfo = 4;
  const maxListName = listProfiles.reduce((max, one) => Math.max(max, one.name.length), 7);
  const plName = Math.max(10, Math.min(16, maxListName + 1));
  const plKind = 8;
  const plStatus = 10;
  const plRemove = 6;
  const plGaps = 6;
  const plSummary = Math.max(
    16,
    innerWidth - plGutter - plName - plInfo - plKind - plStatus - plRemove - plGaps,
  );

  const eGutter = 2;
  const ePriority = 8;
  const eRemove = 10;
  const maxAlias = input.models.reduce((max, one) => Math.max(max, one.alias.length), 5);
  const eAlias = Math.max(8, Math.min(16, maxAlias + 1));

  const maxFamily = input.models.reduce(
    (max, one) => Math.max(max, (one.model?.family ?? "-").length),
    6,
  );
  const eFamily = Math.max(8, Math.min(14, maxFamily + 1));

  const maxRungs = input.models.reduce((max, one) => {
    const text =
      one.model === undefined || one.model.rungs.length === 0 ? "-" : rungsView(one.model.rungs);
    return Math.max(max, text.length);
  }, 5);
  const eRungs = Math.max(12, Math.min(22, maxRungs + 1));

  const maxEntryCost = input.models.reduce((max, one) => {
    const text =
      one.model === undefined ? "-" : formatCost(one.model.costInput, one.model.costOutput);
    return Math.max(max, text.length);
  }, 4);
  const eCost = Math.max(6, Math.min(12, maxEntryCost));
  const eGaps = 7;
  const eModel = Math.max(
    18,
    innerWidth - eGutter - ePriority - eAlias - eFamily - eRungs - eCost - eRemove - eGaps,
  );

  return {
    modalWidth,
    bodyHeight,
    profileColumns: {
      gutter: pGutter,
      name: pName,
      info: pInfo,
      effort: pEffort,
      model: pModel,
      cost: pCost,
    },
    profileListColumns: {
      gutter: plGutter,
      name: plName,
      info: plInfo,
      kind: plKind,
      status: plStatus,
      summary: plSummary,
      remove: plRemove,
    },
    entryColumns: {
      gutter: eGutter,
      priority: ePriority,
      alias: eAlias,
      family: eFamily,
      rungs: eRungs,
      model: eModel,
      cost: eCost,
      remove: eRemove,
    },
  };
};

/**
 * What the crosscheck model control says. The resolved model is the answer a
 * session spends. A configured crosscheck that found none names the requirement
 * it asked for, so "no model" is not mistaken for "off".
 */
export const crosscheckValue = (row: ProfileRow): string => {
  const configured = row.profile.crosscheck;
  if (configured === undefined) return "None";
  const resolved = row.resolution?.crosscheck;
  if (resolved !== undefined) return resolved;
  const want = configured.effort ?? "profile effort";
  return `No model (${want})`;
};

/** What the crosscheck effort control says. */
export const crosscheckEffortValue = (row: ProfileRow): string => {
  const configured = row.profile.crosscheck;
  if (configured === undefined) return "Off";
  return configured.effort ?? "Profile effort";
};
