import { usePlugin } from "@opencode/plugin/tui";
import type { ResolvedTheme } from "@opencode/theme/tui";
import { type KeyEvent, type RGBA, TextAttributes } from "@opentui/core";
import { type JSX, useRenderer } from "@opentui/solid";
import { createSignal } from "solid-js";
import { FILE_NAME, JEV_MODEL, judgeRef } from "../../tools/definitions/routing/index.ts";
import { bindKeyboard, field, h, type Palette, palette, show } from "../render.ts";
import { applied, type Edit } from "./controls.tsx";
import { crosscheckEffortPicker, crosscheckModelPicker } from "./controls-crosscheck.tsx";
import { effortPicker } from "./controls-effort.tsx";
import { isProviderAvailable, modelPicker, pinPicker } from "./controls-models.tsx";
import { addProfilePrompt, preview } from "./controls-preview.tsx";
import { profileInfo, removeProfilePicker } from "./controls-profiles.tsx";
import { providerPicker, removeModelPicker } from "./controls-provider.tsx";
import {
  type Draft,
  type FallbackReason,
  isCustomProfile,
  isProfileEnabled,
  type Model,
  type Profile,
} from "./data.ts";
import {
  cell,
  costCell,
  entryRow,
  indentedLine,
  modelCell,
  profileListRow,
  profileRow,
} from "./page-bands.tsx";
import { dispatchModalKey, providerBar, selectionBar, stepRow, stepTab } from "./page-modal.tsx";
import {
  type CrosscheckRow,
  crosscheckRows,
  type EntryRow,
  INDENT,
  type LayoutMetrics,
  layoutMetrics,
  type PageInput,
  type ProfileRow,
  type TabId,
  usableEntryRows,
} from "./page-types.ts";

type WarningItem = {
  readonly tone: "warning" | "error";
  readonly text: string;
};

const warningsOf = (input: {
  readonly loading: boolean | undefined;
  readonly source: string | undefined;
  readonly fallback: FallbackReason | undefined;
  readonly directory: string;
  readonly problems: ReadonlyArray<string>;
}): ReadonlyArray<WarningItem> => {
  const items: Array<WarningItem> = [];
  if (input.loading !== true) {
    if (input.fallback === "empty-models") {
      items.push({
        tone: "warning",
        text: `No models configured in ${input.source ?? FILE_NAME} — using defaults from current session model.`,
      });
    } else if (input.fallback === "unavailable-models") {
      items.push({
        tone: "warning",
        text: `No configured models in ${input.source ?? FILE_NAME} are available in this session — using defaults from current session model.`,
      });
    } else if (input.fallback === "missing-file" || input.source === undefined) {
      items.push({
        tone: "warning",
        text: `No ${FILE_NAME} found in ${input.directory} — using defaults from current session model.`,
      });
    }
  }
  for (const problem of input.problems) {
    items.push({ tone: "error", text: problem });
  }
  return items;
};

const warningsSection = (
  colors: Palette,
  warnings: ReadonlyArray<WarningItem>,
): JSX.Element | null => {
  if (warnings.length === 0) return null;
  return h(
    "box",
    { flexDirection: "column", width: "100%" },
    h(
      "text",
      { fg: colors.warning, attributes: TextAttributes.BOLD, wrapMode: "none" },
      "Warnings:",
    ),
    ...warnings.map((item) =>
      h(
        "box",
        { flexDirection: "row", paddingLeft: INDENT, paddingRight: 1, gap: 1, width: "100%" },
        h(
          "text",
          { flexShrink: 0, fg: item.tone === "error" ? colors.red : colors.warning },
          "• ⚠",
        ),
        h(
          "text",
          {
            fg: item.tone === "error" ? colors.red : colors.warning,
            flexGrow: 1,
            flexShrink: 1,
            minWidth: 0,
            wrapMode: "word",
          },
          item.text,
        ),
      ),
    ),
  );
};

const tabBar = (input: {
  readonly colors: Palette;
  readonly active: TabId;
  readonly configuredCount: number;
  readonly profileCount: number;
  readonly allowCount: number;
  readonly crosscheckCount: number;
  readonly onSelect: (tab: TabId) => void;
}): JSX.Element => {
  const items: ReadonlyArray<{ readonly id: TabId; readonly label: string }> = [
    { id: "configured", label: `Configured (${input.configuredCount})` },
    { id: "profiles", label: `Profiles (${input.profileCount})` },
    { id: "allowlist", label: `Allowlist (${input.allowCount})` },
    { id: "crosscheck", label: `Crosscheck (${input.crosscheckCount})` },
    { id: "preview", label: "Preview" },
  ];

  return h(
    "box",
    {
      flexDirection: "row",
      justifyContent: "space-between",
      flexShrink: 0,
      backgroundColor: input.colors.insetBg,
      border: ["bottom"],
      borderColor: input.colors.border,
      paddingLeft: 3,
      paddingRight: 3,
      paddingTop: 1,
      paddingBottom: 1,
    },
    h(
      "box",
      { flexDirection: "row", gap: 2, flexShrink: 0 },
      ...items.map((item) => {
        const selected = item.id === input.active;
        return h(
          "box",
          {
            paddingLeft: 1,
            paddingRight: 1,
            backgroundColor: selected ? input.colors.modalBg : undefined,
            onMouseUp: () => input.onSelect(item.id),
          },
          h(
            "text",
            {
              fg: selected ? input.colors.cyan : input.colors.muted,
              attributes: selected ? TextAttributes.BOLD : TextAttributes.NONE,
              wrapMode: "none",
            },
            selected ? `▸ ${item.label}` : `  ${item.label}`,
          ),
        );
      }),
    ),
  );
};

const section = (
  colors: Palette,
  caption: string | undefined,
  head: ReadonlyArray<JSX.Element>,
  body: JSX.Element,
): JSX.Element =>
  h(
    "box",
    { flexDirection: "column", width: "100%", gap: 1 },
    caption !== undefined ? h("text", { fg: colors.muted, wrapMode: "word" }, caption) : null,
    h(
      "box",
      {
        flexDirection: "row",
        columnGap: 1,
        width: "100%",
        paddingTop: 1,
        paddingBottom: 1,
        border: ["bottom"],
        borderColor: colors.border,
      },
      head,
    ),
    body,
  );

const headerCells = {
  profiles: (
    colors: Palette,
    cols: LayoutMetrics["profileColumns"],
  ): ReadonlyArray<JSX.Element> => [
    cell(cols.gutter, () => "", colors.blue),
    cell(cols.info, () => "Info", colors.blue),
    cell(cols.name, () => "Profile", colors.blue),
    modelCell(cols.model, () => "Model", colors.blue),
    cell(cols.effort, () => "Effort", colors.blue),
    costCell(cols.cost, () => "Cost", colors.blue),
  ],
  profileList: (
    colors: Palette,
    cols: LayoutMetrics["profileListColumns"],
  ): ReadonlyArray<JSX.Element> => [
    cell(cols.gutter, () => "", colors.blue),
    cell(cols.info, () => "Info", colors.blue),
    cell(cols.name, () => "Profile", colors.blue),
    cell(cols.kind, () => "Kind", colors.blue),
    cell(cols.status, () => "Status", colors.blue),
    modelCell(cols.summary, () => "When to use", colors.blue),
    cell(cols.remove, () => "Remove", colors.blue),
  ],
  entries: (
    colors: Palette,
    cols: LayoutMetrics["entryColumns"],
    mode: "allowlist" | "crosscheck",
  ): ReadonlyArray<JSX.Element> => [
    cell(cols.gutter, () => "", colors.blue),
    cell(cols.priority, () => "Priority", colors.blue),
    cell(cols.alias, () => "Alias", colors.blue),
    cell(cols.family, () => "Family", colors.blue),
    cell(cols.rungs, () => "Rungs", colors.blue),
    modelCell(cols.model, () => "Model", colors.blue),
    costCell(cols.cost, () => "Cost", colors.blue),
    cell(cols.remove, () => (mode === "crosscheck" ? "Crosscheck" : "Remove"), colors.blue),
  ],
};

const footerButton = (input: {
  readonly key: string;
  readonly label: string;
  readonly hoverKeyColor: RGBA;
  readonly textColor: RGBA;
  readonly mutedColor: RGBA;
  readonly onPress: () => void;
}): JSX.Element => {
  const [hovered, setHovered] = createSignal(false);
  return h(
    "text",
    {
      fg: () => (hovered() ? input.hoverKeyColor : input.textColor),
      attributes: TextAttributes.BOLD,
      wrapMode: "none",
      onMouseOver: () => setHovered(true),
      onMouseOut: () => setHovered(false),
      onMouseUp: input.onPress,
    },
    `${input.key} `,
    h(
      "span",
      {
        style: () => ({
          fg: hovered() ? input.textColor : input.mutedColor,
        }),
      },
      input.label,
    ),
  );
};

const previewTab = (
  colors: Palette,
  theme: ResolvedTheme,
  draft: Draft,
  catalogue: ReadonlyArray<Model>,
): JSX.Element =>
  h(
    "box",
    { flexDirection: "column", gap: 1, width: "100%" },
    h(
      "box",
      {
        flexDirection: "column",
        width: "100%",
        border: true,
        borderStyle: "rounded",
        borderColor: colors.border,
        backgroundColor: colors.insetBg,
        paddingLeft: 2,
        paddingRight: 2,
        paddingTop: 1,
        paddingBottom: 1,
      },
      preview({ theme, draft, models: catalogue }),
    ),
    h(
      "text",
      { fg: colors.muted, wrapMode: "word" },
      "The page writes nothing by itself. Press Enter to write spectre.json.",
    ),
  );

const activeTabBody = (input: {
  readonly tab: TabId;
  readonly colors: Palette;
  readonly theme: ResolvedTheme;
  readonly metrics: LayoutMetrics;
  readonly rows: ReadonlyArray<ProfileRow>;
  readonly models: ReadonlyArray<EntryRow>;
  readonly catalogue: ReadonlyArray<Model>;
  readonly draft: Draft;
  readonly selectedRow: () => number;
  readonly selectedProfileListRow: () => number;
  readonly selectedEntryRow: () => number;
  readonly selectedCrosscheckRow: () => number;
  readonly crosscheckRows: ReadonlyArray<CrosscheckRow>;
  readonly actions: (
    row: ProfileRow,
    index: number,
  ) => {
    readonly effort: () => void;
    readonly pin: () => void;
    readonly crosscheck: () => void;
    readonly crosscheckEffort: () => void;
    readonly info: () => void;
    readonly selectRow: () => void;
  };
  readonly profileListActions: (
    profile: Profile,
    index: number,
  ) => {
    readonly toggle: () => void;
    readonly info: () => void;
    readonly remove: () => void;
    readonly selectRow: () => void;
  };
  readonly entryActions: (
    row: EntryRow,
    index: number,
  ) => {
    readonly up: () => void;
    readonly down: () => void;
    readonly remove: () => void;
    readonly selectRow: () => void;
  };
  readonly crosscheckActions: (
    row: CrosscheckRow,
    index: number,
  ) => {
    readonly enabled: boolean;
    readonly up: (() => void) | undefined;
    readonly down: (() => void) | undefined;
    readonly toggle: () => void;
    readonly selectRow: () => void;
  };
}): JSX.Element => {
  const { colors, theme, metrics } = input;
  if (input.tab === "profiles") {
    const list = h(
      "box",
      { flexDirection: "column", width: "100%", gap: 1 },
      () =>
        input.draft.profiles.map((profile, index) =>
          profileListRow(
            colors,
            metrics.profileListColumns,
            profile,
            index === input.selectedProfileListRow(),
            input.profileListActions(profile, index),
          ),
        ),
      show(
        () => input.draft.profiles.length === 0,
        () => indentedLine(colors.muted, "No profiles yet"),
      ),
    );
    return section(
      colors,
      "Enable or disable default profiles, or add and remove custom profiles.",
      headerCells.profileList(colors, metrics.profileListColumns),
      list,
    );
  }
  if (input.tab === "allowlist") {
    const entries = h(
      "box",
      { flexDirection: "column", width: "100%", gap: 1 },
      () =>
        input.models.map((row, index) =>
          entryRow(
            colors,
            metrics.entryColumns,
            row,
            index === input.selectedEntryRow(),
            "allowlist",
            row.priority,
            input.entryActions(row, index),
          ),
        ),
      show(
        () => input.models.length === 0,
        () => indentedLine(colors.muted, "No entries yet"),
      ),
    );
    return section(
      colors,
      "Priority is the explicit order. The resolver spends the first model that fits, from the top. K/J or the arrows move the selected entry.",
      headerCells.entries(colors, metrics.entryColumns, "allowlist"),
      entries,
    );
  }
  if (input.tab === "crosscheck") {
    const entries = h(
      "box",
      { flexDirection: "column", width: "100%", gap: 1 },
      () =>
        input.crosscheckRows.map((row, index) =>
          entryRow(
            colors,
            metrics.entryColumns,
            row,
            index === input.selectedCrosscheckRow(),
            "crosscheck",
            row.order,
            input.crosscheckActions(row, index),
          ),
        ),
      show(
        () => input.crosscheckRows.length === 0,
        () => indentedLine(colors.muted, "No models in the allowlist yet"),
      ),
    );
    return section(
      colors,
      "The resolver tries the enabled models in this order and takes the first from another family that meets the crosscheck effort. Space toggles, K/J or the arrows move.",
      headerCells.entries(colors, metrics.entryColumns, "crosscheck"),
      entries,
    );
  }
  if (input.tab === "preview") {
    return previewTab(colors, theme, input.draft, input.catalogue);
  }
  const profiles = h(
    "box",
    { flexDirection: "column", width: "100%", gap: 1 },
    () =>
      input.rows.map((row, index) =>
        profileRow(
          colors,
          metrics.profileColumns,
          row,
          index === input.selectedRow(),
          input.actions(row, index),
        ),
      ),
    show(
      () => input.rows.length === 0,
      () => indentedLine(colors.muted, "No profiles yet"),
    ),
  );
  return section(colors, undefined, headerCells.profiles(colors, metrics.profileColumns), profiles);
};

export const page = (input: PageInput): JSX.Element => {
  const context = usePlugin();
  let liveRenderer: typeof context.renderer | undefined = context.renderer;
  try {
    const fromSolid = useRenderer();
    if (fromSolid) liveRenderer = fromSolid;
  } catch {
    liveRenderer = context.renderer;
  }
  const theme =
    typeof context.theme.surface === "function" ? context.theme.surface("dialog") : context.theme;
  const colors = palette(context.theme, theme);
  const dialog = context.ui.dialog;
  const activeTab: TabId = input.tab ?? "configured";
  const configuredRows = input.rows.filter((one) => isProfileEnabled(one.profile));
  const customProfiles = input.draft.profiles.filter(isCustomProfile);
  const [selectedRow, setSelectedRow] = createSignal(input.selectedRow ?? 0);
  const [selectedProfileListRow, setSelectedProfileListRow] = createSignal(
    input.selectedProfileListRow ?? 0,
  );
  const [selectedEntryRow, setSelectedEntryRow] = createSignal(input.selectedEntryRow ?? 0);
  const [selectedCrosscheckRow, setSelectedCrosscheckRow] = createSignal(
    input.selectedCrosscheckRow ?? 0,
  );
  const jevAvailable = input.jevAvailable;
  const jevEnabled = jevAvailable && input.draft.judge !== undefined;
  const jevModel = input.draft.judge?.model ?? JEV_MODEL;
  const providerAvailable = isProviderAvailable(input.draft.provider, input.catalogue);
  const usableModels = usableEntryRows(input.models, input.draft.provider);
  const crosscheckList = crosscheckRows(usableModels, input.draft.crosscheck);
  const warnings = warningsOf({
    loading: input.loading,
    source: input.source,
    fallback: input.fallback,
    directory: input.draft.directory,
    problems: input.draft.problems,
  });

  const metrics = layoutMetrics({
    terminalWidth: input.terminalWidth ?? context.renderer?.width ?? liveRenderer?.width,
    terminalHeight: input.terminalHeight ?? context.renderer?.height ?? liveRenderer?.height,
    rows: configuredRows,
    profiles: input.draft.profiles,
    models: usableModels,
  });

  const close = () => {
    if (input.onClose) input.onClose();
    else dialog.clear();
  };

  const run = (open: () => Promise<Edit | undefined>): void => {
    void open().then(
      (edit) => {
        if (edit?.kind === "provider") {
          const next = applied(input.draft, edit);
          if (input.onProviderChange) input.onProviderChange(next);
          else input.onChange(next);
          return;
        }
        input.onChange(edit !== undefined ? applied(input.draft, edit) : input.draft);
      },
      (problem: unknown) => {
        context.ui.toast.show({
          title: "The control stopped",
          message: problem instanceof Error ? problem.message : String(problem),
          variant: "error",
        });
      },
    );
  };

  const openAddModel = (): void => {
    run(() => modelPicker({ dialog, draft: input.draft, models: input.catalogue }));
  };

  const openAddProfile = (): void => {
    run(() => addProfilePrompt({ dialog, draft: input.draft, models: input.catalogue }));
  };

  const removeEntryByAlias = (alias: string): void => {
    input.onChange(applied(input.draft, { kind: "remove-model", alias }));
  };

  const removeCustomProfileByName = (name: string): void => {
    input.onChange(applied(input.draft, { kind: "remove-profile", profile: name }));
  };

  const toggleProfileByName = (name: string): void => {
    input.onChange(applied(input.draft, { kind: "toggle-profile", profile: name }));
  };

  const triggerRemoveModel = (): void => {
    if (activeTab === "allowlist") {
      const row = usableModels[selectedEntryRow()] ?? usableModels[0];
      if (row !== undefined) {
        removeEntryByAlias(row.alias);
      }
      return;
    }
    run(() => removeModelPicker({ dialog, draft: input.draft, models: input.catalogue }));
  };

  const triggerRemoveProfile = (): void => {
    const selected = input.draft.profiles[selectedProfileListRow()];
    if (selected !== undefined && isCustomProfile(selected)) {
      removeCustomProfileByName(selected.name);
      return;
    }
    run(() => removeProfilePicker({ dialog, draft: input.draft }));
  };

  const openProfileInfo = (row: ProfileRow | undefined): void => {
    if (row === undefined) return;
    run(() =>
      profileInfo({
        dialog,
        profile: row.profile,
        resolution: row.resolution,
        draft: input.draft,
        models: input.catalogue,
      }),
    );
  };

  const openProfileListInfo = (profile: Profile | undefined): void => {
    if (profile === undefined) return;
    const matched = configuredRows.find((one) => one.profile.name === profile.name);
    openProfileInfo({ profile, resolution: matched?.resolution });
  };

  const openProviderPicker = (): void => {
    run(() => providerPicker({ dialog, draft: input.draft, models: input.catalogue }));
  };

  const toggleSelected = (): void => {
    if (activeTab === "profiles") {
      const target = input.draft.profiles[selectedProfileListRow()];
      if (target !== undefined) toggleProfileByName(target.name);
      return;
    }
    if (activeTab === "crosscheck") {
      const row = crosscheckList[selectedCrosscheckRow()];
      if (row !== undefined)
        input.onChange(applied(input.draft, { kind: "toggle-crosscheck", alias: row.alias }));
    }
  };

  bindKeyboard(context.renderer, (event: KeyEvent) =>
    dispatchModalKey(event, {
      saveAndClose: () => {
        input.onSave();
        close();
      },
      close,
      moveTab: (delta) => {
        input.onTabChange?.(stepTab(activeTab, delta));
      },
      moveRow: (delta) => {
        if (activeTab === "configured") {
          const next = stepRow(selectedRow(), configuredRows.length, delta);
          setSelectedRow(next);
          input.onRowChange?.(next);
          return;
        }
        if (activeTab === "profiles") {
          const next = stepRow(selectedProfileListRow(), input.draft.profiles.length, delta);
          setSelectedProfileListRow(next);
          input.onProfileListRowChange?.(next);
          return;
        }
        if (activeTab === "allowlist") {
          const next = stepRow(selectedEntryRow(), usableModels.length, delta);
          setSelectedEntryRow(next);
          input.onEntryRowChange?.(next);
          return;
        }
        if (activeTab === "crosscheck") {
          const next = stepRow(selectedCrosscheckRow(), crosscheckList.length, delta);
          setSelectedCrosscheckRow(next);
          input.onCrosscheckRowChange?.(next);
        }
      },
      moveModel: (delta) => {
        if (activeTab === "allowlist") {
          const row = usableModels[selectedEntryRow()];
          if (row !== undefined)
            input.onChange(applied(input.draft, { kind: "move-model", alias: row.alias, delta }));
          return;
        }
        if (activeTab === "crosscheck") {
          const row = crosscheckList[selectedCrosscheckRow()];
          if (row?.enabled === true)
            input.onChange(
              applied(input.draft, { kind: "move-crosscheck", alias: row.alias, delta }),
            );
        }
      },
      addModel:
        activeTab === "profiles"
          ? openAddProfile
          : activeTab === "crosscheck"
            ? undefined
            : openAddModel,
      removeModel:
        activeTab === "profiles"
          ? triggerRemoveProfile
          : activeTab === "crosscheck"
            ? undefined
            : triggerRemoveModel,
      toggleProfile: toggleSelected,
      openInfo: () => {
        if (activeTab === "configured") {
          openProfileInfo(configuredRows[selectedRow()]);
          return;
        }
        if (activeTab === "profiles") {
          openProfileListInfo(input.draft.profiles[selectedProfileListRow()]);
        }
      },
    }),
  );

  const actions = (row: ProfileRow, index: number) => ({
    effort: () =>
      run(() =>
        effortPicker({ dialog, draft: input.draft, models: input.catalogue, profile: row.profile }),
      ),
    pin: () =>
      run(() =>
        pinPicker({ dialog, draft: input.draft, models: input.catalogue, profile: row.profile }),
      ),
    crosscheck: () =>
      run(() =>
        crosscheckModelPicker({
          dialog,
          draft: input.draft,
          models: input.catalogue,
          profile: row.profile,
        }),
      ),
    crosscheckEffort: () =>
      run(() =>
        crosscheckEffortPicker({
          dialog,
          draft: input.draft,
          models: input.catalogue,
          profile: row.profile,
        }),
      ),
    info: () => openProfileInfo(row),
    selectRow: () => {
      setSelectedRow(index);
      input.onRowChange?.(index);
    },
  });

  const profileListActions = (profile: Profile, index: number) => ({
    toggle: () => toggleProfileByName(profile.name),
    info: () => openProfileListInfo(profile),
    remove: () => removeCustomProfileByName(profile.name),
    selectRow: () => {
      setSelectedProfileListRow(index);
      input.onProfileListRowChange?.(index);
    },
  });

  const entryActions = (row: EntryRow, index: number) => ({
    up: () =>
      input.onChange(applied(input.draft, { kind: "move-model", alias: row.alias, delta: -1 })),
    down: () =>
      input.onChange(applied(input.draft, { kind: "move-model", alias: row.alias, delta: 1 })),
    remove: () => removeEntryByAlias(row.alias),
    selectRow: () => {
      setSelectedEntryRow(index);
      input.onEntryRowChange?.(index);
    },
  });

  const crosscheckActions = (row: CrosscheckRow, index: number) => ({
    enabled: row.enabled,
    toggle: () =>
      input.onChange(applied(input.draft, { kind: "toggle-crosscheck", alias: row.alias })),
    up: row.enabled
      ? () =>
          input.onChange(
            applied(input.draft, { kind: "move-crosscheck", alias: row.alias, delta: -1 }),
          )
      : undefined,
    down: row.enabled
      ? () =>
          input.onChange(
            applied(input.draft, { kind: "move-crosscheck", alias: row.alias, delta: 1 }),
          )
      : undefined,
    selectRow: () => {
      setSelectedCrosscheckRow(index);
      input.onCrosscheckRowChange?.(index);
    },
  });

  const body = h(
    "scrollbox",
    {
      width: "100%",
      height: metrics.bodyHeight,
      flexGrow: 1,
      minHeight: 0,
      paddingLeft: 3,
      paddingRight: 3,
      paddingTop: 1,
      paddingBottom: 1,
      contentOptions: { flexDirection: "column", gap: 1, width: "100%" },
      focused: () => true,
    },
    activeTabBody({
      tab: activeTab,
      colors,
      theme,
      metrics,
      rows: configuredRows,
      models: usableModels,
      catalogue: input.catalogue,
      draft: input.draft,
      selectedRow,
      selectedProfileListRow,
      selectedEntryRow,
      selectedCrosscheckRow,
      crosscheckRows: crosscheckList,
      actions,
      profileListActions,
      entryActions,
      crosscheckActions,
    }),
  );

  return h(
    "box",
    {
      flexDirection: "column",
      width: "100%",
      flexGrow: 1,
      minWidth: 0,
      minHeight: 0,
      border: true,
      borderStyle: "rounded",
      borderColor: colors.borderOuter,
      backgroundColor: colors.modalBg,
    },
    h(
      "box",
      {
        flexDirection: "column",
        width: "100%",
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
        { flexDirection: "row", justifyContent: "space-between", width: "100%" },
        h("text", { fg: colors.text, attributes: TextAttributes.BOLD }, "Routing"),
        h("text", { fg: colors.teal, onMouseUp: close }, "Esc"),
      ),
      field(theme, "Config", () => input.source ?? "None"),
      show(
        () => input.loading === true,
        () => indentedLine(colors.muted, `Reading ${input.draft.directory}…`),
      ),
      providerBar({
        colors,
        provider: input.draft.provider,
        usingDefaults: input.fallback !== undefined || input.source === undefined,
        available: providerAvailable,
        onOpen: openProviderPicker,
      }),
      selectionBar({
        colors,
        sessionModel: input.sessionModel,
        jevModel,
        enabled: jevEnabled,
        available: jevAvailable,
        onToggle: () => {
          if (!jevAvailable) {
            context.ui.toast.show({
              title: "Routing",
              message: `Connect the provider of ${judgeRef(jevModel)} to enable the Jev judge`,
              variant: "warning",
            });
            return;
          }
          input.onChange(applied(input.draft, { kind: "judge", enabled: !jevEnabled }));
        },
      }),
      warningsSection(colors, warnings),
    ),
    tabBar({
      colors,
      active: activeTab,
      configuredCount: configuredRows.length,
      profileCount: input.draft.profiles.length,
      allowCount: usableModels.length,
      crosscheckCount: crosscheckList.filter((one) => one.enabled).length,
      onSelect: (next) => input.onTabChange?.(next),
    }),
    body,
    h(
      "box",
      {
        flexDirection: "row",
        justifyContent: "space-between",
        width: "100%",
        flexShrink: 0,
        backgroundColor: colors.insetBg,
        border: ["top"],
        borderColor: colors.border,
        paddingLeft: 3,
        paddingRight: 3,
      },
      h(
        "box",
        { flexDirection: "row", gap: 3 },
        footerButton({
          key: "Enter",
          label: "Write it",
          hoverKeyColor: colors.green,
          textColor: colors.text,
          mutedColor: colors.muted,
          onPress: () => input.onSave(),
        }),
        show(
          () => activeTab === "profiles" || activeTab === "crosscheck",
          () =>
            footerButton({
              key: "Space",
              label: activeTab === "crosscheck" ? "Toggle crosscheck" : "Toggle",
              hoverKeyColor: colors.green,
              textColor: colors.text,
              mutedColor: colors.muted,
              onPress: toggleSelected,
            }),
        ),
        show(
          () => activeTab === "profiles",
          () =>
            footerButton({
              key: "+",
              label: "Add profile",
              hoverKeyColor: colors.cyan,
              textColor: colors.text,
              mutedColor: colors.muted,
              onPress: openAddProfile,
            }),
        ),
        show(
          () => activeTab === "allowlist" || activeTab === "configured",
          () =>
            footerButton({
              key: "+",
              label: "Add model",
              hoverKeyColor: colors.cyan,
              textColor: colors.text,
              mutedColor: colors.muted,
              onPress: openAddModel,
            }),
        ),
        show(
          () => activeTab === "profiles" && customProfiles.length > 0,
          () =>
            footerButton({
              key: "-",
              label: "Remove profile",
              hoverKeyColor: colors.red,
              textColor: colors.text,
              mutedColor: colors.muted,
              onPress: triggerRemoveProfile,
            }),
        ),
        show(
          () =>
            (activeTab === "allowlist" || activeTab === "configured") && usableModels.length > 0,
          () =>
            footerButton({
              key: "-",
              label: "Remove model",
              hoverKeyColor: colors.red,
              textColor: colors.text,
              mutedColor: colors.muted,
              onPress: triggerRemoveModel,
            }),
        ),
        show(
          () => activeTab === "configured" && configuredRows.length > 0,
          () =>
            footerButton({
              key: "i",
              label: "Profile info",
              hoverKeyColor: colors.teal,
              textColor: colors.text,
              mutedColor: colors.muted,
              onPress: () => openProfileInfo(configuredRows[selectedRow()]),
            }),
        ),
        show(
          () => activeTab === "profiles" && input.draft.profiles.length > 0,
          () =>
            footerButton({
              key: "i",
              label: "Profile info",
              hoverKeyColor: colors.teal,
              textColor: colors.text,
              mutedColor: colors.muted,
              onPress: () => openProfileListInfo(input.draft.profiles[selectedProfileListRow()]),
            }),
        ),
      ),
      footerButton({
        key: "Esc",
        label: "Close",
        hoverKeyColor: colors.red,
        textColor: colors.text,
        mutedColor: colors.muted,
        onPress: close,
      }),
    ),
  );
};
