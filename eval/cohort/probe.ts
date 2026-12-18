import { join } from "node:path";

interface ProbeInput {
  readonly arm: "cues" | "no-cues";
  readonly pluginDir: string;
}

interface ReadyHealth {
  readonly kind: "ready";
  readonly binary: string;
  readonly version: string;
}

interface PolicyModule {
  readonly contextRule: (health: ReadyHealth) => string;
  readonly cueOfRule: (health: ReadyHealth, rule: string) => boolean | undefined;
  readonly MOMENTS: string;
}

interface ContractModule {
  readonly CONTRACT: { readonly rule: string };
}

const TICK = "`";
const DOLLAR = "$";
const READY_ANCHOR = `${TICK}${DOLLAR}{CONTRACT.rule}\\n\\n${DOLLAR}{MOMENTS}${TICK}`;
const POLICY_RELATIVE = "tools/definitions/search/policy.ts";

const run = async (): Promise<void> => {
  const raw = Bun.argv[2];
  if (raw === undefined) throw new Error("cue probe requires a JSON payload argument");
  const input = JSON.parse(raw) as ProbeInput;

  const policy = (await import(join(input.pluginDir, POLICY_RELATIVE))) as PolicyModule;
  const contract = (await import(join(input.pluginDir, "tools/definitions/search/contract.ts"))) as
    | ContractModule
    | undefined;
  if (contract === undefined) throw new Error("staged contract module did not load");

  const ready: ReadyHealth = { kind: "ready", binary: "ripwire", version: "0.7.2" };
  const rule = policy.contextRule(ready);
  const cue = policy.cueOfRule(ready, rule);
  const findings: Array<string> = [];

  if (input.arm === "cues") {
    if (cue !== true) {
      findings.push(`cues arm: cueOfRule(ready, rule) expected true, got ${String(cue)}`);
    }
    if (!rule.includes(policy.MOMENTS)) {
      findings.push("cues arm: the shaped ready rule omitted the MOMENTS block");
    }
    if (rule !== `${contract.CONTRACT.rule}\n\n${policy.MOMENTS}`) {
      findings.push("cues arm: the shaped ready rule is not the contract rule plus MOMENTS");
    }
  } else {
    if (cue !== false) {
      findings.push(`no-cues arm: cueOfRule(ready, rule) expected false, got ${String(cue)}`);
    }
    if (rule !== contract.CONTRACT.rule) {
      findings.push("no-cues arm: the shaped ready rule is not the bare CONTRACT.rule");
    }
    if (rule.includes(policy.MOMENTS)) {
      findings.push("no-cues arm: the shaped ready rule still carries the MOMENTS block");
    }
    const source = await Bun.file(join(input.pluginDir, POLICY_RELATIVE)).text();
    if (source.includes(READY_ANCHOR)) {
      findings.push(
        "no-cues arm: the staged policy still interpolates MOMENTS in the ready branch",
      );
    }
    if (!source.includes("const MOMENTS = [")) {
      findings.push("no-cues arm: the staged policy dropped the MOMENTS declaration");
    }
  }

  console.log(JSON.stringify({ ok: findings.length === 0, arm: input.arm, cue, rule, findings }));
};

await run();
