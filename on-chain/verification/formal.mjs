#!/usr/bin/env node
// Runs the Quint model of Meridian (formal/meridian.qnt):
//   1. the safety invariants must hold on every simulated trace;
//   2. each reachability check must be violated (the model really reaches a
//      repaid note, a claim and a reserve pull), so safety is not vacuous.
//
//   node verification/formal.mjs [--samples N] [--steps N] [--seed S]
//
// Uses `npx @informalsystems/quint` with the Rust simulator.

import { spawnSync } from "node:child_process";

const opt = (name, dflt) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : dflt;
};
const SAMPLES = opt("--samples", "5000");
const STEPS = opt("--steps", "30");
const SEED = opt("--seed", String(Date.now() % 1_000_000));

const MODEL = "formal/meridian.qnt";
const REACH = ["neverRepaid", "neverClaimed", "neverPulled"];

function run(invariant, samples) {
  const r = spawnSync(
    "npx",
    [
      "-y", "@informalsystems/quint@0.35.0", "run", MODEL,
      "--backend=rust",
      `--invariant=${invariant}`,
      `--max-steps=${STEPS}`,
      `--max-samples=${samples}`,
      `--seed=${SEED}`,
    ],
    { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
  );
  const out = (r.stdout || "") + (r.stderr || "");
  if (out.includes("[ok] No violation found")) return { violated: false, out };
  if (out.includes("[violation]")) return { violated: true, out };
  console.error(out.slice(-4000));
  throw new Error(`quint failed on ${invariant}`);
}

let failed = false;
console.log(`seed ${SEED}, ${SAMPLES} traces of up to ${STEPS} steps`);

const safety = run("safety", SAMPLES);
if (safety.violated) {
  failed = true;
  console.log("✗ safety VIOLATED. Counterexample:");
  console.log(safety.out.slice(-6000));
} else {
  console.log("✓ safety holds (conservation, paid ≤ cap, units = sold, vault solvent, refunds always possible, snapshots ≤ acc, only allow-listed holders, no negatives)");
}

for (const inv of REACH) {
  const r = run(inv, "2000");
  if (r.violated) console.log(`✓ reachable: ${inv.replace("never", "")}`);
  else {
    failed = true;
    console.log(`✗ ${inv} never violated: the model does not reach that state, safety may be vacuous`);
  }
}

process.exit(failed ? 1 : 0);
