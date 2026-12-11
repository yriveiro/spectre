import { realpath } from "node:fs/promises";
import { resolve } from "node:path";

/** Resolves symlinks and dot segments, falling back to a lexical resolve when the path does not exist. */
export const canonicalPath = async (path: string): Promise<string> => {
  try {
    return await realpath(path);
  } catch {
    return resolve(path);
  }
};
