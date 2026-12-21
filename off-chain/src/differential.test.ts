// Differential tests: the off-chain builders against the compiled scripts.
//
// fast-check generates random notes and random sequences of actions (buy,
// close, deposit, pull the reserve, claim, transfer, refund, let time pass),
// including invalid ones: buyers who never passed KYC, transfers to them,
// deposits past the cap, refunds of a closed note, buys after the deadline.
// Each action is judged three ways:
//
//   1. an independent model (plain bigint arithmetic, written from spec §5,
//      not from the builders) says whether it must be accepted and what it
//      must do;
//   2. the real off-chain code builds it (src/meridian.ts, src/cip113/units.ts);
//   3. an in-memory ledger (testing/memory-chain.ts) runs the real compiled
//      scripts on it and applies it.
//
// The model and the chain must agree on the verdict, and after every accepted
// action on the whole state: vault datum and balance, every holding, the
// reserve, the treasury, each wallet. Stablecoin supply is conserved
// throughout. A second suite lies to the builders (stale or forged datums)
// and checks that the scripts, not the builders, reject the result.
//
// DIFF_RUNS / DIFF_STEPS raise the search (the nightly job uses more).

import { slotStart } from "@contracts-library/meshjs";
import fc from "fast-check";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buyParts113, claimParts113, closePositionParts113, refundParts113, transferParts113 } from "./cip113/units.js";
import { mint, output, spend, validity, referenceInput } from "@meshsdk/core";

import {
  BPS,
  closeFundingParts,
  closeVaultParts,
  maxDeposit,
  settleParts,
  findPledges,
  meridianScript,
  nftName,
  pledgeParts,
  R,
  releaseParts,
  valueOf,
  createNoteParts,
  depositParts,
  findReserve,
  type NoteTerms,
  pullReserveParts,
  SCALE,
  type VaultDatum,
} from "./meridian.js";
import { seedOf } from "./deploy.js";
import { type Actor, makeWorld, run, type World } from "./testing/harness.js";

const RUNS = Number(process.env.DIFF_RUNS ?? 20);
const STEPS = Number(process.env.DIFF_STEPS ?? 15);
const SLACK_MS = 6_000; // builder safety margins around deadlines (untilBefore keeps 2 s)

let w: World;
/** Accepted / rejected count per action kind, over every run. */
const stats = new Map<string, { accepted: number; rejected: number }>();

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2026, 11, 1) });
  w = await makeWorld({ investors: 3 });
}, 120_000);

afterAll(() => {
  vi.useRealTimers();
});

const advance = (ms: number) => vi.setSystemTime(Date.now() + ms);

// ---------------------------------------------------------------- the model

type Holding = { units: bigint; snapshot: bigint };

type Model = {
  terms: NoteTerms;
  stage: "funding" | "active";
  sold: bigint;
  raised: bigint;
  acc: bigint;
  paid: bigint;
  vault: bigint; // stablecoin in the vault
  reserve: bigint; // stablecoin in the reserve
  treasury: bigint; // treasury stablecoin
  holdings: Map<string, Holding[]>; // by owner pkh
  wallet: Map<string, bigint>; // stablecoin by owner address
  closed: boolean; // the vault was closed (F-02): nothing more can happen
};

const capOf = (m: Model) => (m.raised * m.terms.capBps) / BPS;
const owed = (m: Model, h: Holding) => (h.units * (m.acc - h.snapshot)) / SCALE;
const sortH = (hs: Holding[]) =>
  [...hs].sort((a, b) => (a.units === b.units ? Number(a.snapshot - b.snapshot) : Number(a.units - b.units)));

// --------------------------------------------------------------- the actions

type Action =
  | { kind: "buy"; who: number; units: number }
  | { kind: "close" }
  | { kind: "deposit"; amount: number }
  | { kind: "pull" }
  | { kind: "claim"; who: number }
  | { kind: "transfer"; from: number; to: number; units: number }
  | { kind: "refund"; who: number }
  | { kind: "repay" } // a deposit of exactly what is left up to the cap
  | { kind: "closePosition"; who: number }
  | { kind: "closeVault" }
  | { kind: "wait"; ms: number };

// who: 0..2 the KYC'd investors, 3 the outsider.
const actionArb: fc.Arbitrary<Action> = fc.oneof(
  { weight: 5, arbitrary: fc.record({ kind: fc.constant("buy" as const), who: fc.nat(3), units: fc.integer({ min: 1, max: 30 }) }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant("close" as const) }) },
  { weight: 4, arbitrary: fc.record({ kind: fc.constant("deposit" as const), amount: fc.integer({ min: 1, max: 40_000 }) }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant("pull" as const) }) },
  { weight: 4, arbitrary: fc.record({ kind: fc.constant("claim" as const), who: fc.nat(3) }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant("transfer" as const), from: fc.nat(3), to: fc.nat(3), units: fc.integer({ min: 1, max: 30 }) }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant("refund" as const), who: fc.nat(3) }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant("wait" as const), ms: fc.integer({ min: 1_000, max: 120_000 }) }) },
);

// Scenarios are shaped like a note's life, so the search reaches every stage:
// some purchases (mostly by KYC'd investors), then either a close followed by
// revenue, reserve pulls, claims and transfers, or an abandoned raise followed
// by refunds; with random (possibly invalid) actions mixed in throughout.
const buyArb = fc.record({
  kind: fc.constant("buy" as const),
  who: fc.oneof({ weight: 6, arbitrary: fc.nat(2) }, { weight: 1, arbitrary: fc.constant(3) }),
  units: fc.integer({ min: 1, max: 30 }),
});
const activeArb: fc.Arbitrary<Action> = fc.oneof(
  { weight: 4, arbitrary: fc.record({ kind: fc.constant("deposit" as const), amount: fc.integer({ min: 1, max: 40_000 }) }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant("pull" as const) }) },
  { weight: 4, arbitrary: fc.record({ kind: fc.constant("claim" as const), who: fc.nat(3) }) },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant("transfer" as const),
      from: fc.nat(2),
      to: fc.oneof({ weight: 5, arbitrary: fc.nat(2) }, { weight: 1, arbitrary: fc.constant(3) }),
      units: fc.integer({ min: 1, max: 6 }),
    }),
  },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant("wait" as const), ms: fc.integer({ min: 5_000, max: 200_000 }) }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant("repay" as const) }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant("closePosition" as const), who: fc.nat(3) }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant("closeVault" as const) }) },
  { weight: 1, arbitrary: actionArb },
);
const scenarioArb = (steps: number): fc.Arbitrary<Action[]> =>
  fc
    .tuple(
      fc.array(buyArb, { minLength: 1, maxLength: 5 }),
      fc.oneof({ weight: 4, arbitrary: fc.constant("close" as const) }, { weight: 1, arbitrary: fc.constant("abandon" as const) }),
      fc.array(activeArb, { minLength: 1, maxLength: steps }),
      fc.array(fc.record({ kind: fc.constant("refund" as const), who: fc.nat(3) }), { minLength: 1, maxLength: 4 }),
      fc.integer({ min: 20_000, max: 200_000 }),
      fc.boolean(),
    )
    .map(([buys, path, tail, refunds, firstWait, finish]): Action[] => {
      // Half the notes run to the end: repaid, every holder closes, the vault closes (F-02).
      const ending: Action[] = [
        { kind: "repay" },
        ...[0, 1, 2, 3].map((who) => ({ kind: "closePosition" as const, who })),
        ...[0, 1, 2].map((who) => ({ kind: "closePosition" as const, who })),
        { kind: "closeVault" },
      ];
      return path === "close"
        ? // Every closed note lets some time pass and tries a reserve pull early on.
          [...buys, { kind: "close" }, { kind: "wait", ms: firstWait }, { kind: "pull" }, ...tail, ...(finish ? ending : [])]
        : // An abandoned raise: every buyer tries a refund, plus random ones; then the vault closes.
          [
            ...buys,
            { kind: "wait", ms: 400_000 },
            ...buys.map((b) => ({ kind: "refund" as const, who: b.who })),
            ...refunds,
            ...tail.slice(0, 3),
            { kind: "closeVault" },
          ];
    });

const termsArb = fc.record({
  unitPrice: fc.integer({ min: 1, max: 5_000 }),
  maxUnits: fc.integer({ min: 1, max: 80 }),
  capBps: fc.integer({ min: 10_000, max: 15_000 }),
  reserveBps: fc.oneof({ weight: 1, arbitrary: fc.constant(0) }, { weight: 4, arbitrary: fc.integer({ min: 100, max: 3_000 }) }),
  fundingMs: fc.integer({ min: 60_000, max: 300_000 }),
  termMs: fc.integer({ min: 60_000, max: 600_000 }),
});

// ------------------------------------------------------------ chain readers

async function holdingsOf(noteId: string, pkh: string) {
  return w.holdings(noteId, pkh);
}

async function snapshotChain(noteId: string, everyone: Actor[]) {
  const v = await w.vault(noteId);
  const reserveUtxo = await findReserve(w.chain, w.dep, noteId);
  const reserve = reserveUtxo
    ? BigInt(reserveUtxo.output.amount.find((a) => a.unit === w.stable)?.quantity ?? "0")
    : 0n;
  const holdings = new Map<string, Holding[]>();
  for (const a of everyone) {
    holdings.set(a.pkh, (await holdingsOf(noteId, a.pkh)).map((h) => ({ units: h.datum.units, snapshot: h.datum.snapshot })));
  }
  const vaultStable = BigInt(v.utxo.output.amount.find((a) => a.unit === w.stable)?.quantity ?? "0");
  return { v: v.datum, vaultStable, reserve, holdings };
}

async function totalStable(): Promise<bigint> {
  return w.chain.all().flatMap((u) => u.output.amount).filter((a) => a.unit === w.stable)
    .reduce((s, a) => s + BigInt(a.quantity), 0n);
}

/** Run parts as `who`; true if the ledger accepted them, false if anything rejected them. */
async function attempt(who: Actor, build: () => Parameters<typeof run>[1] | Promise<Parameters<typeof run>[1]>) {
  try {
    const parts = await build();
    await run(who.ctx, parts);
    return { ok: true as const };
  } catch (e) {
    if (process.env.DIFF_VERBOSE) console.log("rejected:", e instanceof Error ? `${e.constructor.name}: ${e.message.slice(0, 300)}` : e);
    return { ok: false as const, error: e instanceof Error ? `${e.constructor.name}: ${e.message}` : String(e) };
  }
}

// ------------------------------------------------------------ one scenario

async function scenario(t: fc.Infer<typeof termsArb>, actions: Action[]) {
  const people = [...w.investors, w.outsider];
  const now = Date.now();
  const terms: NoteTerms = {
    issuer: w.issuer.pkh,
    stablePolicy: w.stablePolicy,
    stableName: w.stableName,
    unitPrice: BigInt(t.unitPrice),
    maxUnits: BigInt(t.maxUnits),
    capBps: BigInt(t.capBps),
    reserveBps: BigInt(t.reserveBps),
    fundingDeadline: now + t.fundingMs,
    maturity: now + t.fundingMs + t.termMs,
    recovery: now + t.fundingMs + 2 * t.termMs,
  };
  const { parts, noteId } = createNoteParts({
    dep: w.dep, refScripts: w.c.refScripts,
    seed: await seedOf(w.issuer.ctx),
    terms,
    validFrom: slotStart(w.builder, now - 2_000),
  });
  await run(w.issuer.ctx, parts);

  const supply = await totalStable();
  const treasuryStart = await w.stableOf(w.dep.treasury.address);
  const m: Model = {
    terms, stage: "funding", sold: 0n, raised: 0n, acc: 0n, paid: 0n, vault: 0n, reserve: 0n,
    treasury: treasuryStart,
    holdings: new Map(people.map((p) => [p.pkh, []])),
    wallet: new Map(),
    closed: false,
  };
  for (const p of [w.issuer, ...people]) m.wallet.set(p.address, await w.stableOf(p.address));
  let reserveStart = 0;
  const log: string[] = [];

  for (const a of actions) {
    const t0 = Date.now();
    const nearDeadline = Math.abs(t0 - terms.fundingDeadline) < SLACK_MS;
    let expected: boolean | "either";
    let result: { ok: boolean; error?: string };
    const v = m.closed ? (undefined as never) : await w.vault(noteId);
    const refs = await w.refs();
    const kycd = (i: number) => i < w.investors.length;

    switch (a.kind) {
      case "buy": {
        const who = people[a.who];
        const u = BigInt(a.units);
        const valid = !m.closed && m.stage === "funding" && kycd(a.who) && m.sold + u <= terms.maxUnits && t0 < terms.fundingDeadline;
        expected = valid && nearDeadline ? "either" : valid;
        result = await attempt(who, () => buyParts113({ ...w.c, vaultUtxo: v.utxo, vault: v.datum, units: u, owner: who.pkh, ...refs }));
        if (result.ok) {
          const cost = u * terms.unitPrice;
          m.sold += u;
          m.vault += cost;
          m.wallet.set(who.address, m.wallet.get(who.address)! - cost);
          m.holdings.get(who.pkh)!.push({ units: u, snapshot: 0n });
        }
        break;
      }
      case "close": {
        const valid = !m.closed && m.stage === "funding" && m.sold > 0n && t0 < terms.fundingDeadline;
        expected = valid && nearDeadline ? "either" : valid;
        const validFrom = slotStart(w.builder, t0 - 1_000);
        result = await attempt(w.issuer, async () => closeFundingParts({
          dep: w.dep, refScripts: w.c.refScripts, vaultUtxo: v.utxo, vault: v.datum, settings: w.dep.settings,
          settingsUtxo: refs.settingsUtxo, treasuryUtxo: await w.treasuryUtxo(), validFrom,
        }));
        if (result.ok) {
          const raised = m.sold * terms.unitPrice;
          const reserve = (raised * terms.reserveBps) / BPS;
          const fee = (raised * 150n) / (2n * BPS);
          m.stage = "active";
          m.raised = raised;
          m.vault = 0n;
          m.reserve = reserve;
          m.treasury += fee;
          m.wallet.set(w.issuer.address, m.wallet.get(w.issuer.address)! + raised - reserve - fee);
          reserveStart = validFrom;
        }
        break;
      }
      case "repay":
      case "deposit": {
        const amount =
          a.kind === "deposit" ? BigInt(a.amount) : !m.closed && m.stage === "active" ? maxDeposit(v.datum, w.dep.settings) : 1n;
        const fee = (amount * 50n) / BPS;
        const net = amount - fee;
        const valid = !m.closed && m.stage === "active" && net > 0n && m.paid + net <= capOf(m);
        expected = valid;
        result = await attempt(w.issuer, async () => depositParts({
          dep: w.dep, refScripts: w.c.refScripts, vaultUtxo: v.utxo, vault: v.datum, amount, settings: w.dep.settings,
          settingsUtxo: refs.settingsUtxo, treasuryUtxo: await w.treasuryUtxo(),
        }));
        if (result.ok) {
          const issueTotal = (m.raised * 150n) / BPS;
          const tail = m.paid + net === capOf(m) ? issueTotal - issueTotal / 2n : 0n;
          m.acc += (net * SCALE) / m.sold;
          m.paid += net;
          m.vault += net;
          m.treasury += fee + tail;
          m.wallet.set(w.issuer.address, m.wallet.get(w.issuer.address)! - amount - tail);
        }
        break;
      }
      case "pull": {
        // The model computes the vested amount itself (linear, floor), from spec §5.
        const validFrom = slotStart(w.builder, t0 - 1_000);
        const total = (m.raised * terms.reserveBps) / BPS;
        const span = BigInt(terms.maturity - reserveStart);
        const elapsed = BigInt(Math.min(Math.max(validFrom - reserveStart, 0), terms.maturity - reserveStart));
        const vested = span > 0n ? (total * elapsed) / span : total;
        const releasable = m.reserve - (total - vested);
        const room = capOf(m) - m.paid;
        const pulled = releasable < room ? releasable : room;
        const valid = !m.closed && m.stage === "active" && m.reserve > 0n && pulled > 0n;
        expected = valid;
        let reported = 0n;
        result = await attempt(w.investors[0], async () => {
          const vesting = await findReserve(w.chain, w.dep, noteId);
          if (!vesting) throw new Error("no reserve");
          const r = pullReserveParts({ dep: w.dep, refScripts: w.c.refScripts, vaultUtxo: v.utxo, vault: v.datum, vestingUtxo: vesting, settingsUtxo: refs.settingsUtxo, validFrom });
          reported = r.pulled;
          return r.parts;
        });
        if (result.ok) {
          expect(reported, "the builder pulls what the model says has vested").toBe(pulled);
          m.reserve -= pulled;
          m.vault += pulled;
          m.acc += (pulled * SCALE) / m.sold;
          m.paid += pulled;
        }
        break;
      }
      case "claim": {
        const who = people[a.who];
        const hs = m.closed ? [] : await holdingsOf(noteId, who.pkh);
        const valid = !m.closed && m.stage === "active" && hs.length > 0;
        expected = valid;
        result = hs.length ? { ok: true } : { ok: false, error: "no holding" };
        for (const h of hs) {
          const vNow = await w.vault(noteId);
          const want = (h.datum.units * ((m.acc) - h.datum.snapshot)) / SCALE;
          let payout = -1n;
          const r = await attempt(who, () => {
            const built = claimParts113({ ...w.c, vaultUtxo: vNow.utxo, vault: vNow.datum, holding: h.utxo, position: h.datum, ownerAddress: who.address, ...refs });
            payout = built.payout;
            return built.parts;
          });
          if (!r.ok) { result = r; break; }
          expect(payout, "builder payout = model payout").toBe(want);
          m.vault -= want;
          m.wallet.set(who.address, m.wallet.get(who.address)! + want);
          const mh = m.holdings.get(who.pkh)!.find((x) => x.units === h.datum.units && x.snapshot === h.datum.snapshot)!;
          mh.snapshot = m.acc;
        }
        break;
      }
      case "transfer": {
        const from = people[a.from];
        const to = people[a.to];
        const [h] = m.closed ? [] : await holdingsOf(noteId, from.pkh);
        const u = BigInt(a.units);
        const valid = !m.closed && !!h && u <= h.datum.units && kycd(a.to);
        expected = valid;
        result = h
          ? await attempt(from, () => transferParts113({ ...w.c, holding: h.utxo, position: h.datum, units: u, to: to.pkh, ...refs }))
          : { ok: false, error: "no holding" };
        if (result.ok) {
          const list = m.holdings.get(from.pkh)!;
          const i = list.findIndex((x) => x.units === h.datum.units && x.snapshot === h.datum.snapshot);
          const [moved] = list.splice(i, 1);
          if (moved.units > u) list.push({ units: moved.units - u, snapshot: moved.snapshot });
          m.holdings.get(to.pkh)!.push({ units: u, snapshot: moved.snapshot });
        }
        break;
      }
      case "refund": {
        const who = people[a.who];
        const [h] = m.closed ? [] : await holdingsOf(noteId, who.pkh);
        const valid = !m.closed && m.stage === "funding" && !!h && t0 >= terms.fundingDeadline;
        expected = valid && nearDeadline ? "either" : valid;
        result = h
          ? await attempt(who, () => refundParts113({
              ...w.c, vaultUtxo: v.utxo, vault: v.datum, holding: h.utxo, position: h.datum,
              ownerAddress: who.address, validFrom: slotStart(w.builder, t0 - 1_000), ...refs,
            }))
          : { ok: false, error: "no holding" };
        if (result.ok) {
          const back = h.datum.units * terms.unitPrice;
          m.sold -= h.datum.units;
          m.vault -= back;
          m.wallet.set(who.address, m.wallet.get(who.address)! + back);
          const list = m.holdings.get(who.pkh)!;
          list.splice(list.findIndex((x) => x.units === h.datum.units && x.snapshot === h.datum.snapshot), 1);
        }
        break;
      }
      case "closePosition": {
        const who = people[a.who];
        const [h] = m.closed ? [] : await holdingsOf(noteId, who.pkh);
        const valid = !m.closed && m.stage === "active" && m.paid >= capOf(m) && !!h;
        expected = valid;
        let payout = -1n;
        result = h
          ? await attempt(who, () => {
              const built = closePositionParts113({ ...w.c, vaultUtxo: v.utxo, vault: v.datum, holding: h.utxo, position: h.datum, ownerAddress: who.address, ...refs });
              payout = built.payout;
              return built.parts;
            })
          : { ok: false, error: "no holding" };
        if (result.ok) {
          const want = (h.datum.units * (m.acc - h.datum.snapshot)) / SCALE;
          expect(payout, "builder payout = model payout").toBe(want);
          m.sold -= h.datum.units;
          m.vault -= want;
          m.wallet.set(who.address, m.wallet.get(who.address)! + want);
          const list = m.holdings.get(who.pkh)!;
          list.splice(list.findIndex((x) => x.units === h.datum.units && x.snapshot === h.datum.snapshot), 1);
        }
        break;
      }
      case "closeVault": {
        const ended = (m.stage === "active" && m.paid >= capOf(m)) || (m.stage === "funding" && t0 >= terms.fundingDeadline);
        const valid = !m.closed && m.sold === 0n && ended;
        expected = valid && m.stage === "funding" && nearDeadline ? "either" : valid;
        result = await attempt(w.issuer, async () =>
          closeVaultParts({ dep: w.dep, refScripts: w.c.refScripts, vaultUtxo: v.utxo, settingsUtxo: refs.settingsUtxo, validFrom: slotStart(w.builder, t0 - 1_000) }),
        );
        if (result.ok) {
          // The rounding dust goes back to the issuer with the vault's ADA.
          m.wallet.set(w.issuer.address, m.wallet.get(w.issuer.address)! + m.vault);
          m.vault = 0n;
          m.closed = true;
        }
        break;
      }
      case "wait": {
        advance(a.ms);
        expected = true;
        result = { ok: true };
        break;
      }
    }

    log.push(`${JSON.stringify(a)} → ${result.ok ? "accepted" : `rejected (${result.error?.slice(0, 120)})`}`);
    const st = stats.get(a.kind) ?? { accepted: 0, rejected: 0 };
    st[result.ok ? "accepted" : "rejected"]++;
    stats.set(a.kind, st);
    if (expected !== "either") {
      expect(result.ok, `verdict differs from the model\n${log.join("\n")}`).toBe(expected);
    }

    // State: chain = model.
    const where = `\n${log.join("\n")}`;
    if (m.closed) {
      // F-02: the vault and its NFT are gone; nothing is left locked.
      await expect(w.vault(noteId), `vault still there${where}`).rejects.toThrow();
      for (const p of people) expect(await holdingsOf(noteId, p.pkh), `holding left${where}`).toHaveLength(0);
      for (const [addr, bal] of m.wallet) expect(await w.stableOf(addr), `wallet ${addr.slice(0, 20)}${where}`).toBe(bal);
      expect(await totalStable(), `supply${where}`).toBe(supply);
      continue;
    }
    const s = await snapshotChain(noteId, people);
    expect(s.v.sold, `sold${where}`).toBe(m.sold);
    expect(s.v.stage.kind, `stage${where}`).toBe(m.stage);
    if (s.v.stage.kind === "active") {
      expect(s.v.stage.acc, `acc${where}`).toBe(m.acc);
      expect(s.v.stage.paid, `paid${where}`).toBe(m.paid);
      expect(s.v.stage.raised, `raised${where}`).toBe(m.raised);
      expect(m.paid <= capOf(m), `paid ≤ cap${where}`).toBe(true);
    }
    expect(s.vaultStable, `vault balance${where}`).toBe(m.vault);
    expect(s.reserve, `reserve${where}`).toBe(m.reserve);
    expect(await w.stableOf(w.dep.treasury.address), `treasury${where}`).toBe(m.treasury);
    for (const p of people) {
      expect(sortH(s.holdings.get(p.pkh)!), `holdings of ${p.name}${where}`).toEqual(sortH(m.holdings.get(p.pkh)!));
      if (!w.investors.includes(p)) expect(s.holdings.get(p.pkh)!.length, `outsider holds units${where}`).toBe(0);
    }
    for (const [addr, bal] of m.wallet) expect(await w.stableOf(addr), `wallet ${addr.slice(0, 20)}${where}`).toBe(bal);
    // The vault can always pay every holder what they are owed.
    const owedAll = [...m.holdings.values()].flat().reduce((s2, h) => s2 + (m.stage === "active" ? owed(m, h) : 0n), 0n);
    expect(m.vault >= owedAll, `vault solvent${where}`).toBe(true);
    // No stablecoin is created or destroyed.
    expect(await totalStable(), `supply${where}`).toBe(supply);
  }
  return log;
}

describe("differential: off-chain builders vs compiled scripts", () => {
  it(`random notes and action sequences (${RUNS} runs × ${STEPS} steps)`, async () => {
    await fc.assert(
      fc.asyncProperty(termsArb, scenarioArb(STEPS), async (t, actions) => {
        await scenario(t, actions);
      }),
      // Fixed seed on every push (reproducible CI); DIFF_RANDOM=1 (nightly) explores new ground.
      { numRuns: RUNS, seed: process.env.DIFF_SEED ? Number(process.env.DIFF_SEED) : process.env.DIFF_RANDOM ? undefined : 20261221 },
    );
    console.log(
      "actions over all runs:\n" +
        [...stats].map(([k, v]) => `  ${k.padEnd(9)} ${String(v.accepted).padStart(5)} accepted ${String(v.rejected).padStart(5)} rejected`).join("\n"),
    );
    // The search must reach the interesting paths, or the agreement means little.
    for (const k of ["buy", "close", "deposit", "pull", "claim", "transfer", "refund", "repay", "closePosition", "closeVault"]) {
      expect(stats.get(k)?.accepted ?? 0, `no accepted ${k} in the whole search`).toBeGreaterThan(0);
    }
  }, 1_800_000);
});

// ------------------------------------------------------------- lying builders

/** A rejection by the compiled scripts, not by a check in the off-chain code. */
const SCRIPT_FAILURE = /script evaluation failed|ScriptEvaluationError/;

describe("differential: the scripts reject what a lying builder produces", () => {
  async function activeNote() {
    const now = Date.now();
    const terms: NoteTerms = {
      issuer: w.issuer.pkh, stablePolicy: w.stablePolicy, stableName: w.stableName,
      unitPrice: 1_000n, maxUnits: 50n, capBps: 11_000n, reserveBps: 1_000n,
      fundingDeadline: now + 120_000, maturity: now + 600_000, recovery: now + 900_000,
    };
    const { parts, noteId } = createNoteParts({
      dep: w.dep, refScripts: w.c.refScripts,
      seed: await seedOf(w.issuer.ctx),
      terms, validFrom: slotStart(w.builder, now - 2_000),
    });
    await run(w.issuer.ctx, parts);
    for (const [i, units] of [[0, 4n], [1, 6n]] as const) {
      const v = await w.vault(noteId);
      await run(w.investors[i].ctx, buyParts113({ ...w.c, vaultUtxo: v.utxo, vault: v.datum, units, owner: w.investors[i].pkh, ...(await w.refs()) }));
    }
    const v = await w.vault(noteId);
    await run(w.issuer.ctx, closeFundingParts({
      dep: w.dep, refScripts: w.c.refScripts, vaultUtxo: v.utxo, vault: v.datum, settings: w.dep.settings, settingsUtxo: await w.settingsUtxo(),
      treasuryUtxo: await w.treasuryUtxo(), validFrom: slotStart(w.builder, Date.now() - 1_000),
    }));
    const v2 = await w.vault(noteId);
    await run(w.issuer.ctx, depositParts({
      dep: w.dep, refScripts: w.c.refScripts, vaultUtxo: v2.utxo, vault: v2.datum, amount: 2_000n, settings: w.dep.settings,
      settingsUtxo: await w.settingsUtxo(), treasuryUtxo: await w.treasuryUtxo(),
    }));
    return { noteId, terms };
  }

  const active = (d: VaultDatum) => {
    if (d.stage.kind !== "active") throw new Error("not active");
    return d.stage;
  };

  it("a claim computed from an inflated accumulator", async () => {
    const { noteId } = await activeNote();
    const v = await w.vault(noteId);
    const who = w.investors[0];
    const [h] = await w.holdings(noteId, who.pkh);
    const lie: VaultDatum = { ...v.datum, stage: { ...active(v.datum), acc: active(v.datum).acc * 2n } };
    const refs = await w.refs();
    const r2 = await attempt(who, () =>
      claimParts113({ ...w.c, vaultUtxo: v.utxo, vault: lie, holding: h.utxo, position: h.datum, ownerAddress: who.address, ...refs }).parts,
    );
    expect(r2.ok).toBe(false);
    expect(r2.error).toMatch(SCRIPT_FAILURE);
  }, 120_000);

  it("a deposit past the cap, from a stale 'paid'", async () => {
    const { noteId } = await activeNote();
    const v = await w.vault(noteId);
    // The chain says 1,990 paid; the builder is told 0, so it allows 11,000 more.
    const lie: VaultDatum = { ...v.datum, stage: { ...active(v.datum), paid: 0n } };
    const r = await attempt(w.issuer, async () => depositParts({
      dep: w.dep, refScripts: w.c.refScripts, vaultUtxo: v.utxo, vault: lie, amount: 11_000n, settings: w.dep.settings,
      settingsUtxo: await w.settingsUtxo(), treasuryUtxo: await w.treasuryUtxo(),
    }));
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(SCRIPT_FAILURE);
  }, 120_000);

  it("a deposit that skips the payout fee", async () => {
    const { noteId } = await activeNote();
    const v = await w.vault(noteId);
    const r = await attempt(w.issuer, async () => depositParts({
      dep: w.dep, refScripts: w.c.refScripts, vaultUtxo: v.utxo, vault: v.datum, amount: 2_000n,
      settings: { ...w.dep.settings, payoutFeeBps: 0n },
      settingsUtxo: await w.settingsUtxo(), treasuryUtxo: await w.treasuryUtxo(),
    }));
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(SCRIPT_FAILURE);
  }, 120_000);

  it("a buy at a forged unit price", async () => {
    const now = Date.now();
    const terms: NoteTerms = {
      issuer: w.issuer.pkh, stablePolicy: w.stablePolicy, stableName: w.stableName,
      unitPrice: 1_000n, maxUnits: 50n, capBps: 11_000n, reserveBps: 1_000n,
      fundingDeadline: now + 120_000, maturity: now + 600_000, recovery: now + 900_000,
    };
    const { parts, noteId } = createNoteParts({
      dep: w.dep, refScripts: w.c.refScripts, seed: await seedOf(w.issuer.ctx),
      terms, validFrom: slotStart(w.builder, now - 2_000),
    });
    await run(w.issuer.ctx, parts);
    const v = await w.vault(noteId);
    const who = w.investors[0];
    const lie: VaultDatum = { ...v.datum, terms: { ...v.datum.terms, unitPrice: 1n } };
    const r = await attempt(who, async () =>
      buyParts113({ ...w.c, vaultUtxo: v.utxo, vault: lie, units: 5n, owner: who.pkh, ...(await w.refs()) }),
    );
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(SCRIPT_FAILURE);
  }, 120_000);

  it("a transfer that resets the snapshot to claim twice", async () => {
    const { noteId } = await activeNote();
    const who = w.investors[0];
    const [h] = await w.holdings(noteId, who.pkh);
    // Claim first, so the snapshot is past 0 and resetting it is a real lie.
    const v = await w.vault(noteId);
    const refs = await w.refs();
    const claim = claimParts113({ ...w.c, vaultUtxo: v.utxo, vault: v.datum, holding: h.utxo, position: h.datum, ownerAddress: who.address, ...refs });
    await run(who.ctx, claim.parts);
    const [h2] = await w.holdings(noteId, who.pkh);
    expect(h2.datum.snapshot).toBeGreaterThan(0n);
    const r2 = await attempt(who, async () =>
      transferParts113({ ...w.c, holding: h2.utxo, position: { ...h2.datum, snapshot: 0n }, units: 1n, to: w.investors[1].pkh, ...(await w.refs()) }),
    );
    expect(r2.ok).toBe(false);
    expect(r2.error).toMatch(SCRIPT_FAILURE);
  }, 120_000);

  it("F-01/F-02: a guarantor's collateral goes back to the guarantor, and the note closes only after", async () => {
    const now = Date.now();
    const terms: NoteTerms = {
      issuer: w.issuer.pkh, stablePolicy: w.stablePolicy, stableName: w.stableName,
      unitPrice: 1_000n, maxUnits: 50n, capBps: 11_000n, reserveBps: 0n,
      fundingDeadline: now + 60_000, maturity: now + 600_000, recovery: now + 900_000,
    };
    const { parts, noteId } = createNoteParts({ dep: w.dep, refScripts: w.c.refScripts, seed: await seedOf(w.issuer.ctx), terms, validFrom: slotStart(w.builder, now - 2_000) });
    await run(w.issuer.ctx, parts);
    const guarantor = w.investors[2];
    let v = await w.vault(noteId);
    await run(guarantor.ctx, pledgeParts({
      dep: w.dep, refScripts: w.c.refScripts, vaultUtxo: v.utxo, vault: v.datum, settingsUtxo: await w.settingsUtxo(),
      assets: { [w.stable]: 5_000n }, pledger: guarantor.address,
    }));
    expect((await w.vault(noteId)).datum.pledges).toBe(1n);
    advance(120_000); // the raise failed: nothing was sold by the deadline
    const validFrom = slotStart(w.builder, Date.now() - 1_000);
    const [pledge] = await findPledges(w.chain, w.dep, noteId);
    v = await w.vault(noteId);

    // F-02: the issuer cannot close the vault while the pledge is outstanding.
    const early = await attempt(w.issuer, async () => [
      spend.plutus({ utxo: v.utxo, script: meridianScript(w.dep), redeemer: { data: R.closeVault() } }),
      mint.plutus({ script: meridianScript(w.dep), redeemer: { data: R.manage() }, assets: { [nftName(noteId)]: -1n } }),
      referenceInput({ utxo: await w.settingsUtxo() }),
      validity({ from: validFrom }),
    ]);
    expect(early.ok).toBe(false);
    expect(early.error).toMatch(SCRIPT_FAILURE);

    // F-01: the issuer tries to keep the collateral: the scripts refuse.
    const steal = await attempt(w.issuer, async () => [
      spend.plutus({ utxo: pledge, script: meridianScript(w.dep), redeemer: { data: (tx) => R.release(tx.output("vault")) } }),
      ...settleParts(w.dep, v.utxo, noteId, R.release),
      referenceInput({ utxo: await w.settingsUtxo() }),
      output({ address: w.issuer.address, value: { [w.stable]: 5_000n, lovelace: 3_000_000n } }),
      validity({ from: validFrom }),
    ]);
    expect(steal.ok).toBe(false);
    expect(steal.error).toMatch(SCRIPT_FAILURE);

    // Anyone (here the issuer) can release it, and it lands with the guarantor.
    const before = await w.stableOf(guarantor.address);
    await run(w.issuer.ctx, releaseParts({ dep: w.dep, refScripts: w.c.refScripts, pledgeUtxo: pledge, vaultUtxo: v.utxo, settingsUtxo: await w.settingsUtxo(), validFrom }));
    expect(await w.stableOf(guarantor.address)).toBe(before + 5_000n);
    expect(await findPledges(w.chain, w.dep, noteId)).toHaveLength(0);
    expect((await w.vault(noteId)).datum.pledges).toBe(0n);

    // Now the failed note closes; nothing of it is left on chain.
    v = await w.vault(noteId);
    await run(w.issuer.ctx, closeVaultParts({ dep: w.dep, refScripts: w.c.refScripts, vaultUtxo: v.utxo, settingsUtxo: await w.settingsUtxo(), validFrom: slotStart(w.builder, Date.now() - 1_000) }));
    await expect(w.vault(noteId)).rejects.toThrow();
  }, 120_000);
});
