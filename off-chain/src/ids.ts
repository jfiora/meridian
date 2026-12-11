// `npx tsx src/ids.ts [network]`: the on-chain identifiers of a deployment
// (script hashes, policy ids, addresses), as listed in the README.

import { readFileSync } from "node:fs";

import { resolveScriptHash } from "@meshsdk/core";
import { vestingScript } from "@contracts-library/meshjs";

import type { Cip113Deployment } from "./cip113/deploy.js";
import type { UnitsModule } from "./cip113/units.js";
import { type Deployment, meridianAddress, meridianScript, scriptHashOf } from "./meridian.js";

const network = process.argv[2] ?? "preprod";
const raw = JSON.parse(readFileSync(`deployment.${network}.json`, "utf-8"), (_k, x) =>
  typeof x === "string" && /^-?\d+n$/.test(x) ? BigInt(x.slice(0, -1)) : x,
) as { dep: Deployment; stablePolicy: string };
const { dep } = raw;
const core = dep.cip113?.core as Cip113Deployment | undefined;
const units = dep.cip113?.units as UnitsModule | undefined;

console.log(JSON.stringify({
  meridianScriptHash: scriptHashOf(meridianScript(dep)),
  meridianAddress: meridianAddress(dep),
  vestingScriptHash: resolveScriptHash(vestingScript().code, "V3"),
  settingsPolicy: dep.settingsPolicy,
  settingsTokenName: dep.settingsName,
  settingsAddress: dep.settingsAddress,
  treasuryPolicy: dep.settings.treasuryPolicy,
  treasuryTokenName: dep.settings.treasuryName,
  treasuryAddress: dep.treasury.address,
  allowlistPolicy: dep.settings.allowlistPolicy,
  allowlistTokenName: dep.settings.allowlistName,
  allowlistAddress: dep.allowlist.address,
  issueFeeBps: String(dep.settings.issueFeeBps),
  payoutFeeBps: String(dep.settings.payoutFeeBps),
  testStablePolicy: raw.stablePolicy,
  cip113UnitsPolicy: units?.unitsPolicy,
  cip113ProgrammableLogicBase: units?.plbHash,
  cip113RegistryNodePolicy: core?.core.registryNodeCs,
  cip113ProtocolParamsPolicy: core?.core.paramsPolicy,
  cip113UnitsIssuanceLogic: units && scriptHashOf(units.issuance),
  cip113UnitsTransferLogic: units && scriptHashOf(units.transfer),
}, null, 2));
