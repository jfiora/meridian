// Everything that talks to Cardano, through the off-chain library. The server
// builds unsigned transactions with the user's address as payer; the phone
// signs the tx hash with the key in its keychain; `submit` attaches that
// signature and sends the tx. The user's key never reaches this server.

import deploymentJson from "../../off-chain/deployment.preprod.json" with { type: "json" };
import {
  addWitnesses,
  admitInvestor,
  BlockfrostProvider,
  buyParts113,
  claimParts113,
  type Ctx,
  capOf,
  closeFundingParts,
  createNoteParts,
  depositParts,
  ctx113,
  type Ctx113,
  decodeAllowlist,
  deserializeAddress,
  fetchCompany,
  findAllowlist,
  findHoldings,
  findSettings,
  findTreasury,
  listVaults,
  maxDeposit,
  MeshWallet,
  mintTestStableParts,
  noteStatus,
  output,
  parseDeployment,
  type PartEntry,
  pendingPayout,
  refundParts113,
  seedOf,
  setAllowlist,
  signWitnesses,
  slotStart,
  splitDeposit,
  stableUnit,
  TEST_STABLE_NAME,
  testStablePolicy,
  transferParts113,
  TxBuilder,
  type VaultDatum,
} from "../../off-chain/src/backend.js";

const env = process.env;
const { dep } = parseDeployment(JSON.stringify(deploymentJson));

/** Blockfrost-compatible base URL: a blockfrost.io project, a Demeter key, or any proxy. */
const base = env.BLOCKFROST_URL?.trim()
  || (env.DEMETER_BLOCKFROST_KEY?.trim() && `https://${env.DEMETER_BLOCKFROST_KEY.trim()}.cardano-preprod.blockfrost-m1.demeter.run/api/v0`)
  || "";
const projectId = env.BLOCKFROST_PROJECT_ID?.trim();
export const provider = projectId ? new BlockfrostProvider(projectId) : base ? new BlockfrostProvider(base) : null;
export const chainReady = provider !== null;

function chain() {
  if (!provider) throw new HttpError(503, "The server has no chain provider. Set BLOCKFROST_PROJECT_ID or DEMETER_BLOCKFROST_KEY.");
  return { provider, builder: new TxBuilder({ network: "preprod", provider }) };
}

export class HttpError extends Error {
  constructor(public status: 400 | 404 | 409 | 503, message: string) {
    super(message);
  }
}

// ------------------------------------------------------------------ amounts

export const USD = 1_000_000n; // the test stablecoin has 6 decimals
export const STABLE = testStablePolicy() + TEST_STABLE_NAME;
export const toUsd = (n: bigint) => Number(n) / 1e6;
export const fromUsd = (n: number) => BigInt(Math.round(n * 1e6));

export const pkhOf = (address: string) => {
  try {
    const pkh = deserializeAddress(address).pubKeyHash;
    if (pkh && address.startsWith("addr_test1")) return pkh;
  } catch {
    // fall through
  }
  throw new HttpError(400, "A preprod wallet address (addr_test1…) is required.");
};

// ------------------------------------------------------------------- reads

let vaultCache: { at: number; list: Promise<{ utxo: Awaited<ReturnType<typeof listVaults>>[number]["utxo"]; datum: VaultDatum }[]> } | null = null;

/** All note vaults, cached for 15 s so list screens stay fast. */
export function vaults(fresh = false) {
  const { provider } = chain();
  if (fresh || !vaultCache || Date.now() - vaultCache.at > 15_000) {
    const list = listVaults(provider, dep);
    vaultCache = { at: Date.now(), list };
    list.catch(() => (vaultCache = null));
  }
  return vaultCache.list;
}

export async function vaultOf(noteId: string, fresh = false) {
  const v = (await vaults(fresh)).find((x) => x.datum.noteId === noteId);
  if (!v) throw new HttpError(404, "That investment is no longer on-chain.");
  return v;
}

let c113: Promise<Ctx113> | null = null;
const units = () => (c113 ??= ctx113(chain().provider, dep).catch((e) => ((c113 = null), Promise.reject(e))));

const refs = async () => {
  const { provider } = chain();
  return { settingsUtxo: await findSettings(provider, dep), allowlistUtxo: await findAllowlist(provider, dep) };
};

/** The company profile published on-chain with a note, if any. */
export const company = (noteId: string) => fetchCompany(chain().provider, dep, noteId);

/** The live figures of a note, in dollars. */
export function noteFigures(v: VaultDatum) {
  const status = noteStatus(v);
  return {
    unitPrice: toUsd(v.terms.unitPrice),
    raised: toUsd(v.sold * v.terms.unitPrice),
    goal: toUsd(v.terms.maxUnits * v.terms.unitPrice),
    cap: Number(v.terms.capBps) / 10_000,
    reserve: Number(v.terms.reserveBps) / 100,
    closesInDays: Math.max(0, Math.ceil((v.terms.fundingDeadline - Date.now()) / 86_400_000)),
    stage: status === "funding" || status === "refundable" ? "Funding" : status === "repaid" ? "Repaid" : "Active",
    status,
  } as const;
}

/** Test ADA and dollars at an address. */
export async function balances(address: string) {
  const utxos = await chain().provider.fetchAddressUTxOs(address);
  let lovelace = 0n;
  let stable = 0n;
  for (const u of utxos)
    for (const a of u.output.amount) {
      if (a.unit === "lovelace") lovelace += BigInt(a.quantity);
      if (a.unit === STABLE) stable += BigInt(a.quantity);
    }
  return { ada: Number(lovelace) / 1e6, usd: toUsd(stable) };
}

/** A user's holdings in every note, with what is ready to collect. */
export async function holdings(pkh: string) {
  const { provider } = chain();
  const c = await units();
  const out: { noteId: string; units: bigint; invested: number; pending: number }[] = [];
  for (const v of await vaults()) {
    const hs = await findHoldings(provider, c.core, c.mod, v.datum.noteId, pkh);
    if (!hs.length) continue;
    const n = hs.reduce((s, h) => s + h.datum.units, 0n);
    const pending = v.datum.stage.kind === "active" ? hs.reduce((s, h) => s + pendingPayout(h.datum, v.datum), 0n) : 0n;
    out.push({ noteId: v.datum.noteId, units: n, invested: toUsd(n * v.datum.terms.unitPrice), pending: toUsd(pending) });
  }
  return out;
}

// ------------------------------------------------------------------- builds

export type Unsigned = { tx: string; txHash: string };

async function build(address: string, parts: PartEntry[] | (() => Promise<PartEntry[]>)): Promise<Unsigned> {
  const { builder } = chain();
  try {
    const built = await builder.build(typeof parts === "function" ? await parts() : parts, { payer: address });
    return { tx: built.tx, txHash: built.txHash };
  } catch (e) {
    if (e instanceof HttpError) throw e;
    const msg = e instanceof Error ? e.message : String(e);
    if (/insufficient|not enough|no utxo|INSUFFICIENT/i.test(msg))
      throw new HttpError(409, "Not enough funds in your wallet for this, fees included.");
    throw new HttpError(409, `Could not prepare the transaction: ${msg.slice(0, 300)}`);
  }
}

export async function buildBuy(address: string, noteId: string, amountUsd: number) {
  const v = await vaultOf(noteId, true);
  const n = fromUsd(amountUsd) / v.datum.terms.unitPrice;
  if (n < 1n) throw new HttpError(400, `The minimum is $${toUsd(v.datum.terms.unitPrice)}.`);
  if (v.datum.sold + n > v.datum.terms.maxUnits) throw new HttpError(409, "That is more than what is left to raise.");
  if (noteStatus(v.datum) !== "funding") throw new HttpError(409, "This company is no longer raising.");
  const unsigned = await build(address, async () =>
    buyParts113({ ...(await units()), vaultUtxo: v.utxo, vault: v.datum, units: n, owner: pkhOf(address), ...(await refs()) }),
  );
  return { ...unsigned, amount: toUsd(n * v.datum.terms.unitPrice) };
}

export async function buildClaim(address: string, noteId: string) {
  const { provider } = chain();
  const v = await vaultOf(noteId, true);
  const c = await units();
  const [h] = (await findHoldings(provider, c.core, c.mod, noteId, pkhOf(address))).filter(
    (x) => pendingPayout(x.datum, v.datum) > 0n,
  );
  if (!h) throw new HttpError(409, "There is nothing to collect yet.");
  const amount = toUsd(pendingPayout(h.datum, v.datum));
  const unsigned = await build(address, async () =>
    claimParts113({ ...c, vaultUtxo: v.utxo, vault: v.datum, holding: h.utxo, position: h.datum, ownerAddress: address, ...(await refs()) }).parts,
  );
  return { ...unsigned, amount };
}

export async function buildRefund(address: string, noteId: string) {
  const { provider, builder } = chain();
  const v = await vaultOf(noteId, true);
  if (noteStatus(v.datum) !== "refundable") throw new HttpError(409, "Refunds open only if the company doesn't close its raise by the deadline.");
  const c = await units();
  const [h] = await findHoldings(provider, c.core, c.mod, noteId, pkhOf(address));
  if (!h) throw new HttpError(409, "You have no money in this company.");
  const unsigned = await build(address, async () =>
    refundParts113({
      ...c, vaultUtxo: v.utxo, vault: v.datum, holding: h.utxo, position: h.datum, ownerAddress: address,
      validFrom: slotStart(builder, Date.now() - 60_000), ...(await refs()),
    }),
  );
  return { ...unsigned, amount: toUsd(h.datum.units * v.datum.terms.unitPrice) };
}

/** Test dollars: the stablecoin on preprod is open to mint. Stands in for a card top-up. */
export async function buildAddMoney(address: string, amountUsd: number) {
  if (!(amountUsd > 0 && amountUsd <= 50_000)) throw new HttpError(400, "Add between $1 and $50,000.");
  return { ...(await build(address, mintTestStableParts(address, fromUsd(amountUsd)))), amount: amountUsd };
}

/** A demo payout, collected as test dollars minted to the investor (see demo_payouts). */
export async function buildDemoClaim(address: string, amountUsd: number) {
  return { ...(await build(address, mintTestStableParts(address, fromUsd(amountUsd)))), amount: amountUsd };
}

/** Where an Apple Wallet withdrawal goes on preprod: back to Meridian's test wallet. */
export async function adminAddress() {
  return (await adminWallet()).getChangeAddress();
}

export async function buildWithdraw(address: string, to: string, amountUsd: number) {
  pkhOf(to);
  if (!(amountUsd > 0)) throw new HttpError(400, "Enter an amount.");
  return {
    ...(await build(address, [output({ address: to, value: { [STABLE]: fromUsd(amountUsd) } })])),
    amount: amountUsd,
  };
}

/** Whether a tx is on-chain yet (its outputs can be read). */
export async function isConfirmed(txHash: string) {
  try {
    return (await chain().provider.fetchUTxOs(txHash)).length > 0;
  } catch {
    return false;
  }
}

/** Whether an output of the tx is among the address's UTxOs (its change, usually). */
export async function inWallet(txHash: string, address: string) {
  try {
    return (await chain().provider.fetchAddressUTxOs(address)).some((u) => u.input.txHash === txHash);
  } catch {
    return false;
  }
}

/** Attach the phone's signature of the tx hash, then send the tx. */
export async function submit(tx: string, vkey: string, signature: string): Promise<string> {
  const { provider } = chain();
  let signed: string;
  try {
    const witnesses = await signWitnesses(async () => [{ vkey, signature }], tx);
    signed = await addWitnesses(tx, witnesses);
  } catch {
    throw new HttpError(400, "The signature does not match this transaction.");
  }
  try {
    return await provider.submitTx(signed);
  } catch (e) {
    throw new HttpError(409, `The network refused the transaction: ${String((e as Error)?.message ?? e).slice(0, 300)}`);
  }
}

// --------------------------------------------------------------- onboarding

const words = (env.ADMIN_MNEMONIC ?? env.MERIDIAN_ADMIN_MNEMONIC)?.trim().split(/\s+/);
export const adminReady = chainReady && !!words && words.length >= 12;

let admin: Promise<MeshWallet> | null = null;
const adminWallet = () =>
  (admin ??= (async () => {
    const { provider } = chain();
    const w = new MeshWallet({ networkId: 0, fetcher: provider, submitter: provider, key: { type: "mnemonic", words: words! } });
    await w.init();
    return w;
  })());

/** The admin wallet sends one transaction at a time: parallel ones would spend the same UTxOs. */
let adminQueue: Promise<unknown> = Promise.resolve();
export function asAdmin<T>(fn: () => Promise<T>): Promise<T> {
  const run = adminQueue.then(fn);
  adminQueue = run.catch(() => undefined);
  return run;
}

async function confirmed(txHash: string) {
  const { provider } = chain();
  for (let i = 0; i < 60; i++) {
    try {
      if ((await provider.fetchUTxOs(txHash)).length > 0) return;
    } catch {
      // not on chain yet
    }
    await new Promise((r) => setTimeout(r, 3_000));
  }
  throw new Error(`tx ${txHash} not confirmed`);
}

/** Sends a new user test ADA for fees (from the admin wallet), and waits for it. */
export async function fundWithAda(address: string, ada = 25) {
  const { builder } = chain();
  const built = await builder.build([output({ address, value: { lovelace: BigInt(ada) * 1_000_000n } })], {
    payer: (await adminWallet()) as never,
  });
  await built.sign();
  await built.submit();
  await confirmed(built.txHash);
}

/** The testnet stand-in for KYC: adds the user's key to the investor allow-list. */
export async function verifyInvestor(pkh: string) {
  const { provider, builder } = chain();
  if (decodeAllowlist(await findAllowlist(provider, dep)).includes(pkh)) return;
  const ctx: Ctx = { builder, provider, wallet: await adminWallet(), networkId: 0, confirm: confirmed };
  // Public providers' nodes trail the wall clock: time the txs by the chain tip.
  const chainNow = async () => ((await provider.get("blocks/latest")) as { time: number }).time * 1000;
  await setAllowlist(ctx, dep, (list) => admitInvestor(list, pkh), { chainNow, ttlMs: 120_000 });
}

// ------------------------------------------------------------------ notes

/** The admin wallet's test ADA, to check it can pay for what comes next. */
export async function adminAda() {
  const { provider } = chain();
  const utxos = await provider.fetchAddressUTxOs(await (await adminWallet()).getChangeAddress());
  const lovelace = utxos.flatMap((u) => u.output.amount).filter((a) => a.unit === "lovelace").reduce((n, a) => n + BigInt(a.quantity), 0n);
  return Number(lovelace) / 1e6;
}

/**
 * Opens a company's note on-chain, with the admin wallet as issuer: units of
 * $100 in test dollars, a 1.10x cap and a 7.5% reserve. `link` runs with the
 * note id before the tx is sent, so the server never imports it twice.
 */
export async function openNote(
  c: { company: string; sector: string; blurb: string; goal: number; closes_in_days: number; months: number },
  link: (noteId: string) => void,
) {
  const { provider, builder } = chain();
  const wallet = await adminWallet();
  const ctx: Ctx = { builder, provider, wallet, networkId: 0, confirm: confirmed };
  const day = 86_400_000;
  const now = Date.now();
  const deadline = now + Math.max(c.closes_in_days, 7) * day;
  const maturity = deadline + Math.ceil(c.months) * 30 * day;
  const created = createNoteParts({
    dep,
    seed: await seedOf(ctx),
    validFrom: slotStart(builder, now - 60_000),
    terms: {
      issuer: deserializeAddress(await wallet.getChangeAddress()).pubKeyHash,
      stablePolicy: testStablePolicy(),
      stableName: TEST_STABLE_NAME,
      unitPrice: 100n * USD,
      maxUnits: BigInt(Math.round(c.goal / 100)),
      capBps: 11_000n,
      reserveBps: 750n,
      maturity,
      recovery: maturity + 30 * day,
      fundingDeadline: deadline,
    },
    company: { name: c.company, sector: c.sector, revenue: "", description: c.blurb.slice(0, 300) },
  });
  link(created.noteId);
  const built = await builder.build(created.parts, { payer: wallet as never });
  await built.sign();
  await built.submit();
  await confirmed(built.txHash);
  return { noteId: created.noteId, txHash: built.txHash };
}

/**
 * For a demo: a note that is already active, with all its units held by one
 * investor. The admin wallet opens it, buys every unit with minted test
 * dollars, hands the units to the investor and closes the raise. `log` gets
 * each transaction's hash.
 */
export async function openActiveNote(
  c: { company: string; sector: string; blurb: string; goal: number; months: number },
  investor: string, link: (noteId: string) => void, log: (step: string, tx: string) => void,
) {
  const { provider, builder } = chain();
  const wallet = await adminWallet();
  const me = await wallet.getChangeAddress();
  const send = async (step: string, parts: PartEntry[]) => {
    const built = await builder.build(parts, { payer: wallet as never });
    await built.sign();
    await built.submit();
    await confirmed(built.txHash);
    log(step, built.txHash);
  };
  await verifyInvestor(pkhOf(me));
  await verifyInvestor(pkhOf(investor));
  const { noteId, txHash } = await openNote({ ...c, closes_in_days: 7 }, link);
  log("open", txHash);
  const v = await vaultOf(noteId, true);
  const raised = v.datum.terms.maxUnits * v.datum.terms.unitPrice;
  // The units, plus the reserve and fee the issuer locks when the raise closes.
  await send("test dollars", mintTestStableParts(me, raised * 2n));
  await send("buy", buyParts113({ ...(await units()), vaultUtxo: v.utxo, vault: v.datum, units: v.datum.terms.maxUnits, owner: pkhOf(me), ...(await refs()) }));
  const c113 = await units();
  const [h] = await findHoldings(provider, c113.core, c113.mod, noteId, pkhOf(me));
  await send("to investor", transferParts113({ ...c113, holding: h.utxo, position: h.datum, units: h.datum.units, to: pkhOf(investor), ...(await refs()) }));
  const sold = await vaultOf(noteId, true);
  await send("close", closeFundingParts({
    dep, vaultUtxo: sold.utxo, vault: sold.datum, settings: dep.settings,
    settingsUtxo: await findSettings(provider, dep), treasuryUtxo: await findTreasury(provider, dep),
    validFrom: slotStart(builder, Date.now() - 60_000),
  }));
  return noteId;
}

// ---------------------------------------------------------------- revenue

/** What a company still owes its investors on-chain, in cents; null before its raise closes. */
export async function remainingCents(noteId: string) {
  const { datum } = await vaultOf(noteId, true);
  if (datum.stage.kind !== "active") return null;
  return Number((capOf(datum.terms, datum.stage.raised) - datum.stage.paid) / 10_000n);
}

/**
 * Pays a company's investors: deposits `amount` (base units) into its vault
 * from the admin wallet. `onBuilt` gets the hash before the tx is sent, and
 * what investors receive after the payout fee. With `mintTest`, the test
 * dollars are minted first (simulated settlements only).
 */
export async function depositRevenue(
  noteId: string, amount: bigint, o: { stable?: string; mintTest?: boolean }, onBuilt: (d: { hash: string; netMicro: number }) => void,
) {
  return asAdmin(async () => {
    const { provider, builder } = chain();
    const payer = await adminWallet();
    const address = await payer.getChangeAddress();
    const { datum } = await vaultOf(noteId, true);
    if (datum.stage.kind !== "active") throw new Error("The raise is not closed, so the vault takes no payments yet.");
    const unit = stableUnit(datum.terms);
    if (o.stable && unit !== o.stable) throw new Error("The note is in another stablecoin than the one that was bridged.");
    const max = maxDeposit(datum, dep.settings);
    const value = amount < max ? amount : max;
    const held = (await provider.fetchAddressUTxOs(address)).flatMap((u) => u.output.amount)
      .filter((a) => a.unit === unit).reduce((n, a) => n + BigInt(a.quantity), 0n);
    if (held < value) {
      if (!o.mintTest || unit !== STABLE) throw new Error("The stablecoin has not arrived in the settlement wallet yet.");
      const minted = await builder.build(mintTestStableParts(address, value - held), { payer: payer as never });
      await minted.sign();
      await minted.submit();
      await confirmed(minted.txHash);
    }
    const v = await vaultOf(noteId, true);
    const built = await builder.build(depositParts({
      dep, vaultUtxo: v.utxo, vault: v.datum, amount: value, settings: dep.settings,
      settingsUtxo: await findSettings(provider, dep), treasuryUtxo: await findTreasury(provider, dep),
    }), { payer: payer as never });
    await built.sign();
    onBuilt({ hash: built.txHash, netMicro: Number(splitDeposit(value, dep.settings).net) });
    await built.submit();
  });
}
