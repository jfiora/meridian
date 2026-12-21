// Off-chain bindings for the Meridian protocol (spec/meridian.md).
//
// Every action returns MeshJS v2 *parts*; build them with a `TxBuilder` and a
// payer wallet. Framework-agnostic: no Node-only imports, safe in a browser.
// ContractsLibrary is composed directly: the reserve is a linear-vesting lock,
// fees are Smart wallet deposits, and parameters come from a Settings UTxO.

import {
  applyParamsToScript,
  deserializeAddress,
  deserializeDatum,
  guard,
  metadata,
  mConStr,
  mConStr0,
  mConStr1,
  mint,
  output,
  type PartEntry,
  type PlutusScript,
  referenceInput,
  resolveNativeScriptHash,
  pubKeyAddress,
  resolveScriptHash,
  scriptAddress,
  serializeAddressObj,
  serializePlutusScript,
  spend,
  type UTxO,
  validity,
  withdrawal,
} from "@meshsdk/core";
import {
  claimRedeemer,
  vestedQuantity,
  vestingDatumToData,
  vestingScript,
  walletDepositParts,
  type VestingDatum,
  type WalletDatum,
} from "@contracts-library/meshjs";
import blake from "blakejs";

import { bundledBlueprint } from "./blueprint.generated.js";

type Data = Parameters<typeof mConStr0>[0][number];

/** The CIP-57 blueprint shape this library reads (bundled at build time). */
export type Blueprint = {
  validators: { title: string; compiledCode: string; [key: string]: unknown }[];
  [key: string]: unknown;
};

export const SCALE = 10n ** 12n;
export const BPS = 10_000n;
export const VAULT_LOVELACE = 3_000_000n;
export const POSITION_LOVELACE = 2_000_000n;

// ---------------------------------------------------------------------- types

export type OutRef = { txHash: string; outputIndex: number };

export type NoteTerms = {
  issuer: string; // payment key hash
  stablePolicy: string;
  stableName: string; // hex
  unitPrice: bigint;
  maxUnits: bigint;
  capBps: bigint;
  reserveBps: bigint;
  maturity: number; // POSIX ms
  recovery: number; // POSIX ms
  fundingDeadline: number; // POSIX ms: buy/close before, refund after
};

export type Stage =
  | { kind: "funding" }
  | { kind: "active"; acc: bigint; paid: bigint; raised: bigint };

/** `pledges`: counted collateral pledges outstanding (the vault closes only at 0). */
export type VaultDatum = { noteId: string; terms: NoteTerms; sold: bigint; stage: Stage; pledges: bigint };
export type PositionDatum = { noteId: string; owner: string; units: bigint; snapshot: bigint };

export type ProtocolSettings = {
  treasuryPolicy: string;
  treasuryName: string; // hex
  issueFeeBps: bigint;
  payoutFeeBps: bigint;
  allowlistPolicy: string;
  allowlistName: string; // hex
  /** Stage 2: CIP-113 units policy and Programmable Logic Base hash. */
  unitsPolicy: string;
  plbHash: string;
};

/** Off-chain company profile, published as metadata of the CreateNote tx. */
export type Company = {
  name: string;
  sector: string;
  revenue: string; // e.g. "$2.1M ARR"
  description: string;
  website?: string;
};
export const COMPANY_METADATA_LABEL = 2026;

/** Where the protocol lives: its Settings NFT and its treasury Smart wallet. */
export type Deployment = {
  networkId: 0 | 1;
  settingsPolicy: string;
  settingsName: string; // hex
  settingsAddress: string;
  /** Cached copy of the Settings `current` value. */
  settings: ProtocolSettings;
  treasury: { script: PlutusScript; datum: WalletDatum; address: string };
  /** The investor allow-list: a ContractsLibrary Settings instance. */
  allowlist: { script: PlutusScript; address: string };
  /** Stage 2: the CIP-113 core and Meridian's units module, when deployed. */
  cip113?: { core: unknown; units: unknown };
  /** Reference-script outputs (unspendable) by script hash. */
  refScripts?: Record<string, { txHash: string; outputIndex: number }>;
};

// ------------------------------------------------------------------ encoders

const outRefToData = (r: OutRef): Data => mConStr0([r.txHash, r.outputIndex]);
const some = (d: Data): Data => mConStr0([d]);
const none: Data = mConStr1([]);

export function termsToData(t: NoteTerms): Data {
  return mConStr0([
    t.issuer,
    t.stablePolicy,
    t.stableName,
    t.unitPrice,
    t.maxUnits,
    t.capBps,
    t.reserveBps,
    t.maturity,
    t.recovery,
    t.fundingDeadline,
  ]);
}

export function stageToData(s: Stage): Data {
  return s.kind === "funding"
    ? mConStr0([])
    : mConStr1([s.acc, s.paid, s.raised]);
}

export function vaultToData(v: VaultDatum): Data {
  return mConStr0([v.noteId, termsToData(v.terms), v.sold, stageToData(v.stage), v.pledges]);
}

export function positionToData(p: PositionDatum): Data {
  return mConStr1([p.noteId, p.owner, p.units, p.snapshot]);
}

export function protocolSettingsToData(s: ProtocolSettings): Data {
  return mConStr0([
    s.treasuryPolicy,
    s.treasuryName,
    s.issueFeeBps,
    s.payoutFeeBps,
    s.allowlistPolicy,
    s.allowlistName,
    s.unitsPolicy,
    s.plbHash,
  ]);
}

/** The `current` value of the allow-list Settings UTxO. */
export function allowlistToData(investors: string[]): Data {
  return mConStr0([investors]);
}

export const R = {
  buy: (units: bigint, vaultOut: number, positionOut: number) =>
    mConStr0([units, vaultOut, positionOut]),
  closeFunding: (vaultOut: number, reserveOut: number) => mConStr1([vaultOut, reserveOut]),
  deposit: (amount: bigint, vaultOut: number) => mConStr(2, [amount, vaultOut]),
  pullReserve: (vaultOut: number) => mConStr(3, [vaultOut]),
  claim: (vaultOut: number, positionOut: number) => mConStr(4, [vaultOut, positionOut]),
  closePosition: (vaultOut: number) => mConStr(5, [vaultOut]),
  refund: (vaultOut: number) => mConStr(6, [vaultOut, -1]),
  transfer: (units: bigint, to: string, newOut: number, keepOut: number | null) =>
    mConStr(7, [units, to, newOut, keepOut === null ? none : some(keepOut)]),
  release: (vaultOut: number) => mConStr(8, [vaultOut]),
  seize: (vaultOut: number) => mConStr(9, [vaultOut]),
  addPledge: (vaultOut: number, pledgeOut: number) => mConStr(10, [vaultOut, pledgeOut]),
  closeVault: () => mConStr(11, []),
  createNote: (seed: OutRef, vaultOut: number) => mConStr0([outRefToData(seed), vaultOut]),
  units: () => mConStr1([]),
  /** Mint redeemer: pledge tokens and NFT burns, beside a Meridian spend. */
  manage: () => mConStr(2, []),
};

// ------------------------------------------------------------------ decoders

/** An on-chain `Address`, as credential hashes (network-free). */
export type AddressParts = {
  payment: { kind: "key" | "script"; hash: string };
  stake?: { kind: "key" | "script"; hash: string };
};

/** Collateral for a note and who gets it back (F-01: any pledger, not only the issuer). */
export type PledgeDatum = { noteId: string; pledger: AddressParts };

function decodeAddress(d: PD): AddressParts {
  const [pay, stake] = d.fields!;
  const cred = (c: PD) => ({ kind: con(c) === 0 ? ("key" as const) : ("script" as const), hash: bytes(c.fields![0]) });
  // stake: Option<Referenced<Credential>>; only Inline credentials are produced here.
  const inner = con(stake) === 0 ? stake.fields![0] : undefined;
  return { payment: cred(pay), stake: inner && con(inner) === 0 ? cred(inner.fields![0]) : undefined };
}

/** Bech32 of an `AddressParts` on `networkId`. */
export function addressOfParts(a: AddressParts, networkId: 0 | 1): string {
  const make = a.payment.kind === "key" ? pubKeyAddress : scriptAddress;
  return serializeAddressObj(make(a.payment.hash, a.stake?.hash, a.stake?.kind === "script"), networkId);
}

/** A bech32 address as on-chain `Address` data. */
export function addressToData(bech32: string): Data {
  const a = deserializeAddress(bech32);
  const pay = a.pubKeyHash ? mConStr0([a.pubKeyHash]) : mConStr1([a.scriptHash]);
  const stake = a.stakeCredentialHash
    ? some(mConStr0([mConStr0([a.stakeCredentialHash])]))
    : a.stakeScriptCredentialHash
      ? some(mConStr0([mConStr1([a.stakeScriptCredentialHash])]))
      : none;
  return mConStr0([pay, stake]);
}

type PD = { constructor?: number | bigint; fields?: PD[]; bytes?: string; int?: number | bigint; list?: PD[] };
const int = (d: PD) => BigInt(d.int as number | bigint);
const bytes = (d: PD) => d.bytes as string;
const con = (d: PD) => Number(d.constructor);

function decodeTerms(d: PD): NoteTerms {
  const f = d.fields!;
  return {
    issuer: bytes(f[0]),
    stablePolicy: bytes(f[1]),
    stableName: bytes(f[2]),
    unitPrice: int(f[3]),
    maxUnits: int(f[4]),
    capBps: int(f[5]),
    reserveBps: int(f[6]),
    maturity: Number(int(f[7])),
    recovery: Number(int(f[8])),
    fundingDeadline: Number(int(f[9])),
  };
}

function decodeStage(d: PD): Stage {
  if (con(d) === 0) return { kind: "funding" };
  const [acc, paid, raised] = d.fields!;
  return { kind: "active", acc: int(acc), paid: int(paid), raised: int(raised) };
}

export function decodeMeridianDatum(
  cbor: string,
):
  | { kind: "vault"; datum: VaultDatum }
  | { kind: "position"; datum: PositionDatum }
  | { kind: "pledge"; datum: PledgeDatum } {
  const d = deserializeDatum<PD>(cbor);
  const f = d.fields!;
  if (con(d) === 2) return { kind: "pledge", datum: { noteId: bytes(f[0]), pledger: decodeAddress(f[1]) } };
  if (con(d) === 0) {
    return {
      kind: "vault",
      datum: { noteId: bytes(f[0]), terms: decodeTerms(f[1]), sold: int(f[2]), stage: decodeStage(f[3]), pledges: int(f[4]) },
    };
  }
  return {
    kind: "position",
    datum: { noteId: bytes(f[0]), owner: bytes(f[1]), units: int(f[2]), snapshot: int(f[3]) },
  };
}

/** The investors of an allow-list Settings UTxO (its `current` value). */
export function decodeAllowlist(utxo: UTxO): string[] {
  const d = deserializeDatum<PD>(utxo.output.plutusData!);
  return (d.fields![0].fields![0].list ?? []).map(bytes);
}

/** One Settings UTxO holds about 50 investors (spec/meridian.md §8). */
export const MAX_INVESTORS = 45;
/** The first entries (the protocol's own accounts) are never rotated out. */
export const PINNED_INVESTORS = 10;

/**
 * Testnet self-serve KYC: the list with `pkh` admitted. A full list drops its
 * oldest self-serve entry, so nobody can lock new testers out by filling it.
 * A dropped investor keeps their units and claims, and can verify again.
 */
export function admitInvestor(list: string[], pkh: string): string[] {
  if (list.includes(pkh)) return list;
  const excess = Math.max(0, list.length + 1 - MAX_INVESTORS);
  return [...list.slice(0, PINNED_INVESTORS), ...list.slice(PINNED_INVESTORS + excess), pkh];
}

/** The whole allow-list Settings state: current list, and a pending proposal if any. */
export function decodeAllowlistState(utxo: UTxO): { current: string[]; next: string[] | null; nextApply: number | null } {
  const d = deserializeDatum<PD>(utxo.output.plutusData!);
  const [cur, next, at] = d.fields!;
  const some = (o: PD) => (con(o) === 0 ? o.fields![0] : null);
  const n = some(next);
  const a = some(at);
  return {
    current: (cur.fields![0].list ?? []).map(bytes),
    next: n ? (n.fields![0].list ?? []).map(bytes) : null,
    nextApply: a ? Number(int(a)) : null,
  };
}

/** The `start_time` of a ContractsLibrary vesting UTxO's datum. */
export function vestingStartOf(utxo: UTxO): number {
  const d = deserializeDatum<PD>(utxo.output.plutusData!);
  return Number(int(d.fields![3]));
}

// -------------------------------------------------------------------- naming

const hexToBytes = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (b) => parseInt(b, 16));
const bytesToHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
export const textToHex = (t: string) => bytesToHex(new TextEncoder().encode(t));

function cborUint(n: number): string {
  const hex = (v: number, w: number) => v.toString(16).padStart(w, "0");
  if (n < 24) return hex(n, 2);
  if (n < 0x100) return "18" + hex(n, 2);
  if (n < 0x10000) return "19" + hex(n, 4);
  return "1a" + hex(n, 8);
}

/** `blake2b_224(cbor(seed))`, exactly as `cbor.serialise` encodes an OutputReference on-chain. */
export function noteIdOf(seed: OutRef): string {
  const cbor = "d8799f5820" + seed.txHash + cborUint(seed.outputIndex) + "ff";
  return bytesToHex(blake.blake2b(hexToBytes(cbor), undefined, 28));
}

export const nftName = (noteId: string) => "00" + noteId;
/** One in each counted collateral pledge: 0x02 ‖ note_id. */
export const pledgeName = (noteId: string) => "02" + noteId;
export const unitName = (noteId: string) => "01" + noteId;

// ------------------------------------------------------------------- scripts

export function hasBundledBlueprintFor(): boolean {
  return !!bundledBlueprint?.validators.some((x) => x.title.startsWith("meridian.meridian."));
}

export function meridianCompiledCode(): string {
  const v = bundledBlueprint?.validators.find((x) => x.title.startsWith("meridian.meridian."));
  if (!v) throw new Error("The meridian validator is not in the bundled blueprint: build on-chain first.");
  return v.compiledCode;
}

export function meridianScript(dep: Pick<Deployment, "settingsPolicy" | "settingsName">): PlutusScript {
  const vestingHash = resolveScriptHash(vestingScript().code, "V3");
  return {
    code: applyParamsToScript(
      meridianCompiledCode(),
      [dep.settingsPolicy, dep.settingsName, vestingHash],
      "Mesh",
    ),
    version: "V3",
  };
}

export const scriptHashOf = (s: PlutusScript) => resolveScriptHash(s.code, s.version);

/**
 * Where a note's reserve lives: the ContractsLibrary vesting script, tagged
 * with the note id as a script stake credential (binds it to one note).
 */
export function reserveAddress(dep: Pick<Deployment, "networkId">, noteId: string): string {
  return serializePlutusScript(vestingScript(), noteId, dep.networkId, true).address;
}

/**
 * A Plutus script for a builder part: by reference when a reference-script
 * UTxO for it is given (keeps txs under the 16 KiB limit), attached otherwise.
 */
export type RefScripts = Record<string, UTxO>;
function witness(script: PlutusScript, refScripts?: RefScripts): PlutusScript {
  const hash = scriptHashOf(script);
  const ref = refScripts?.[hash];
  return (ref ? { reference: ref, scriptHash: hash, version: "V3" } : script) as unknown as PlutusScript;
}

export function meridianAddress(dep: Deployment): string {
  return serializePlutusScript(meridianScript(dep), undefined, dep.networkId).address;
}

// --------------------------------------------------------------------- math

export const capOf = (terms: NoteTerms, raised: bigint) => (raised * terms.capBps) / BPS;

export function pendingPayout(position: PositionDatum, vault: VaultDatum): bigint {
  if (vault.stage.kind !== "active") return 0n;
  return (position.units * (vault.stage.acc - position.snapshot)) / SCALE;
}

/** Split a deposit `amount` into (fee, net). */
export function splitDeposit(amount: bigint, settings: ProtocolSettings) {
  const fee = (amount * settings.payoutFeeBps) / BPS;
  return { fee, net: amount - fee };
}

/** The largest deposit that does not push `paid` above the cap. */
export function maxDeposit(vault: VaultDatum, settings: ProtocolSettings): bigint {
  if (vault.stage.kind !== "active") return 0n;
  const room = capOf(vault.terms, vault.stage.raised) - vault.stage.paid;
  if (room <= 0n) return 0n;
  let amount = (room * BPS) / (BPS - settings.payoutFeeBps) + 1n;
  while (amount > 0n && splitDeposit(amount, settings).net > room) amount -= 1n;
  return amount;
}

// ------------------------------------------------------------------ helpers

export type ValueRecord = Record<string, bigint>;

export function valueOf(utxo: UTxO): ValueRecord {
  const v: ValueRecord = {};
  for (const a of utxo.output.amount) v[a.unit] = (v[a.unit] ?? 0n) + BigInt(a.quantity);
  return v;
}

export function withStable(v: ValueRecord, terms: NoteTerms, amount: bigint): ValueRecord {
  const unit = terms.stablePolicy + terms.stableName;
  const out = { ...v };
  if (amount > 0n) out[unit] = amount;
  else delete out[unit];
  return out;
}

export const stableUnit = (t: NoteTerms) => t.stablePolicy + t.stableName;
const outRef = (u: UTxO): OutRef => ({ txHash: u.input.txHash, outputIndex: u.input.outputIndex });

export function treasuryParts(dep: Deployment, treasuryUtxo: UTxO, terms: NoteTerms, fee: bigint): PartEntry[] {
  if (fee <= 0n) return [];
  return walletDepositParts({
    script: dep.treasury.script,
    walletUtxo: treasuryUtxo,
    datum: dep.treasury.datum,
    deposit: [{ unit: stableUnit(terms), quantity: fee.toString() }],
  });
}

// ------------------------------------------------------------------ actions

/** Metadata strings are at most 64 bytes: split long text into a list. */
function chunk64(text: string): string | string[] {
  const out: string[] = [];
  let cur = "";
  for (const ch of text) {
    if (new TextEncoder().encode(cur + ch).length > 64) {
      out.push(cur);
      cur = "";
    }
    cur += ch;
  }
  out.push(cur);
  return out.length === 1 ? out[0] : out;
}

export function createNoteParts(p: {
  dep: Deployment;
  seed: UTxO;
  terms: NoteTerms;
  validFrom: number;
  company?: Company;
  /** Collateral pledged with the note (e.g. tokenized vehicles), released on repayment. */
  collateral?: Record<string, bigint>;
  /** Where released collateral goes back to (the issuer's address). Required with `collateral`. */
  pledger?: string;
  /** Reference-script UTxOs by script hash (`ctx113(...).refScripts`). */
  refScripts?: RefScripts;
}): { parts: PartEntry[]; noteId: string } {
  if (p.collateral && !p.pledger) throw new Error("Collateral needs a pledger address to be released to.");
  const script = meridianScript(p.dep);
  const policy = scriptHashOf(script);
  const noteId = noteIdOf(outRef(p.seed));
  const vault: VaultDatum = { noteId, terms: p.terms, sold: 0n, stage: { kind: "funding" }, pledges: p.collateral ? 1n : 0n };
  return {
    noteId,
    parts: [
      spend.pubKey({ utxo: p.seed }),
      mint.plutus({
        script: witness(script, p.refScripts),
        redeemer: { data: (tx) => R.createNote(outRef(p.seed), tx.output("vault")) },
        assets: { [nftName(noteId)]: 1n, ...(p.collateral ? { [pledgeName(noteId)]: 1n } : {}) },
      }),
      output({
        label: "vault",
        address: meridianAddress(p.dep),
        value: { lovelace: VAULT_LOVELACE, [policy + nftName(noteId)]: 1n },
        datum: { type: "inline", data: vaultToData(vault) },
      }),
      p.collateral && pledgeOutput(p.dep, noteId, p.collateral, p.pledger!),
      guard.pubKey({ keyHash: p.terms.issuer }),
      validity({ from: p.validFrom }),
      p.company &&
        metadata({
          metadataLabel: COMPANY_METADATA_LABEL,
          value: {
            v: 1,
            note: noteId,
            name: chunk64(p.company.name),
            sector: chunk64(p.company.sector),
            revenue: chunk64(p.company.revenue),
            description: chunk64(p.company.description),
            ...(p.company.website ? { website: chunk64(p.company.website) } : {}),
          },
        }),
    ].filter(Boolean) as PartEntry[],
  };
}

// ---------------------------------------------------------------- collateral

const PLEDGE_LOVELACE = 3_000_000n;

/** `Pledge { note_id, pledger }`: the collateral goes back to `pledger` (bech32) on release. */
export const pledgeToData = (noteId: string, pledger: string): Data => mConStr(2, [noteId, addressToData(pledger)]);

function pledgeOutput(dep: Deployment, noteId: string, assets: Record<string, bigint>, pledger: string): PartEntry {
  const d = deserializeAddress(pledger);
  if (!d.pubKeyHash) throw new Error("Pledge collateral from a key address: a script address may not be able to receive it back.");
  const lovelace = (assets.lovelace ?? 0n) > PLEDGE_LOVELACE ? assets.lovelace : PLEDGE_LOVELACE;
  const token = scriptHashOf(meridianScript(dep)) + pledgeName(noteId);
  return output({
    label: "pledge",
    address: meridianAddress(dep),
    value: { ...assets, lovelace, [token]: 1n },
    datum: { type: "inline", data: pledgeToData(noteId, pledger) },
  });
}

/**
 * Pledge (more) collateral for a note. Anyone may pledge (the issuer or a
 * guarantor); the vault counts it (one pledge token each), so the note cannot
 * close while it is outstanding. It goes back to `pledger` (their address) once
 * the note is repaid or its raise failed, or to the trustee on default.
 */
export function pledgeParts(p: {
  dep: Deployment;
  vaultUtxo: UTxO;
  vault: VaultDatum;
  settingsUtxo: UTxO;
  assets: Record<string, bigint>;
  pledger: string;
  refScripts?: RefScripts;
}): PartEntry[] {
  const script = meridianScript(p.dep);
  const noteId = p.vault.noteId;
  return [
    spend.plutus({
      utxo: p.vaultUtxo,
      script: witness(script, p.refScripts),
      redeemer: { data: (tx) => R.addPledge(tx.output("vault"), tx.output("pledge")) },
    }),
    mint.plutus({ script: witness(script, p.refScripts), redeemer: { data: R.manage() }, assets: { [pledgeName(noteId)]: 1n } }),
    output({
      label: "vault",
      address: p.vaultUtxo.output.address,
      value: valueOf(p.vaultUtxo),
      datum: { type: "inline", data: vaultToData({ ...p.vault, pledges: p.vault.pledges + 1n }) },
    }),
    pledgeOutput(p.dep, noteId, p.assets, p.pledger),
    referenceInput({ utxo: p.settingsUtxo }),
  ];
}

/** Pledge UTxOs of a note at the Meridian address. */
export async function findPledges(fetcher: Fetcher, dep: Deployment, noteId: string): Promise<UTxO[]> {
  const token = scriptHashOf(meridianScript(dep)) + pledgeName(noteId);
  return (await fetcher.fetchAddressUTxOs(meridianAddress(dep))).filter((u) => {
    if (!u.output.plutusData || !u.output.amount.some((a) => a.unit === token)) return false;
    try {
      const d = decodeMeridianDatum(u.output.plutusData);
      return d.kind === "pledge" && d.datum.noteId === noteId;
    } catch {
      return false;
    }
  });
}

/** A pledge's value without its pledge token (burned when it is settled). */
function collateralValue(dep: Deployment, pledgeUtxo: UTxO): ValueRecord {
  const policy = scriptHashOf(meridianScript(dep));
  return Object.fromEntries(Object.entries(valueOf(pledgeUtxo)).filter(([unit]) => !unit.startsWith(policy)));
}

/** Spend the vault beside a pledge: it counts the pledge out and burns its token. */
export function settleParts(dep: Deployment, vaultUtxo: UTxO, noteId: string, redeemer: (vaultOut: number) => Data, refScripts?: RefScripts): PartEntry[] {
  const d = decodeMeridianDatum(vaultUtxo.output.plutusData!);
  if (d.kind !== "vault") throw new Error("Not a vault.");
  const script = meridianScript(dep);
  return [
    spend.plutus({ utxo: vaultUtxo, script: witness(script, refScripts), redeemer: { data: (tx) => redeemer(tx.output("vault")) } }),
    mint.plutus({ script: witness(script, refScripts), redeemer: { data: R.manage() }, assets: { [pledgeName(noteId)]: -1n } }),
    output({
      label: "vault",
      address: vaultUtxo.output.address,
      value: valueOf(vaultUtxo),
      datum: { type: "inline", data: vaultToData({ ...d.datum, pledges: d.datum.pledges - 1n }) },
    }),
  ];
}

/**
 * The collateral goes back to whoever pledged it: the cap is repaid, or the
 * raise failed. Anyone may submit it; the scripts only let it reach the pledger.
 * A pledge sent without its token (never counted) goes back the same way, any time.
 */
export function releaseParts(p: {
  dep: Deployment;
  pledgeUtxo: UTxO;
  vaultUtxo: UTxO;
  settingsUtxo: UTxO;
  validFrom: number;
  refScripts?: RefScripts;
}): PartEntry[] {
  const d = decodeMeridianDatum(p.pledgeUtxo.output.plutusData!);
  if (d.kind !== "pledge") throw new Error("Not a pledge.");
  const script = meridianScript(p.dep);
  const counted = p.pledgeUtxo.output.amount.some((a) => a.unit === scriptHashOf(script) + pledgeName(d.datum.noteId));
  return [
    spend.plutus({
      utxo: p.pledgeUtxo,
      script: witness(script, p.refScripts),
      redeemer: { data: counted ? (tx) => R.release(tx.output("vault")) : R.release(0) },
    }),
    ...(counted ? settleParts(p.dep, p.vaultUtxo, d.datum.noteId, R.release, p.refScripts) : []),
    referenceInput({ utxo: p.settingsUtxo }),
    output({ address: addressOfParts(d.datum.pledger, p.dep.networkId), value: collateralValue(p.dep, p.pledgeUtxo) }),
    validity({ from: p.validFrom }),
  ];
}

/**
 * Default: after `recovery` with the cap unpaid, anyone moves the collateral
 * into the trustee (the treasury M-of-N Smart wallet), which liquidates it and
 * deposits the proceeds into the vault for the investors.
 */
export function seizeParts(p: {
  dep: Deployment;
  pledgeUtxo: UTxO;
  vaultUtxo: UTxO;
  settingsUtxo: UTxO;
  treasuryUtxo: UTxO;
  validFrom: number;
  refScripts?: RefScripts;
}): PartEntry[] {
  const d = decodeMeridianDatum(p.pledgeUtxo.output.plutusData!);
  if (d.kind !== "pledge") throw new Error("Not a pledge.");
  const deposit = Object.entries(collateralValue(p.dep, p.pledgeUtxo)).map(([unit, q]) => ({ unit, quantity: q.toString() }));
  return [
    spend.plutus({
      utxo: p.pledgeUtxo,
      script: witness(meridianScript(p.dep), p.refScripts),
      redeemer: { data: (tx) => R.seize(tx.output("vault")) },
    }),
    ...settleParts(p.dep, p.vaultUtxo, d.datum.noteId, R.seize, p.refScripts),
    referenceInput({ utxo: p.settingsUtxo }),
    ...walletDepositParts({ script: p.dep.treasury.script, walletUtxo: p.treasuryUtxo, datum: p.dep.treasury.datum, deposit }),
    validity({ from: p.validFrom }),
  ];
}

/**
 * Close a finished note (F-02): no units and no pledges left, and the note is
 * repaid or its raise failed. Burns the NFT; the issuer, who signs, gets the
 * vault's min-ADA and rounding dust back as change.
 */
export function closeVaultParts(p: {
  dep: Deployment;
  vaultUtxo: UTxO;
  settingsUtxo: UTxO;
  validFrom: number;
  refScripts?: RefScripts;
}): PartEntry[] {
  const d = decodeMeridianDatum(p.vaultUtxo.output.plutusData!);
  if (d.kind !== "vault") throw new Error("Not a vault.");
  if (d.datum.sold > 0n) throw new Error("Units are still outstanding: every holder must close their position first.");
  if (d.datum.pledges > 0n) throw new Error("Collateral is still pledged: release it first.");
  const script = meridianScript(p.dep);
  return [
    spend.plutus({ utxo: p.vaultUtxo, script: witness(script, p.refScripts), redeemer: { data: R.closeVault() } }),
    mint.plutus({ script: witness(script, p.refScripts), redeemer: { data: R.manage() }, assets: { [nftName(d.datum.noteId)]: -1n } }),
    referenceInput({ utxo: p.settingsUtxo }),
    guard.pubKey({ keyHash: d.datum.terms.issuer }),
    validity({ from: p.validFrom }),
  ];
}

/** Where a note stands for its holders, from the vault and the clock. */
export function noteStatus(v: VaultDatum, now = Date.now()): "funding" | "refundable" | "repaying" | "repaid" | "late" | "default" {
  if (v.stage.kind === "funding") return now >= v.terms.fundingDeadline ? "refundable" : "funding";
  if (v.stage.paid >= capOf(v.terms, v.stage.raised)) return "repaid";
  if (now >= v.terms.recovery) return "default";
  if (now >= v.terms.maturity) return "late";
  return "repaying";
}

export function buyParts(p: {
  dep: Deployment;
  vaultUtxo: UTxO;
  vault: VaultDatum;
  units: bigint;
  owner: string;
  settingsUtxo: UTxO;
  allowlistUtxo: UTxO;
  /** POSIX ms the tx expires at; at most the funding deadline. Default: now + 10 min, capped. */
  validUntil?: number;
}): PartEntry[] {
  const { vault, units } = p;
  const script = meridianScript(p.dep);
  const policy = scriptHashOf(script);
  const inStable = valueOf(p.vaultUtxo)[stableUnit(vault.terms)] ?? 0n;
  const next: VaultDatum = { ...vault, sold: vault.sold + units };
  const position: PositionDatum = { noteId: vault.noteId, owner: p.owner, units, snapshot: 0n };
  return [
    spend.plutus({
      utxo: p.vaultUtxo,
      script,
      redeemer: { data: (tx) => R.buy(units, tx.output("vault"), tx.output("position")) },
    }),
    mint.plutus({ script, redeemer: { data: R.units() }, assets: { [unitName(vault.noteId)]: units } }),
    output({
      label: "vault",
      address: p.vaultUtxo.output.address,
      value: withStable(valueOf(p.vaultUtxo), vault.terms, inStable + units * vault.terms.unitPrice),
      datum: { type: "inline", data: vaultToData(next) },
    }),
    output({
      label: "position",
      address: p.vaultUtxo.output.address,
      value: { lovelace: POSITION_LOVELACE, [policy + unitName(vault.noteId)]: units },
      datum: { type: "inline", data: positionToData(position) },
    }),
    guard.pubKey({ keyHash: p.owner }),
    referenceInput({ utxo: p.settingsUtxo }),
    referenceInput({ utxo: p.allowlistUtxo }),
    validity({ until: untilBefore(vault.terms, p.validUntil) }),
  ];
}

/** A validity upper bound safely before the funding deadline. */
export function untilBefore(terms: NoteTerms, wanted?: number): number {
  const latest = terms.fundingDeadline - 2_000; // slack for slot rounding
  const until = Math.min(wanted ?? Date.now() + 10 * 60_000, latest);
  if (until <= Date.now()) throw new Error("The funding deadline has passed.");
  return until;
}

export function closeFundingParts(p: {
  dep: Deployment;
  vaultUtxo: UTxO;
  vault: VaultDatum;
  settings: ProtocolSettings;
  settingsUtxo: UTxO;
  treasuryUtxo: UTxO;
  /** Slot-aligned POSIX ms (`slotStart`): the vesting starts exactly here. */
  validFrom: number;
  /** Reference-script UTxOs by script hash (`ctx113(...).refScripts`). */
  refScripts?: RefScripts;
}): PartEntry[] {
  const { vault, settings } = p;
  const script = meridianScript(p.dep);
  const raised = vault.sold * vault.terms.unitPrice;
  const reserve = (raised * vault.terms.reserveBps) / BPS;
  const fee = (raised * settings.issueFeeBps) / (2n * BPS);
  const reserveDatum: VestingDatum = {
    beneficiary: { kind: "script", hash: scriptHashOf(script) },
    locker: { kind: "key", hash: vault.terms.issuer },
    vesting: [{ policyId: vault.terms.stablePolicy, assetName: vault.terms.stableName, total: reserve }],
    startTime: p.validFrom,
    endTime: vault.terms.maturity,
    recoveryTime: vault.terms.recovery,
  };
  return [
    spend.plutus({
      utxo: p.vaultUtxo,
      script: witness(script, p.refScripts),
      redeemer: {
        data: (tx) => R.closeFunding(tx.output("vault"), reserve > 0n ? tx.output("reserve") : 0),
      },
    }),
    output({
      label: "vault",
      address: p.vaultUtxo.output.address,
      value: withStable(valueOf(p.vaultUtxo), vault.terms, 0n),
      datum: {
        type: "inline",
        data: vaultToData({
          ...vault,
          stage: { kind: "active", acc: 0n, paid: 0n, raised },
        }),
      },
    }),
    reserve > 0n &&
      output({
        label: "reserve",
        address: reserveAddress(p.dep, vault.noteId),
        value: { lovelace: VAULT_LOVELACE, [stableUnit(vault.terms)]: reserve },
        datum: { type: "inline", data: vestingDatumToData(reserveDatum) },
      }),
    referenceInput({ utxo: p.settingsUtxo }),
    treasuryParts(p.dep, p.treasuryUtxo, vault.terms, fee),
    guard.pubKey({ keyHash: vault.terms.issuer }),
    validity({ from: p.validFrom, until: untilBefore(vault.terms) }),
  ].filter(Boolean) as PartEntry[];
}

/** A raise never closed by its deadline: the investor takes back what they paid. */
export function refundParts(p: {
  dep: Deployment;
  vaultUtxo: UTxO;
  vault: VaultDatum;
  positionUtxo: UTxO;
  position: PositionDatum;
  ownerAddress: string;
  /** Slot-aligned POSIX ms at or after the funding deadline. */
  validFrom: number;
}): PartEntry[] {
  const { vault, position } = p;
  if (vault.stage.kind !== "funding") throw new Error("Only a note still in funding can be refunded.");
  const script = meridianScript(p.dep);
  const refund = position.units * vault.terms.unitPrice;
  const inStable = valueOf(p.vaultUtxo)[stableUnit(vault.terms)] ?? 0n;
  const redeemer = { data: (tx: { output: (l: string) => number }) => R.refund(tx.output("vault")) };
  return [
    spend.plutus({ utxo: p.vaultUtxo, script, redeemer }),
    spend.plutus({ utxo: p.positionUtxo, script, redeemer }),
    mint.plutus({ script, redeemer: { data: R.units() }, assets: { [unitName(vault.noteId)]: -position.units } }),
    output({
      label: "vault",
      address: p.vaultUtxo.output.address,
      value: withStable(valueOf(p.vaultUtxo), vault.terms, inStable - refund),
      datum: { type: "inline", data: vaultToData({ ...vault, sold: vault.sold - position.units }) },
    }),
    output({ address: p.ownerAddress, value: { [stableUnit(vault.terms)]: refund } }),
    guard.pubKey({ keyHash: position.owner }),
    validity({ from: p.validFrom }),
  ];
}

export function depositParts(p: {
  dep: Deployment;
  vaultUtxo: UTxO;
  vault: VaultDatum;
  amount: bigint;
  settings: ProtocolSettings;
  settingsUtxo: UTxO;
  treasuryUtxo: UTxO;
  /** Reference-script UTxOs by script hash (`ctx113(...).refScripts`). */
  refScripts?: RefScripts;
}): PartEntry[] {
  const { vault, settings, amount } = p;
  if (vault.stage.kind !== "active") throw new Error("Deposits open after funding closes.");
  const script = meridianScript(p.dep);
  const { fee, net } = splitDeposit(amount, settings);
  const newPaid = vault.stage.paid + net;
  const cap = capOf(vault.terms, vault.stage.raised);
  if (newPaid > cap) throw new Error(`Deposit exceeds the cap; at most ${maxDeposit(vault, settings)}.`);
  const issueTotal = (vault.stage.raised * settings.issueFeeBps) / BPS;
  const tail = newPaid === cap ? issueTotal - issueTotal / 2n : 0n;
  const inStable = valueOf(p.vaultUtxo)[stableUnit(vault.terms)] ?? 0n;
  const next: VaultDatum = {
    ...vault,
    stage: { ...vault.stage, acc: vault.stage.acc + (net * SCALE) / vault.sold, paid: newPaid },
  };
  return [
    spend.plutus({
      utxo: p.vaultUtxo,
      script: witness(script, p.refScripts),
      redeemer: { data: (tx) => R.deposit(amount, tx.output("vault")) },
    }),
    output({
      label: "vault",
      address: p.vaultUtxo.output.address,
      value: withStable(valueOf(p.vaultUtxo), vault.terms, inStable + net),
      datum: { type: "inline", data: vaultToData(next) },
    }),
    referenceInput({ utxo: p.settingsUtxo }),
    treasuryParts(p.dep, p.treasuryUtxo, vault.terms, fee + tail),
  ];
}

export function pullReserveParts(p: {
  dep: Deployment;
  vaultUtxo: UTxO;
  vault: VaultDatum;
  vestingUtxo: UTxO;
  /** Protocol Settings (the vault checks no CIP-113 units are minted alongside). */
  settingsUtxo: UTxO;
  /** Slot-aligned POSIX ms: the on-chain "now" the vested amount is computed at. */
  validFrom: number;
  /** Reference-script UTxOs by script hash (`ctx113(...).refScripts`). */
  refScripts?: RefScripts;
}): { parts: PartEntry[]; pulled: bigint } {
  const { vault } = p;
  if (vault.stage.kind !== "active") throw new Error("No reserve before funding closes.");
  const script = meridianScript(p.dep);
  const stage = vault.stage;
  const total = (stage.raised * vault.terms.reserveBps) / BPS;
  const start = vestingStartOf(p.vestingUtxo);
  const held = valueOf(p.vestingUtxo)[stableUnit(vault.terms)] ?? 0n;
  const mustStay = total - vestedQuantity(total, start, vault.terms.maturity, p.validFrom);
  const room = capOf(vault.terms, stage.raised) - stage.paid;
  let pulled = held - mustStay;
  if (pulled > room) pulled = room;
  if (pulled <= 0n) throw new Error("Nothing to pull from the reserve yet.");
  const left = held - pulled;
  const inStable = valueOf(p.vaultUtxo)[stableUnit(vault.terms)] ?? 0n;
  const reserveDatum: VestingDatum = {
    beneficiary: { kind: "script", hash: scriptHashOf(script) },
    locker: { kind: "key", hash: vault.terms.issuer },
    vesting: [{ policyId: vault.terms.stablePolicy, assetName: vault.terms.stableName, total }],
    startTime: start,
    endTime: vault.terms.maturity,
    recoveryTime: vault.terms.recovery,
  };
  const nextStage: Stage = {
    ...stage,
    acc: stage.acc + (pulled * SCALE) / vault.sold,
    paid: stage.paid + pulled,
  };
  return {
    pulled,
    parts: [
      spend.plutus({ utxo: p.vestingUtxo, script: vestingScript(), redeemer: { data: claimRedeemer() } }),
      left > 0n &&
        output({
          label: "reserve",
          address: p.vestingUtxo.output.address,
          value: withStable(valueOf(p.vestingUtxo), vault.terms, left),
          datum: { type: "inline", data: vestingDatumToData(reserveDatum) },
        }),
      withdrawal.plutus({ script: witness(script, p.refScripts), redeemer: { data: mConStr0([]) }, amount: 0n }),
      spend.plutus({
        utxo: p.vaultUtxo,
        script: witness(script, p.refScripts),
        redeemer: {
          data: (tx) => R.pullReserve(tx.output("vault")),
        },
      }),
      output({
        label: "vault",
        address: p.vaultUtxo.output.address,
        value: withStable(valueOf(p.vaultUtxo), vault.terms, inStable + pulled),
        datum: { type: "inline", data: vaultToData({ ...vault, stage: nextStage }) },
      }),
      referenceInput({ utxo: p.settingsUtxo }),
      validity({ from: p.validFrom }),
    ].filter(Boolean) as PartEntry[],
  };
}

export function claimParts(p: {
  dep: Deployment;
  vaultUtxo: UTxO;
  vault: VaultDatum;
  positionUtxo: UTxO;
  position: PositionDatum;
  ownerAddress: string;
}): { parts: PartEntry[]; payout: bigint } {
  const { vault, position } = p;
  if (vault.stage.kind !== "active") throw new Error("Nothing to claim before funding closes.");
  const script = meridianScript(p.dep);
  const payout = pendingPayout(position, vault);
  const inStable = valueOf(p.vaultUtxo)[stableUnit(vault.terms)] ?? 0n;
  const redeemer = { data: (tx: { output: (l: string) => number }) => R.claim(tx.output("vault"), tx.output("position")) };
  return {
    payout,
    parts: [
      spend.plutus({ utxo: p.vaultUtxo, script, redeemer }),
      spend.plutus({ utxo: p.positionUtxo, script, redeemer }),
      output({
        label: "vault",
        address: p.vaultUtxo.output.address,
        value: withStable(valueOf(p.vaultUtxo), vault.terms, inStable - payout),
        datum: { type: "inline", data: vaultToData(vault) },
      }),
      output({
        label: "position",
        address: p.positionUtxo.output.address,
        value: valueOf(p.positionUtxo),
        datum: { type: "inline", data: positionToData({ ...position, snapshot: vault.stage.acc }) },
      }),
      payout > 0n &&
        output({
          address: p.ownerAddress,
          value: { [stableUnit(vault.terms)]: payout },
        }),
      guard.pubKey({ keyHash: position.owner }),
    ].filter(Boolean) as PartEntry[],
  };
}

/**
 * Move `units` of a position to an allow-listed investor `to` (payment key
 * hash). The accumulator snapshot travels with the units, so any unclaimed
 * revenue moves with them; claim first to keep it.
 */
export function transferPositionParts(p: {
  dep: Deployment;
  positionUtxo: UTxO;
  position: PositionDatum;
  units: bigint;
  to: string;
  settingsUtxo: UTxO;
  allowlistUtxo: UTxO;
}): PartEntry[] {
  const { position, units } = p;
  if (units <= 0n || units > position.units) throw new Error(`Can move 1 to ${position.units} units.`);
  const script = meridianScript(p.dep);
  const policy = scriptHashOf(script);
  const kept = position.units - units;
  const unit = policy + unitName(position.noteId);
  return [
    spend.plutus({
      utxo: p.positionUtxo,
      script,
      redeemer: {
        data: (tx) => R.transfer(units, p.to, tx.output("new"), kept > 0n ? tx.output("kept") : null),
      },
    }),
    output({
      label: "new",
      address: p.positionUtxo.output.address,
      value: { lovelace: POSITION_LOVELACE, [unit]: units },
      datum: { type: "inline", data: positionToData({ ...position, owner: p.to, units }) },
    }),
    kept > 0n &&
      output({
        label: "kept",
        address: p.positionUtxo.output.address,
        value: { lovelace: POSITION_LOVELACE, [unit]: kept },
        datum: { type: "inline", data: positionToData({ ...position, units: kept }) },
      }),
    referenceInput({ utxo: p.settingsUtxo }),
    referenceInput({ utxo: p.allowlistUtxo }),
    guard.pubKey({ keyHash: position.owner }),
  ].filter(Boolean) as PartEntry[];
}

// ------------------------------------------------------------------- queries

export type Fetcher = { fetchAddressUTxOs(address: string, asset?: string): Promise<UTxO[]> };

export async function findVault(
  fetcher: Fetcher,
  dep: Deployment,
  noteId: string,
): Promise<{ utxo: UTxO; datum: VaultDatum }> {
  const unit = scriptHashOf(meridianScript(dep)) + nftName(noteId);
  const utxos = await fetcher.fetchAddressUTxOs(meridianAddress(dep));
  const utxo = utxos.find((u) => u.output.amount.some((a) => a.unit === unit));
  if (!utxo?.output.plutusData) throw new Error(`Vault of note ${noteId} not found.`);
  const d = decodeMeridianDatum(utxo.output.plutusData);
  if (d.kind !== "vault") throw new Error("Not a vault datum.");
  return { utxo, datum: d.datum };
}

export async function findPositions(
  fetcher: Fetcher,
  dep: Deployment,
  noteId: string,
  owner?: string,
): Promise<{ utxo: UTxO; datum: PositionDatum }[]> {
  const unit = scriptHashOf(meridianScript(dep)) + unitName(noteId);
  const utxos = await fetcher.fetchAddressUTxOs(meridianAddress(dep));
  return utxos
    .filter((u) => u.output.amount.some((a) => a.unit === unit) && u.output.plutusData)
    .map((u) => ({ utxo: u, d: decodeMeridianDatum(u.output.plutusData!) }))
    .filter((x) => x.d.kind === "position" && (!owner || x.d.datum.owner === owner))
    .map((x) => ({ utxo: x.utxo, datum: x.d.datum as PositionDatum }));
}

export async function findReserve(fetcher: Fetcher, dep: Deployment, noteId: string): Promise<UTxO | undefined> {
  const utxos = await fetcher.fetchAddressUTxOs(reserveAddress(dep, noteId));
  return utxos[0];
}

async function findByUnit(fetcher: Fetcher, address: string, unit: string): Promise<UTxO> {
  const utxos = await fetcher.fetchAddressUTxOs(address);
  const u = utxos.find((x) => x.output.amount.some((a) => a.unit === unit));
  if (!u) throw new Error(`No UTxO holding ${unit} at ${address}.`);
  return u;
}

export const findSettings = (fetcher: Fetcher, dep: Deployment) =>
  findByUnit(fetcher, dep.settingsAddress, dep.settingsPolicy + dep.settingsName);

export const findTreasury = (fetcher: Fetcher, dep: Deployment) =>
  findByUnit(fetcher, dep.treasury.address, dep.settings.treasuryPolicy + dep.settings.treasuryName);

/**
 * An open test stablecoin: a native policy anyone can mint under (`all []`).
 * For testnets only — lets anyone try the protocol without a faucet.
 */
export const OPEN_TEST_STABLE = { type: "all" as const, scripts: [] };
export const TEST_STABLE_NAME = textToHex("tUSDCx");

/** Mint `amount` (base units) of the open test stablecoin to `address`. */
export function mintTestStableParts(address: string, amount: bigint): PartEntry[] {
  return [
    mint.native({ script: OPEN_TEST_STABLE, assets: { [TEST_STABLE_NAME]: amount } }),
    output({ address, value: { [testStablePolicy() + TEST_STABLE_NAME]: amount } }),
  ];
}

export const testStablePolicy = () => resolveNativeScriptHash(OPEN_TEST_STABLE);

/** Parse a deployment JSON written by the demo (bigints stored as "123n"). */
export function parseDeployment(json: string): { dep: Deployment; stablePolicy: string } {
  return JSON.parse(json, (_k, x) => (typeof x === "string" && /^-?\d+n$/.test(x) ? BigInt(x.slice(0, -1)) : x));
}

/** All note vaults at the Meridian address. */
export async function listVaults(fetcher: Fetcher, dep: Deployment): Promise<{ utxo: UTxO; datum: VaultDatum }[]> {
  const utxos = await fetcher.fetchAddressUTxOs(meridianAddress(dep));
  return utxos
    .filter((u) => u.output.plutusData)
    .map((u) => ({ utxo: u, d: decodeMeridianDatum(u.output.plutusData!) }))
    .filter((x) => x.d.kind === "vault")
    .map((x) => ({ utxo: x.utxo, datum: x.d.datum as VaultDatum }));
}

export const findAllowlist = (fetcher: Fetcher, dep: Deployment) =>
  findByUnit(fetcher, dep.allowlist.address, dep.settings.allowlistPolicy + dep.settings.allowlistName);

/** Any Blockfrost-compatible provider (BlockfrostProvider, YaciProvider). */
export type RawGetter = { get(path: string): Promise<any> };

/**
 * The company profile published with a note (metadata of its CreateNote tx),
 * or null. Reads the NFT's first mint through the Blockfrost-style API.
 */
export async function fetchCompany(api: RawGetter, dep: Deployment, noteId: string): Promise<Company | null> {
  try {
    const unit = scriptHashOf(meridianScript(dep)) + nftName(noteId);
    const asset = await api.get(`assets/${unit}`);
    const entries = await api.get(`txs/${asset.initial_mint_tx_hash}/metadata`);
    const entry = (entries as { label: string; json_metadata: any }[]).find((e) => e.label === String(COMPANY_METADATA_LABEL));
    if (!entry) return null;
    const j = entry.json_metadata;
    const text = (v: unknown) => (Array.isArray(v) ? v.join("") : String(v ?? ""));
    return { name: text(j.name), sector: text(j.sector), revenue: text(j.revenue), description: text(j.description), website: j.website ? text(j.website) : undefined };
  } catch {
    return null;
  }
}
