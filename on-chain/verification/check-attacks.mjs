#!/usr/bin/env node
// Traceability check between spec/attacks.md and the on-chain tests.
//
// Fails when:
//   - an attack ID has no test,
//   - an attack names a test that does not exist,
//   - an attack ID is used twice,
//   - a negative mutation test (`m_*` marked `fail`) is in no attack row,
//     so every adversarial test states which attack it stands for.
//
// Run from on-chain/:  node verification/check-attacks.mjs

import { readFileSync, readdirSync } from "node:fs";

const SPEC = "../spec/attacks.md";
const VALIDATORS = "validators";

const tests = new Map(); // name -> { fail, file }
for (const f of readdirSync(VALIDATORS).filter((f) => f.endsWith(".ak"))) {
  const src = readFileSync(`${VALIDATORS}/${f}`, "utf8");
  for (const m of src.matchAll(/^test\s+([a-z0-9_]+)\s*\(([^)]*)\)\s*(fail)?/gm)) {
    tests.set(m[1], { fail: Boolean(m[3]), file: f });
  }
}

const problems = [];
const seenIds = new Set();
const referenced = new Set();
for (const line of readFileSync(SPEC, "utf8").split("\n")) {
  const id = line.match(/^\|\s*(ATK-\d+)\s*\|/);
  if (!id) continue;
  if (seenIds.has(id[1])) problems.push(`${id[1]} is listed twice`);
  seenIds.add(id[1]);
  const cells = line.split("|");
  const names = [...cells[cells.length - 2].matchAll(/`([a-z0-9_]+)`/g)].map((m) => m[1]);
  if (names.length === 0) problems.push(`${id[1]} has no test`);
  for (const n of names) {
    referenced.add(n);
    if (!tests.has(n)) problems.push(`${id[1]} names unknown test \`${n}\``);
  }
}

for (const [name, t] of tests) {
  if (name.startsWith("m_") && t.fail && !referenced.has(name)) {
    problems.push(`negative test \`${name}\` (${t.file}) is in no attack row`);
  }
}

console.log(`${seenIds.size} attacks, ${referenced.size} tests referenced, ${tests.size} tests in total.`);
if (problems.length) {
  for (const p of problems) console.log(`  ✗ ${p}`);
  process.exit(1);
}
console.log("every attack is tested and every negative mutation test is catalogued.");
