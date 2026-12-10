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
  type Deployment,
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

type Ctx113 = { dep: Deployment; core: Cip113Deployment; mod: UnitsModule; meridian: PlutusScript; node: UTxO };

const w0 = (script: PlutusScript, data: Data | ((tx: { referenceInput: (u: UTxO) => number }) => Data)) =>
  withdrawal.plutus({ script, redeemer: { data: data as never }, amount: 0n });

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
      script: core.programmableLogicBase,
      redeemer: { data: (tx) => baseSpendRedeemer(tx.referenceInput(c.core.refs.protocolParams), wdrlIdx) },
    }),
    w0(core.programmableLogicGlobal, transferAct()),
    w0(core.transfer, (tx) => transferRedeemer([{ nodeIdx: tx.referenceInput(c.node) }])),
    w0(c.mod.transfer, mConStr0([])),
  ];
}

/** Mint or burn note units through issuance_mint (+ core and our issuance logic). */
function unitsMint(c: Ctx113, assets: Record<string, bigint>): PartEntry[] {
  return [
    mint.plutus({
      script: c.mod.issuanceMint,
      redeemer: { data: (tx) => issuanceMintRedeemer(tx.referenceInput(c.core.refs.protocolParams)) },
      assets,
    }),
    w0(c.core.core.issuanceLogic, (tx) =>
      issuanceLogicRedeemer([{ policy: c.mod.unitsPolicy, index: tx.referenceInput(c.node), proof: "ref" }]),
    ),
    w0(c.mod.issuance, MINT_BURN),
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
      script: c.meridian,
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
        script: c.meridian,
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
    spend.plutus({ utxo: c.vaultUtxo, script: c.meridian, redeemer: { data: (tx) => R.refund(tx.output("vault")) } }),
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

export { capOf };
