import { formatCents } from "./cents";

/** The public money API. Callers outside this module use this. */
export const formatMoney = (cents: number): string => formatCents(cents);
