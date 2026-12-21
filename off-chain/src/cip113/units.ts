// Meridian stage 2: note units as CIP-113 programmable tokens (spec/cip113.md).
//
// Module scripts (on-chain/validators/meridian_units.ak), the registry insert,
// and the Meridian actions that touch holdings, wired through the CIP-113 core:
// PLB spend → programmable_logic_global (dispatcher) → transfer delegate → our
// transfer logic; mints through issuance_mint + the core issuance_logic + ours.
// Patterns follow ContractsLibrary's event_triggered module (Apache-2.0).

import {
  applyScript,
  baseSpendRedeemer,
  issuanceLogicRedeemer,
  issuanceMintRedeemer,
  registryInsertRedeemer,
  registryNodeToData,
  scriptAddressOf,
  scriptHashOf,
  transferAct,
  transferRedeemer,
  withdrawalIndexOf,
  type WithdrawalKey,
} from "@contracts-library/meshjs";
import {
  applyParamsToScript,
  type Data,
  guard,
  mConStr0,
  mConStr1,
  mint,
  output,
  type PartEntry,
  type PlutusScript,
  referenceInput,
  spend,
  type UTxO,
  validity,
  withdrawal,
} from "@meshsdk/core";

import { bundledBlueprint } from "../blueprint.generated.js";
import {
  capOf,
  decodeMeridianDatum,
  type Deployment,
  meridianScript,
  pendingPayout,
  type PositionDatum,
  positionToData,
  R,
  stableUnit,
  unitName,
  untilBefore,
  valueOf,
  type VaultDatum,
  vaultToData,
  withStable,
} from "../meridian.js";
import type { Cip113Deployment } from "./deploy.js";

const MIN_ADA = 2_000_000n;
const EMPTY_VKEY = { kind: "key" as const, hash: "" };

// ------------------------------------------------------------------- scripts

function code(title: string): string {
  const v = bundledBlueprint?.validators.find((x) => x.title === title);
  if (!v) throw new Error(`${title} not in the bundled blueprint: build on-chain first.`);
  return v.compiledCode;
}

const apply = (c: string, params: Data[]): PlutusScript => ({ code: applyParamsToScript(c, params, "Mesh"), version: "V3" });

export type UnitsModule = {
  issuance: PlutusScript;
  transfer: PlutusScript;
  issuanceMint: PlutusScript;
  unitsPolicy: string;
  plbHash: string;
};

export function unitsModule(p: {
  core: Cip113Deployment;
  admin: string;
  meridianHash: string;
  settingsPolicy: string;
  settingsName: string;
}): UnitsModule {
  const issuance = apply(code("meridian_units.units_issuance.withdraw"), [p.admin, p.meridianHash, p.core.core.registryNodeCs]);
  const transfer = apply(code("meridian_units.units_transfer.withdraw"), [p.settingsPolicy, p.settingsName, p.meridianHash]);
  // The permanent per-token policy: issuance_mint applied with our issuance credential.
  const issuanceMint = applyScript(p.core.issuanceMintCode, [mConStr1([scriptHashOf(issuance)]), p.core.core.paramsPolicy]);
  return {
    issuance,
    transfer,
    issuanceMint,
    unitsPolicy: scriptHashOf(issuanceMint),
    plbHash: scriptHashOf(p.core.core.programmableLogicBase),
  };
}

const ADMIN: Data = mConStr0([]);
const MINT_BURN: Data = mConStr1([]);

/** The PLB address owned (CIP-113 stake credential) by `ownerKey`. */
export function holdingAddress(core: Cip113Deployment, ownerKey: string): string {
  return scriptAddressOf(scriptHashOf(core.core.programmableLogicBase), core.config.networkId, { hash: ownerKey, isScript: false });
}

// ------------------------------------------------------------- registration

/** Registry insert of the units policy, covering the origin (first) node. */
export function registerUnitsParts(p: {
  core: Cip113Deployment;
  units: UnitsModule;
  admin: string;
  covering: UTxO;
  coveringNext: string;
}): PartEntry[] {
  const { core: d, units: u } = p;
  const issuanceCred = { kind: "script" as const, hash: scriptHashOf(u.issuance) };
  const nodeAddr = scriptAddressOf(d.core.registryNodeCs, d.config.networkId);
  const covering = {
    key: "", next: u.unitsPolicy, mintingLogic: EMPTY_VKEY, transferLogic: EMPTY_VKEY,
    thirdPartyLogic: EMPTY_VKEY, unfrackingLogic: EMPTY_VKEY, globalStateCs: "",
  };
  const node = {
    key: u.unitsPolicy,
    next: p.coveringNext,
    mintingLogic: issuanceCred,
    transferLogic: { kind: "script" as const, hash: scriptHashOf(u.transfer) },
    thirdPartyLogic: issuanceCred,
    unfrackingLogic: EMPTY_VKEY, // forbidden
    globalStateCs: "",
  };
  return [
    spend.plutus({ utxo: p.covering, script: d.core.registry, redeemer: { data: mConStr0([]) } }),
    mint.plutus({
      script: d.core.registry,
      redeemer: { data: registryInsertRedeemer(u.unitsPolicy, issuanceCred) },
      assets: { [u.unitsPolicy]: 1n },
    }),
    withdrawal.plutus({ script: u.issuance, redeemer: { data: ADMIN }, amount: 0n }),
    guard.pubKey({ keyHash: p.admin }),
    ...[covering, node].map((n) =>
      output({
        address: nodeAddr,
        value: { lovelace: MIN_ADA, [d.core.registryNodeCs + n.key]: 1n },
        datum: { type: "inline", data: registryNodeToData(n) },
      }),
    ),
    referenceInput({ utxo: d.refs.cborHex }),
  ];
}

// ------------------------------------------------------------------ plumbing

export type Ctx113 = {
  dep: Deployment;
  core: Cip113Deployment;
  mod: UnitsModule;
  meridian: PlutusScript;
  node: UTxO;
  /** Reference-script UTxOs by script hash: keeps units txs under the size limit. */
  refScripts?: Record<string, UTxO>;
};

/** A script by reference when one is published, attached otherwise. */
function S(c: Ctx113, script: PlutusScript) {
  const hash = scriptHashOf(script);
  const ref = c.refScripts?.[hash];
  return ref ? { reference: ref, scriptHash: hash, version: "V3" as const } : script;
}

const w0 = (c: Ctx113, script: PlutusScript, data: Data | ((tx: { referenceInput: (u: UTxO) => number }) => Data)) =>
  withdrawal.plutus({ script: S(c, script) as never, redeemer: { data: data as never }, amount: 0n });

/** Index of the dispatcher among all of the tx's (script) withdrawals. */
function plgIndex(c: Ctx113, scripts: PlutusScript[]): number {
  const keys: WithdrawalKey[] = scripts.map((s) => ({ hash: scriptHashOf(s), isScript: true }));
  return withdrawalIndexOf(keys, { hash: c.core.core.programmableLogicGlobalHash, isScript: true });
}

/** Spend a PLB holding through the owner-transfer path. */
function holdingSpend(c: Ctx113, holding: UTxO, withdrawals: PlutusScript[]): PartEntry[] {
  const core = c.core.core;
  const chain = [core.programmableLogicGlobal, core.transfer, c.mod.transfer];
  const wdrlIdx = plgIndex(c, [...chain, ...withdrawals]);
  return [
    spend.plutus({
      utxo: holding,
      script: S(c, core.programmableLogicBase) as never,
      redeemer: { data: (tx) => baseSpendRedeemer(tx.referenceInput(c.core.refs.protocolParams), wdrlIdx) },
    }),
    w0(c, core.programmableLogicGlobal, transferAct()),
    w0(c, core.transfer, (tx) => transferRedeemer([{ nodeIdx: tx.referenceInput(c.node) }])),
    w0(c, c.mod.transfer, mConStr0([])),
  ];
}

/** Mint or burn note units through issuance_mint (+ core and our issuance logic). */
function unitsMint(c: Ctx113, assets: Record<string, bigint>): PartEntry[] {
  return [
    mint.plutus({
      script: S(c, c.mod.issuanceMint) as never,
      redeemer: { data: (tx) => issuanceMintRedeemer(tx.referenceInput(c.core.refs.protocolParams)) },
      assets,
    }),
    w0(c, c.core.core.issuanceLogic, (tx) =>
      issuanceLogicRedeemer([{ policy: c.mod.unitsPolicy, index: tx.referenceInput(c.node), proof: "ref" }]),
    ),
    w0(c, c.mod.issuance, MINT_BURN),
  ];
}

const refs = (c: Ctx113, settingsUtxo: UTxO, allowlistUtxo: UTxO): PartEntry[] => [
  referenceInput({ utxo: c.core.refs.protocolParams }),
  referenceInput({ utxo: c.node }),
  referenceInput({ utxo: settingsUtxo }),
  referenceInput({ utxo: allowlistUtxo }),
];

// ------------------------------------------------------------------- actions

export function buyParts113(c: Ctx113 & {
  vaultUtxo: UTxO; vault: VaultDatum; units: bigint; owner: string; settingsUtxo: UTxO; allowlistUtxo: UTxO;
}): PartEntry[] {
  const { vault, units } = c;
  const inStable = valueOf(c.vaultUtxo)[stableUnit(vault.terms)] ?? 0n;
  const holding: PositionDatum = { noteId: vault.noteId, owner: c.owner, units, snapshot: 0n };
  return [
    spend.plutus({
      utxo: c.vaultUtxo,
      script: S(c, c.meridian) as never,
      redeemer: { data: (tx) => R.buy(units, tx.output("vault"), tx.output("position")) },
    }),
    ...unitsMint(c, { [unitName(vault.noteId)]: units }),
    output({
      label: "vault",
      address: c.vaultUtxo.output.address,
      value: withStable(valueOf(c.vaultUtxo), vault.terms, inStable + units * vault.terms.unitPrice),
      datum: { type: "inline", data: vaultToData({ ...vault, sold: vault.sold + units }) },
    }),
    output({
      label: "position",
      address: holdingAddress(c.core, c.owner),
      value: { lovelace: MIN_ADA, [c.mod.unitsPolicy + unitName(vault.noteId)]: units },
      datum: { type: "inline", data: positionToData(holding) },
    }),
    guard.pubKey({ keyHash: c.owner }),
    ...refs(c, c.settingsUtxo, c.allowlistUtxo),
    validity({ until: untilBefore(vault.terms) }),
  ];
}

export function claimParts113(c: Ctx113 & {
  vaultUtxo: UTxO; vault: VaultDatum; holding: UTxO; position: PositionDatum; ownerAddress: string;
  settingsUtxo: UTxO; allowlistUtxo: UTxO;
}): { parts: PartEntry[]; payout: bigint } {
  const { vault, position } = c;
  if (vault.stage.kind !== "active") throw new Error("Nothing to claim before funding closes.");
  const payout = pendingPayout(position, vault);
  const inStable = valueOf(c.vaultUtxo)[stableUnit(vault.terms)] ?? 0n;
  return {
    payout,
    parts: [
      spend.plutus({
        utxo: c.vaultUtxo,
        script: S(c, c.meridian) as never,
        redeemer: { data: (tx) => R.claim(tx.output("vault"), tx.output("position")) },
      }),
      ...holdingSpend(c, c.holding, []),
      output({
        label: "vault",
        address: c.vaultUtxo.output.address,
        value: withStable(valueOf(c.vaultUtxo), vault.terms, inStable - payout),
        datum: { type: "inline", data: vaultToData(vault) },
      }),
      output({
        label: "position",
        address: c.holding.output.address,
        value: valueOf(c.holding),
        datum: { type: "inline", data: positionToData({ ...position, snapshot: vault.stage.acc }) },
      }),
      payout > 0n && output({ address: c.ownerAddress, value: { [stableUnit(vault.terms)]: payout } }),
      guard.pubKey({ keyHash: position.owner }),
      ...refs(c, c.settingsUtxo, c.allowlistUtxo),
    ].filter(Boolean) as PartEntry[],
  };
}

/** Owner transfer of (part of) a holding to an allow-listed investor. */
export function transferParts113(c: Ctx113 & {
  holding: UTxO; position: PositionDatum; units: bigint; to: string; settingsUtxo: UTxO; allowlistUtxo: UTxO;
}): PartEntry[] {
  const { position, units } = c;
  if (units <= 0n || units > position.units) throw new Error(`Can move 1 to ${position.units} units.`);
  const unit = c.mod.unitsPolicy + unitName(position.noteId);
  const kept = position.units - units;
  return [
    ...holdingSpend(c, c.holding, []),
    output({
      address: holdingAddress(c.core, c.to),
      value: { lovelace: MIN_ADA, [unit]: units },
      datum: { type: "inline", data: positionToData({ ...position, owner: c.to, units }) },
    }),
    kept > 0n &&
      output({
        address: c.holding.output.address,
        value: { lovelace: MIN_ADA, [unit]: kept },
        datum: { type: "inline", data: positionToData({ ...position, units: kept }) },
      }),
    guard.pubKey({ keyHash: position.owner }),
    ...refs(c, c.settingsUtxo, c.allowlistUtxo),
  ].filter(Boolean) as PartEntry[];
}

export function refundParts113(c: Ctx113 & {
  vaultUtxo: UTxO; vault: VaultDatum; holding: UTxO; position: PositionDatum; ownerAddress: string;
  settingsUtxo: UTxO; allowlistUtxo: UTxO; validFrom: number;
}): PartEntry[] {
  const { vault, position } = c;
  const refund = position.units * vault.terms.unitPrice;
  const inStable = valueOf(c.vaultUtxo)[stableUnit(vault.terms)] ?? 0n;
  const core = c.core.core;
  return [
    spend.plutus({ utxo: c.vaultUtxo, script: S(c, c.meridian) as never, redeemer: { data: (tx) => R.refund(tx.output("vault")) } }),
    ...holdingSpend(c, c.holding, [core.issuanceLogic, c.mod.issuance]),
    ...unitsMint(c, { [unitName(vault.noteId)]: -position.units }),
    output({
      label: "vault",
      address: c.vaultUtxo.output.address,
      value: withStable(valueOf(c.vaultUtxo), vault.terms, inStable - refund),
      datum: { type: "inline", data: vaultToData({ ...vault, sold: vault.sold - position.units }) },
    }),
    output({ address: c.ownerAddress, value: { [stableUnit(vault.terms)]: refund } }),
    guard.pubKey({ keyHash: position.owner }),
    ...refs(c, c.settingsUtxo, c.allowlistUtxo),
    validity({ from: c.validFrom }),
  ];
}

/**
 * After full repayment: settle what the holding is owed and burn its units,
 * freeing its min-ADA (F-02). The last holder's close lets the issuer close the vault.
 */
export function closePositionParts113(c: Ctx113 & {
  vaultUtxo: UTxO; vault: VaultDatum; holding: UTxO; position: PositionDatum; ownerAddress: string;
  settingsUtxo: UTxO; allowlistUtxo: UTxO;
}): { parts: PartEntry[]; payout: bigint } {
  const { vault, position } = c;
  if (vault.stage.kind !== "active" || vault.stage.paid < capOf(vault.terms, vault.stage.raised)) {
    throw new Error("Positions close once the note is fully repaid.");
  }
  const payout = pendingPayout(position, vault);
  const inStable = valueOf(c.vaultUtxo)[stableUnit(vault.terms)] ?? 0n;
  const core = c.core.core;
  return {
    payout,
    parts: [
      spend.plutus({
        utxo: c.vaultUtxo,
        script: S(c, c.meridian) as never,
        redeemer: { data: (tx) => R.closePosition(tx.output("vault")) },
      }),
      ...holdingSpend(c, c.holding, [core.issuanceLogic, c.mod.issuance]),
      ...unitsMint(c, { [unitName(vault.noteId)]: -position.units }),
      output({
        label: "vault",
        address: c.vaultUtxo.output.address,
        value: withStable(valueOf(c.vaultUtxo), vault.terms, inStable - payout),
        datum: { type: "inline", data: vaultToData({ ...vault, sold: vault.sold - position.units }) },
      }),
      payout > 0n && output({ address: c.ownerAddress, value: { [stableUnit(vault.terms)]: payout } }),
      guard.pubKey({ keyHash: position.owner }),
      ...refs(c, c.settingsUtxo, c.allowlistUtxo),
    ].filter(Boolean) as PartEntry[],
  };
}

export { capOf };

// ------------------------------------------------------------------- queries

type Fetcher = { fetchAddressUTxOs: (address: string, asset?: string) => Promise<UTxO[]> };

/** The registry node of the units policy (reference input of every units tx). */
export async function findUnitsNode(provider: Fetcher, core: Cip113Deployment, mod: UnitsModule): Promise<UTxO> {
  const unit = core.core.registryNodeCs + mod.unitsPolicy;
  const node = (await provider.fetchAddressUTxOs(scriptAddressOf(core.core.registryNodeCs, core.config.networkId)))
    .find((u) => u.output.amount.some((a) => a.unit === unit));
  if (!node) throw new Error("The units policy is not registered in the CIP-113 registry.");
  return node;
}

/** PLB holdings of one note owned by `ownerKey`. */
export async function findHoldings(
  provider: Fetcher, core: Cip113Deployment, mod: UnitsModule, noteId: string, ownerKey: string,
): Promise<{ utxo: UTxO; datum: PositionDatum }[]> {
  const unit = mod.unitsPolicy + unitName(noteId);
  return (await provider.fetchAddressUTxOs(holdingAddress(core, ownerKey)))
    .filter((u) => u.output.amount.some((a) => a.unit === unit) && u.output.plutusData)
    .map((u) => ({ utxo: u, datum: decodeMeridianDatum(u.output.plutusData!).datum as PositionDatum }))
    .filter((h) => h.datum.noteId === noteId);
}


/** Everything a units tx needs, from a deployment record. */
export async function ctx113(provider: Fetcher, dep: Deployment): Promise<Ctx113> {
  if (!dep.cip113) throw new Error("This deployment has no CIP-113 units module.");
  const core = dep.cip113.core as Cip113Deployment;
  const mod = dep.cip113.units as UnitsModule;
  const refScripts: Record<string, UTxO> = {};
  const fetchOut = (provider as Partial<{ fetchUTxOs: (h: string, i?: number) => Promise<UTxO[]> }>).fetchUTxOs;
  for (const [hash, ref] of Object.entries(dep.refScripts ?? {})) {
    const utxo = fetchOut ? (await fetchOut.call(provider, ref.txHash, ref.outputIndex)).find((u) => u.input.outputIndex === ref.outputIndex) : undefined;
    if (utxo) refScripts[hash] = utxo;
  }
  return { dep, core, mod, meridian: meridianScript(dep), node: await findUnitsNode(provider, core, mod), refScripts };
}
