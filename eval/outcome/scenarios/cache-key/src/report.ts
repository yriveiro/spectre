import { memo } from "./cache";

export type Options = { limit: number };

export const report = memo((options: Options) => `rows:${options.limit}`);
