#!/usr/bin/env node
// Mutation testing of Meridian's validators.
//
// The tests are only as good as the rules they would notice missing. This
// script weakens the validator logic one rule at a time and runs the whole
// Aiken suite against every weakened copy (a "mutant"). A mutant that every
// test still accepts "survives": some rule can be broken without any test
// failing. The run fails on every survivor that is not listed, with a reason,
// in verification/allow.txt.
//
// Mutants, in the logic only (validators up to their first test or test helper,
// lib/meridian/*.ak; comments and strings never touched):
//   cond   an element of `and { }` replaced by True; of `or { }` by False;
//          the condition of an `if` replaced by True and by False
//   cmp    `<` <-> `<=`, `>` <-> `>=`, `==` <-> `!=`
//   bound  an integer literal on a line with a comparison, plus and minus one
//   arith  `+` <-> `-`, `*` <-> `/`
//   logic  `&&` <-> `||`
//
//   node verification/mutate.mjs [--jobs N] [--only <file substring>] [--list]
//                            [--max-success N] [--json <report path>]
//
// Exit 0: every mutant killed, invalid (does not compile) or allowed.

import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname; // on-chain/
const ALLOW = join(ROOT, "verification", "allow.txt");
const argv = process.argv.slice(2);
const opt = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
const JOBS = Number(opt("--jobs", 3));
const ONLY = opt("--only", "");
const MAX_SUCCESS = opt("--max-success", "100");
const JSON_OUT = opt("--json", "");
const LIST = argv.includes("--list");

// ------------------------------------------------------------------ sources

const sources = () => {
  const files = [];
  for (const dir of ["validators", "lib/meridian"]) {
    for (const name of readdirSync(join(ROOT, dir))) if (name.endsWith(".ak")) files.push(join(ROOT, dir, name));
  }
  return files.filter((f) => f.includes(ONLY));
};

/** A line's code: its comment cut, string contents blanked (same length). */
function maskLine(line) {
  let out = "";
  for (let i = 0; i < line.length; i++) {
    if (line[i] === "/" && line[i + 1] === "/") return out + " ".repeat(line.length - i);
    if (line[i] === '"') {
      const end = line.indexOf('"', i + 1);
      const stop = end < 0 ? line.length - 1 : end;
      out += '"' + " ".repeat(Math.max(0, stop - i - 1)) + (end < 0 ? "" : '"');
      i = stop;
      continue;
    }
    out += line[i];
  }
  return out;
}

/** The validator logic of a file: everything before its first test or test helper. */
function logicEnd(lines) {
  const i = lines.findIndex((l) => /^(test |const [tu]_|fn [tu]_)/.test(l));
  return i < 0 ? lines.length : i;
}

function mutantsOf(path) {
  const src = readFileSync(path, "utf8");
  const rel = relative(ROOT, path);
  const lines = src.split("\n");
  const end = logicEnd(lines);
  // Masked text with the same offsets as `src`; non-logic and `use` lines blanked.
  let inUse = false;
  const masked = lines
    .map((l, i) => {
      if (l.startsWith("use ")) inUse = l.trimEnd().endsWith("{");
      else if (inUse && l.startsWith("}")) {
        inUse = false;
        return " ".repeat(l.length);
      }
      if (i >= end || inUse || l.startsWith("use ")) return " ".repeat(l.length);
      return maskLine(l);
    })
    .join("\n");
  const lineAt = (pos) => src.slice(0, pos).split("\n").length;
  const seen = new Map();
  const out = [];
  const add = (kind, from, to, replacement) => {
    while (from < to && /\s/.test(masked[from])) from++;
    while (to > from && /\s/.test(masked[to - 1])) to--;
    if (from >= to) return;
    const original = src.slice(from, to);
    if (original.trim() === replacement) return;
    const lost = (original.match(/\n/g) || []).length; // keep line numbers stable
    const snippet = original.replace(/\s+/g, " ").trim();
    // A key that survives edits elsewhere: the file, the line's code and the change.
    const lineStart = src.lastIndexOf("\n", from - 1) + 1;
    const lineEnd = src.indexOf("\n", from);
    const context = masked.slice(lineStart, lineEnd < 0 ? undefined : lineEnd).replace(/\s+/g, " ").trim();
    let key = kind === "cond" ? `${rel} cond: ${snippet} => ${replacement}` : `${rel} ${kind}: ${context} :: ${snippet} => ${replacement}`;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (n > 1) key += ` #${n}`;
    out.push({ file: rel, line: lineAt(from), kind, key, source: src.slice(0, from) + replacement + "\n".repeat(lost) + src.slice(to) });
  };

  // Elements of a `{ ... }` block at top level, split on commas.
  const elements = (open) => {
    const parts = [];
    let depth = 0;
    let start = open;
    for (let i = open; i < masked.length; i++) {
      const c = masked[i];
      if ("({[".includes(c)) depth++;
      else if (")}]".includes(c)) {
        if (depth === 0) {
          parts.push([start, i]);
          return parts;
        }
        depth--;
      } else if (c === "," && depth === 0) {
        parts.push([start, i]);
        start = i + 1;
      }
    }
    return parts;
  };

  // cond: and { } / or { }
  for (const m of masked.matchAll(/\b(and|or)\s*\{/g)) {
    for (const [a, b] of elements(m.index + m[0].length)) {
      if (!masked.slice(a, b).trim()) continue;
      add("cond", a, b, m[1] === "and" ? "True" : "False");
    }
  }
  // cond: if <condition> {
  for (const m of masked.matchAll(/\bif\s+([^\n{]+?)\s*\{/g)) {
    const a = m.index + m[0].indexOf(m[1]);
    add("cond", a, a + m[1].length, "True");
    add("cond", a, a + m[1].length, "False");
  }
  // cmp, logic, arith: operators with a space on both sides (never generics, -> or |>).
  const swaps = { "<=": "<", "<": "<=", ">=": ">", ">": ">=", "==": "!=", "!=": "==", "&&": "||", "||": "&&", "+": "-", "-": "+", "*": "/", "/": "*" };
  const kindOf = (op) => (["<", "<=", ">", ">=", "==", "!="].includes(op) ? "cmp" : op === "&&" || op === "||" ? "logic" : "arith");
  for (const m of masked.matchAll(/ (<=|>=|==|!=|&&|\|\||<|>|\+|-|\*|\/) /g)) {
    const op = m[1];
    const at = m.index + 1;
    add(kindOf(op), at, at + op.length, swaps[op]);
  }
  // bound: integer literals on a line that compares
  let offset = 0;
  masked.split("\n").forEach((line) => {
    if (/ (<=|>=|==|!=|<|>) /.test(line)) {
      for (const m of line.matchAll(/(?<![\w#.])(\d+)(?![\w.])/g)) {
        const at = offset + m.index;
        const v = BigInt(m[1]);
        add("bound", at, at + m[1].length, String(v + 1n));
        if (v > 0n) add("bound", at, at + m[1].length, String(v - 1n));
      }
    }
    offset += line.length + 1;
  });
  return out;
}

// --------------------------------------------------------------------- runs

const allowed = new Map(
  existsSync(ALLOW)
    ? readFileSync(ALLOW, "utf8")
        .split("\n")
        .filter((l) => l.trim() && !l.startsWith("#"))
        .map((l) => {
          const [key, reason = ""] = l.split(" -- ");
          return [key.trim(), reason.trim()];
        })
    : [],
);

function check(dir) {
  return new Promise((resolve) => {
    const p = spawn("aiken", ["check", "--seed", "42", "--max-success", MAX_SUCCESS], { cwd: dir });
    let output = "";
    p.stdout.on("data", (d) => (output += d));
    p.stderr.on("data", (d) => (output += d));
    const timer = setTimeout(() => p.kill("SIGKILL"), 300_000);
    p.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) return resolve("survived");
      // Tests ran and some failed: killed. Otherwise the mutant does not compile.
      resolve(/"failed": [1-9]|\bFAIL\b/.test(output) ? "killed" : "invalid");
    });
  });
}

const mutants = sources().flatMap(mutantsOf);
if (LIST) {
  for (const m of mutants) console.log(`${m.file}:${m.line} ${m.key}`);
  console.log(`${mutants.length} mutants`);
  process.exit(0);
}

console.log(`${mutants.length} mutants, ${JOBS} jobs`);
const base = await check(ROOT);
if (base !== "survived") {
  console.error("The unmutated suite does not pass: fix it first.");
  process.exit(2);
}

const workdirs = Array.from({ length: JOBS }, () => {
  const dir = mkdtempSync(join(tmpdir(), "meridian-mutant-"));
  cpSync(ROOT, dir, { recursive: true, filter: (s) => !s.includes("/verification/") });
  return dir;
});
const results = [];
let next = 0;
let done = 0;
await Promise.all(
  workdirs.map(async (dir) => {
    while (next < mutants.length) {
      const m = mutants[next++];
      const target = join(dir, m.file);
      const original = readFileSync(target, "utf8");
      writeFileSync(target, m.source);
      const verdict = await check(dir);
      writeFileSync(target, original);
      results.push({ file: m.file, line: m.line, kind: m.kind, key: m.key, verdict });
      done++;
      if (verdict === "survived") console.log(`  SURVIVED ${m.file}:${m.line} ${m.key}`);
      if (done % 25 === 0) console.log(`  ${done}/${mutants.length}`);
    }
  }),
);
workdirs.forEach((d) => rmSync(d, { recursive: true, force: true }));

const count = (v) => results.filter((r) => r.verdict === v).length;
const survivors = results.filter((r) => r.verdict === "survived");
const unexplained = survivors.filter((r) => !allowed.has(r.key));
const valid = results.length - count("invalid");
const score = valid ? (100 * (count("killed") + survivors.length - unexplained.length)) / valid : 100;
console.log(
  `\n${results.length} mutants: ${count("killed")} killed, ${survivors.length} survived ` +
    `(${survivors.length - unexplained.length} allowed), ${count("invalid")} did not compile. ` +
    `Score ${score.toFixed(1)}%`,
);
if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify({ score, results }, null, 2));
for (const r of unexplained.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)) {
  console.log(`UNEXPLAINED ${r.file}:${r.line} ${r.key}`);
}
process.exit(unexplained.length ? 1 : 0);
