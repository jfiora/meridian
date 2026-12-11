// Deploying the CIP-113 core (Cardano Foundation reference implementation) on
// a network, as ContractsLibrary's e2e does (offchain/meshjs/e2e/src/cip113/
// deploy.ts, Apache-2.0), rewritten with MeshJS v2 parts. Done once per network;
// every programmable token (Meridian units included) then registers into it.

import {
  type CoreConfig,
  type CoreDeployment,
  type CoreRefs,
  registryNodeToData,
  rewardAddressOf,
  scriptAddressOf,
  scriptHashOf,
} from "@contracts-library/meshjs";
import { certificate, guard, mConStr0, mint, output, referenceInput, spend, type UTxO, withdrawal } from "@meshsdk/core";

import { type Ctx, keyHashOf, run } from "../deploy.js";
import { issuanceMintCompiledCode } from "./blueprint.js";
import { issuanceCborHexToData, multisigSignature, multisigToData, protocolParamsToData } from "./data.js";
import { applyCoreScripts } from "./scripts.js";
import { issuanceTemplate } from "./template.js";

const MIN_ADA = 2_000_000n;
const TEMPLATE_LOCK_ADA = 15_000_000n;
const SENTINEL_NEXT = "ff".repeat(30);
const EMPTY_VKEY = { kind: "key" as const, hash: "" };
const hex = (t: string) => Array.from(new TextEncoder().encode(t), (b) => b.toString(16).padStart(2, "0")).join("");
const ISSUANCE_CBOR_HEX_NAME = hex("IssuanceCborHex");
const PROTOCOL_PARAMS_NAME = hex("ProtocolParams");
const UPGRADE_MULTISIG_NAME = hex("UpgradeMultisig");

export type Cip113Deployment = CoreDeployment & { refs: CoreRefs & { upgradeConfig: UTxO } };

const key = (u: { txHash: string; outputIndex: number }) => `${u.txHash}#${u.outputIndex}`;

async function utxoAt(ctx: Ctx, address: string, unit?: string): Promise<UTxO> {
  for (let i = 0; i < 60; i++) {
    const utxos = await ctx.provider.fetchAddressUTxOs(address);
    const found = unit ? utxos.find((u) => u.output.amount.some((a) => a.unit === unit)) : utxos[utxos.length - 1];
    if (found) return found;
    await new Promise((r) => setTimeout(r, 2_000));
  }
  throw new Error(`no UTxO${unit ? ` holding ${unit}` : ""} appeared at ${address}`);
}

export async function deployCip113Core(ctx: Ctx): Promise<Cip113Deployment> {
  const me = await ctx.wallet.getChangeAddress();
  const keyHash = await keyHashOf(ctx);
  const networkId = ctx.networkId;

  // 0. Four fresh one-shot seeds, kept out of coin selection until each is used.
  const seedTx = await run(ctx, [0, 1, 2, 3].map((i) => output({ address: me, value: { lovelace: 5_000_000n }, label: `seed${i}` })));
  const mine = await ctx.provider.fetchAddressUTxOs(me);
  const seeds = [0, 1, 2, 3].map((i) => mine.find((u) => u.input.txHash === seedTx && u.input.outputIndex === i));
  if (seeds.some((s) => !s)) throw new Error("seed outputs not found");
  const [paramsRef, registryRef, cborRef, configRef] = seeds as UTxO[];
  const reserved = new Set(seeds.map((s) => key(s!.input)));
  const canSelect = (u: { txHash: string; outputIndex: number }) => !reserved.has(key(u));
  const ref = (u: UTxO) => ({ txHash: u.input.txHash, outputIndex: u.input.outputIndex });

  const config: CoreConfig = {
    networkId,
    maxInlineDatumBytes: 1024,
    alwaysFailNonce: "ab".repeat(32),
    protocolParamsRef: ref(paramsRef),
    registryRef: ref(registryRef),
    cborHexRef: ref(cborRef),
    upgradeConfigRef: ref(configRef),
  };
  const core = applyCoreScripts(config);

  // 1. Register every withdraw-0 credential (legacy no-deposit-witness certs).
  await run(ctx, [core.programmableLogicGlobal, core.transfer, core.thirdParty, core.unfracking, core.issuanceLogic, core.upgradeMultisig]
    .map((s) => certificate.legacyStakeRegistration({ stake: rewardAddressOf(scriptHashOf(s), networkId) })), { canSelect });

  // 2. Registry origin node + issuance template + upgrade-multisig config, in one tx.
  const template = issuanceTemplate(issuanceMintCompiledCode, "00".repeat(28), core.paramsPolicy);
  await run(ctx, [
    spend.pubKey({ utxo: registryRef }),
    spend.pubKey({ utxo: cborRef }),
    spend.pubKey({ utxo: configRef }),
    mint.plutus({ script: core.registry, redeemer: { data: mConStr0([]) }, assets: { "": 1n } }),
    output({
      address: scriptAddressOf(core.registryNodeCs, networkId),
      value: { lovelace: MIN_ADA, [core.registryNodeCs]: 1n },
      datum: {
        type: "inline",
        data: registryNodeToData({
          key: "", next: SENTINEL_NEXT, mintingLogic: EMPTY_VKEY, transferLogic: EMPTY_VKEY,
          thirdPartyLogic: EMPTY_VKEY, unfrackingLogic: EMPTY_VKEY, globalStateCs: "",
        }),
      },
    }),
    mint.plutus({ script: core.issuanceCborHexMint, redeemer: { data: mConStr0([]) }, assets: { [ISSUANCE_CBOR_HEX_NAME]: 1n } }),
    output({
      address: scriptAddressOf(core.alwaysFailHash, networkId),
      value: { lovelace: TEMPLATE_LOCK_ADA, [core.cborHexCs + ISSUANCE_CBOR_HEX_NAME]: 1n },
      datum: { type: "inline", data: issuanceCborHexToData(template.prefix, template.postfix) },
    }),
    mint.plutus({ script: core.upgradeMultisig, redeemer: { data: mConStr0([]) }, assets: { [UPGRADE_MULTISIG_NAME]: 1n } }),
    output({
      address: scriptAddressOf(core.upgradeMultisigHash, networkId),
      value: { lovelace: MIN_ADA, [core.upgradeMultisigHash + UPGRADE_MULTISIG_NAME]: 1n },
      datum: { type: "inline", data: multisigToData(multisigSignature(keyHash)) },
    }),
  ], { canSelect });
  reserved.delete(key(registryRef.input));
  reserved.delete(key(cborRef.input));
  reserved.delete(key(configRef.input));

  const upgradeConfig = await utxoAt(ctx, scriptAddressOf(core.upgradeMultisigHash, networkId), core.upgradeMultisigHash + UPGRADE_MULTISIG_NAME);

  // 3. Protocol params genesis, authorised by the upgrade multisig (us).
  await run(ctx, [
    spend.pubKey({ utxo: paramsRef }),
    referenceInput({ utxo: upgradeConfig }),
    mint.plutus({ script: core.protocolParams, redeemer: { data: mConStr0([]) }, assets: { [PROTOCOL_PARAMS_NAME]: 1n } }),
    withdrawal.plutus({ script: core.upgradeMultisig, redeemer: { data: mConStr0([]) }, amount: 0n }),
    guard.pubKey({ keyHash }),
    output({
      address: scriptAddressOf(core.paramsPolicy, networkId),
      value: { lovelace: MIN_ADA, [core.paramsPolicy + PROTOCOL_PARAMS_NAME]: 1n },
      datum: {
        type: "inline",
        data: protocolParamsToData({
          programmableLogicGlobalCred: { kind: "script", hash: core.programmableLogicGlobalHash },
          issuanceLogicCred: { kind: "script", hash: core.issuanceLogicHash },
          transferCred: { kind: "script", hash: core.transferHash },
          thirdPartyCred: { kind: "script", hash: core.thirdPartyHash },
          upgradeCred: { kind: "script", hash: core.upgradeMultisigHash },
          pendingUpgradeCred: null,
        }),
      },
    }),
  ], { canSelect });

  const [protocolParams, cborHex, originNode] = await Promise.all([
    utxoAt(ctx, scriptAddressOf(core.paramsPolicy, networkId), core.paramsPolicy + PROTOCOL_PARAMS_NAME),
    utxoAt(ctx, scriptAddressOf(core.alwaysFailHash, networkId), core.cborHexCs + ISSUANCE_CBOR_HEX_NAME),
    utxoAt(ctx, scriptAddressOf(core.registryNodeCs, networkId), core.registryNodeCs),
  ]);
  return { config, core, refs: { protocolParams, cborHex, originNode, upgradeConfig }, issuanceMintCode: issuanceMintCompiledCode };
}
