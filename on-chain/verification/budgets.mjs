#!/usr/bin/env node
// Budget snapshot: execution units (cpu/mem) of each action's happy path and
// the size of each compiled validator, compared against budgets.json.
//
// A change that makes an action more than TOLERANCE more expensive (or a
// validator bigger) fails, so cost regressions are reviewed, not discovered on
// mainnet. Cheaper is fine but reported, so the snapshot can be refreshed.
//
//   node verification/budgets.mjs            # compare (exit 1 on regression)
//   node verification/budgets.mjs --update   # rewrite budgets.json
//
// Needs `aiken` on PATH; run from on-chain/.

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const TOLERANCE = 0.05;
const SNAPSHOT = "verification/budgets.json";

// One happy-path test per redeemer: the cost a real transaction pays.
const ACTIONS = {
  CreateNote: "create_note_ok",
  Buy: "buy_ok",
  CloseFunding: "close_funding_ok",
  Deposit: "deposit_ok",
  PullReserve: "pull_reserve_ok",
  Claim: "claim_ok",
  Refund: "refund_ok_after_the_deadline",
  Release: "release_after_full_repayment",
  Seize: "seize_on_default_into_the_trustee",
  UnitsTransfer: "transfer_to_allowlisted_investors_with_split",
  AddPledge: "add_pledge_by_a_guarantor",
  ClosePosition: "close_position_after_repayment",
  CloseVault: "close_vault_of_a_repaid_note",
};

function runChecks() {
  let out;
  try {
    out = execFileSync("aiken", ["check", "--seed", "42"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (e) {
    console.error("aiken check failed; fix the tests first.");
    process.exit(2);
  }
  const report = JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1));
  const byTitle = new Map();
  for (const m of report.modules) for (const t of m.tests) byTitle.set(t.title, t);
  return byTitle;
}

function measure() {
  const tests = runChecks();
  const actions = {};
  for (const [action, title] of Object.entries(ACTIONS)) {
    const t = tests.get(title);
    if (!t || !t.execution_units) {
      console.error(`missing happy-path test ${title} for ${action}`);
      process.exit(2);
    }
    actions[action] = { cpu: t.execution_units.cpu, mem: t.execution_units.mem };
  }
  const blueprint = JSON.parse(readFileSync("plutus.json", "utf8"));
  const sizes = {};
  for (const v of blueprint.validators) {
    const name = v.title.replace(/\.(mint|spend|withdraw|publish|else)$/, "");
    sizes[name] = v.compiledCode.length / 2;
  }
  return { tolerance: TOLERANCE, actions, sizes };
}

const now = measure();

if (process.argv.includes("--update") || !existsSync(SNAPSHOT)) {
  writeFileSync(SNAPSHOT, JSON.stringify(now, null, 2) + "\n");
  console.log(`wrote ${SNAPSHOT}`);
  process.exit(0);
}

const base = JSON.parse(readFileSync(SNAPSHOT, "utf8"));
let regressions = 0;
const row = (label, before, after) => {
  if (before === undefined) {
    console.log(`  NEW   ${label}: ${after}`);
    return;
  }
  const delta = (after - before) / before;
  const pct = (delta * 100).toFixed(1).padStart(6);
  if (delta > TOLERANCE) {
    regressions++;
    console.log(`  WORSE ${label}: ${before} -> ${after} (${pct}%)`);
  } else if (delta < -TOLERANCE) {
    console.log(`  BETTER ${label}: ${before} -> ${after} (${pct}%) — run --update`);
  } else {
    console.log(`  ok    ${label}: ${after} (${pct}%)`);
  }
};
for (const [a, v] of Object.entries(now.actions)) {
  row(`${a} cpu`, base.actions[a]?.cpu, v.cpu);
  row(`${a} mem`, base.actions[a]?.mem, v.mem);
}
for (const [n, s] of Object.entries(now.sizes)) row(`${n} bytes`, base.sizes[n], s);

if (regressions) {
  console.log(`${regressions} budget regression(s) beyond ${TOLERANCE * 100}%.`);
  process.exit(1);
}
console.log("budgets within tolerance.");
