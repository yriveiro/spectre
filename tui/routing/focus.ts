/**
 * The focus rule the routing modals share: the marker rests on the current
 * row when it is available, otherwise on the first available row, and `up`
 * and `down` walk only the available rows, wrapping at the ends. One
 * definition, so the effort and provider lists cannot drift apart.
 */

/** The indices a list can rest on: the available rows, in order. */
export const enabledIndicesOf = (
  rows: ReadonlyArray<{ readonly available: boolean }>,
): ReadonlyArray<number> => rows.flatMap((row, index) => (row.available ? [index] : []));

/** Where the marker starts: the current available row, else the first available. */
export const initialFocusedIndex = (
  rows: ReadonlyArray<{ readonly available: boolean; readonly current: boolean }>,
): number => {
  const enabled = enabledIndicesOf(rows);
  const current = rows.findIndex((row) => row.current && row.available);
  if (current !== -1) return current;
  return enabled[0] ?? 0;
};

/**
 * A stepper over the enabled indices: `delta` of `1` moves down, `-1` moves
 * up, wrapping at the ends, and a list with nothing available stays put.
 */
export const makeStepFocus = (
  enabled: ReadonlyArray<number>,
  get: () => number,
  set: (index: number) => void,
): ((delta: number) => void) => {
  return (delta: number): void => {
    if (enabled.length === 0) return;
    const current = enabled.indexOf(get());
    const next = current === -1 ? 0 : (current + delta + enabled.length) % enabled.length;
    const target = enabled[next];
    if (target !== undefined) set(target);
  };
};
