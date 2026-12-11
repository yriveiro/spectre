/**
 * A fresh process that waits on a job started by another process. The test
 * runner spawns this file, so its fallback work only runs when the completed
 * job marker is missing.
 */

import { Effect, type Schema } from "effect";
import { waitJob } from "#tools/jobs";

const [raw, counter, out] = process.argv.slice(2);
if (raw === undefined || counter === undefined || out === undefined) {
  throw new Error("fresh-wait needs <data> <counter> <out>");
}

let spawns = 0;
const data = JSON.parse(raw) as { readonly job: string; readonly input: Schema.Json };

try {
  const value = await Effect.runPromise(
    waitJob(data, () =>
      Effect.promise(async () => {
        spawns += 1;
        await Bun.write(counter, String(Number(await Bun.file(counter).text()) + 1));
        return { at: "child" };
      }),
    ),
  );
  await Bun.write(out, JSON.stringify({ ok: true, value, spawns }));
} catch (error) {
  await Bun.write(
    out,
    JSON.stringify({
      ok: false,
      message: error instanceof Error ? error.message : String(error),
      spawns,
    }),
  );
}
