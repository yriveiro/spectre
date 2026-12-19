const DEFINITIONS = `${import.meta.dir}/../../tools/definitions`;

export const declaredToolNames = async (): Promise<Array<string>> => {
  const names: Array<string> = [];
  for await (const path of new Bun.Glob("**/*.ts").scan({ cwd: DEFINITIONS })) {
    const source = await Bun.file(`${DEFINITIONS}/${path}`).text();
    for (const match of source.matchAll(/name:\s*"([A-Za-z][A-Za-z0-9]*)",/g)) {
      const [, name] = match;
      if (name === undefined) continue;
      const tail = source.slice(match.index, match.index + 1200);
      if (/namespace:\s*"spectre"/.test(tail)) names.push(name);
    }
  }
  return names.toSorted();
};
