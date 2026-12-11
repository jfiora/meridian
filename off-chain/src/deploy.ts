// Deploying Meridian: a test stablecoin, the treasury Smart wallet (with its
// M-of-N config in a Settings UTxO), the protocol Settings UTxO, and the stake
// registration of the meridian script (needed for its withdraw-0).
// Every step composes ContractsLibrary parts.

import {
  deserializeAddress,
  mint,
  output,
  type PlutusScript,
  type PartEntry,
  resolveNativeScriptHash,
  resolveScriptHash,
  type TxBuilder,
  type TxWallet,
  type UTxO,
} from "@meshsdk/core";
import {
  applyParts,
  launchParts,
  proposalTiming,
  proposeParts,
  slotStart,
  registerWithdrawalScript,
  SETTINGS_TOKEN_NAME,
  settingsScript,
  settingsScriptAddress,
  smartWalletScript,
  smartWalletScriptAddress,
  walletConfigToData,
  walletMintParts,
  type WalletDatum,
} from "@contracts-library/meshjs";

import { type Cip113Deployment, deployCip113Core } from "./cip113/deploy.js";
import { registerUnitsParts, unitsModule } from "./cip113/units.js";
import {
  allowlistToData,
  decodeAllowlistState,
  decodeAllowlist,
  type Deployment,
  findAllowlist,
  meridianScript,
  type ProtocolSettings,
  protocolSettingsToData,
} from "./meridian.js";

export type Ctx = {
  builder: TxBuilder;
  provider: { fetchAddressUTxOs(address: string): Promise<UTxO[]> };
  wallet: TxWallet & { getChangeAddress(): Promise<string> };
  networkId: 0 | 1;
  /** Resolves once a submitted tx's outputs are queryable. */
  confirm(txHash: string): Promise<void>;
};

/** Build with `ctx.wallet` as payer, sign, submit and wait for it. */
export async function run(
  ctx: Ctx,
  parts: PartEntry[],
  options: { canSelect?: (utxo: { txHash: string; outputIndex: number }) => boolean } = {},
): Promise<string> {
  const built = await ctx.builder.build(parts, { payer: ctx.wallet, ...options });
  await built.sign();
  await built.submit();
  if (process.env.MERIDIAN_VERBOSE) process.stdout.write(`    tx ${built.txHash} submitted, confirming...\n`);
  await ctx.confirm(built.txHash);
  return built.txHash;
}

export async function keyHashOf(ctx: Pick<Ctx, "wallet">): Promise<string> {
  return deserializeAddress(await ctx.wallet.getChangeAddress()).pubKeyHash;
}

/** A wallet UTxO to use as a one-shot seed. */
export async function seedOf(ctx: Ctx): Promise<UTxO> {
  const utxos = await ctx.provider.fetchAddressUTxOs(await ctx.wallet.getChangeAddress());
  // Any UTxO works as a one-shot seed (its tokens go back as change); prefer
  // a pure-ADA one, then the one with the most lovelace.
  const lovelace = (u: UTxO) => BigInt(u.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0");
  const sorted = [...utxos].sort((a, b) =>
    (a.output.amount.length === 1 ? 0 : 1) - (b.output.amount.length === 1 ? 0 : 1) || Number(lovelace(b) - lovelace(a)));
  if (!sorted[0]) throw new Error("The wallet has no UTxOs.");
  return sorted[0];
}

/**
 * Mint a test stablecoin under a one-signature native policy of the wallet's
 * key and send it to `recipients`. Returns the policy id.
 */
export async function mintStable(
  ctx: Ctx,
  nameHex: string,
  recipients: { address: string; amount: bigint }[],
): Promise<string> {
  const script = { type: "sig" as const, keyHash: await keyHashOf(ctx) };
  const policy = resolveNativeScriptHash(script);
  const total = recipients.reduce((s, r) => s + r.amount, 0n);
  await run(ctx, [
    mint.native({ script, assets: { [nameHex]: total } }),
    ...recipients.map((r) => output({ address: r.address, value: { [policy + nameHex]: r.amount } })),
  ]);
  return policy;
}

export async function deployProtocol(
  ctx: Ctx,
  opts: {
    members: string[];
    threshold: number;
    issueFeeBps: bigint;
    payoutFeeBps: bigint;
    /** Payment key hashes of the KYC'd investors allowed to buy. */
    investors: string[];
    /** CIP-113 core to register the note units in (deployed fresh when omitted). */
    cip113?: Cip113Deployment;
  },
): Promise<Deployment> {
  const admin = { kind: "key" as const, hash: await keyHashOf(ctx) };
  // 0. The CIP-113 programmable-token core (registry, PLB, issuance) the units live in.
  const core113 = opts.cip113 ?? (await deployCip113Core(ctx));

  // 1. The treasury's M-of-N config lives in its own Settings UTxO.
  const seed1 = await seedOf(ctx);
  const walletConfig = settingsScript({
    seedUtxo: seed1.input,
    proposeAuth: admin,
    applyAuth: admin,
    applyDelay: 0,
    settingsTokenName: SETTINGS_TOKEN_NAME,
  });
  await run(ctx, launchParts({
    script: walletConfig,
    seedUtxo: seed1,
    datum: {
      current: walletConfigToData({ members: opts.members, threshold: opts.threshold }),
      next: null,
      nextApply: null,
    },
    applyAuth: admin,
    networkId: ctx.networkId,
  }));

  // 2. The treasury Smart wallet; deposits are open (empty depositors map).
  const seed2 = await seedOf(ctx);
  const walletTokenName = Buffer.from("treasury").toString("hex");
  const treasury = smartWalletScript({
    seedUtxo: seed2.input,
    settingsPolicy: resolveScriptHash(walletConfig.code, walletConfig.version),
    settingsTokenName: SETTINGS_TOKEN_NAME,
    walletTokenName,
    admin,
  });
  const walletDatum: WalletDatum = { spenders: [], depositors: [] };
  await run(ctx, walletMintParts({
    script: treasury,
    walletTokenName,
    seedUtxo: seed2,
    datum: walletDatum,
    admin,
    networkId: ctx.networkId,
  }));

  // 3. The investor allow-list: its own Settings instance.
  const seedA = await seedOf(ctx);
  const allowlist = settingsScript({
    seedUtxo: seedA.input,
    proposeAuth: admin,
    applyAuth: admin,
    applyDelay: 0,
    settingsTokenName: SETTINGS_TOKEN_NAME,
  });
  await run(ctx, launchParts({
    script: allowlist,
    seedUtxo: seedA,
    datum: { current: allowlistToData(opts.investors), next: null, nextApply: null },
    applyAuth: admin,
    networkId: ctx.networkId,
    // A proposal holds both the current and the next list: room for ~50 investors.
    minUtxoLovelace: 10_000_000n,
  }));

  // 4. The protocol's own Settings: fees, treasury, allow-list (+ CIP-113 units).
  //    Its policy depends only on the seed, so the Meridian hash, the units
  //    module and the units policy are known before the datum is written.
  const seed3 = await seedOf(ctx);
  const protocolSettings = settingsScript({
    seedUtxo: seed3.input,
    proposeAuth: admin,
    applyAuth: admin,
    applyDelay: 0,
    settingsTokenName: SETTINGS_TOKEN_NAME,
  });
  const settingsPolicy = resolveScriptHash(protocolSettings.code, protocolSettings.version);
  const meridian = meridianScript({ settingsPolicy, settingsName: SETTINGS_TOKEN_NAME });
  const units = unitsModule({
    core: core113,
    admin: admin.hash,
    meridianHash: resolveScriptHash(meridian.code, meridian.version),
    settingsPolicy,
    settingsName: SETTINGS_TOKEN_NAME,
  });
  const settings: ProtocolSettings = {
    treasuryPolicy: resolveScriptHash(treasury.code, treasury.version),
    treasuryName: walletTokenName,
    issueFeeBps: opts.issueFeeBps,
    payoutFeeBps: opts.payoutFeeBps,
    allowlistPolicy: resolveScriptHash(allowlist.code, allowlist.version),
    allowlistName: SETTINGS_TOKEN_NAME,
    unitsPolicy: units.unitsPolicy,
    plbHash: units.plbHash,
  };
  await run(ctx, launchParts({
    script: protocolSettings,
    seedUtxo: seed3,
    datum: { current: protocolSettingsToData(settings), next: null, nextApply: null },
    applyAuth: admin,
    networkId: ctx.networkId,
    minUtxoLovelace: 3_000_000n,
  }));

  const dep: Deployment = {
    networkId: ctx.networkId,
    settingsPolicy: resolveScriptHash(protocolSettings.code, protocolSettings.version),
    settingsName: SETTINGS_TOKEN_NAME,
    settingsAddress: settingsScriptAddress(protocolSettings, ctx.networkId),
    settings,
    treasury: {
      script: treasury,
      datum: walletDatum,
      address: smartWalletScriptAddress(treasury, ctx.networkId),
    },
    allowlist: { script: allowlist, address: settingsScriptAddress(allowlist, ctx.networkId) },
  };

  // 5. Register the meridian stake credential once (withdraw-0 needs it).
  await run(ctx, [registerWithdrawalScript(meridianScript(dep))]);

  // 6. Register the units module: stake credentials + registry insert.
  await run(ctx, [registerWithdrawalScript(units.issuance), registerWithdrawalScript(units.transfer)]);
  await run(ctx, registerUnitsParts({
    core: core113,
    units,
    admin: admin.hash,
    covering: core113.refs.originNode,
    coveringNext: "ff".repeat(30),
  }));
  dep.cip113 = { core: core113, units };

  // 7. Reference scripts: a units tx runs up to eight scripts, too many to attach.
  const c = core113.core;
  dep.refScripts = await publishRefScripts(ctx, [
    c.programmableLogicBase, c.programmableLogicGlobal, c.transfer, c.issuanceLogic,
    units.transfer, units.issuance, units.issuanceMint, meridianScript(dep),
  ]);
  return dep;
}

/**
 * Publish scripts as reference scripts at an unspendable native-script address
 * ("any of none"), a few per tx to stay under the size limit.
 */
export async function publishRefScripts(
  ctx: Ctx,
  scripts: PlutusScript[],
): Promise<Record<string, { txHash: string; outputIndex: number }>> {
  const sink = ctx.builder.scriptAddress({ type: "any", scripts: [] });
  const size = (s: PlutusScript) => s.code.length / 2;
  const batches: PlutusScript[][] = [[]];
  for (const s of scripts) {
    const last = batches[batches.length - 1];
    if (last.length > 0 && last.reduce((n, x) => n + size(x), 0) + size(s) > 11_000) batches.push([s]);
    else last.push(s);
  }
  const out: Record<string, { txHash: string; outputIndex: number }> = {};
  for (const batch of batches) {
    const txHash = await run(ctx, batch.map((s) =>
      output({ address: sink, value: { lovelace: 4_310n * BigInt(size(s) + 500) }, scriptRef: s }),
    ));
    batch.forEach((s, i) => (out[resolveScriptHash(s.code, s.version)] = { txHash, outputIndex: i }));
  }
  return out;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Replace the investor allow-list, through the ContractsLibrary Settings
 * propose → apply flow (apply delay 0: two transactions). `ctx.wallet` must be
 * the allow-list's propose/apply authority.
 */
export async function setAllowlist(
  ctx: Ctx,
  dep: Deployment,
  /** The new list, or a function of the current one (applied after any pending proposal lands). */
  investors: string[] | ((current: string[]) => string[]),
  opts: {
    /** Chain time in POSIX ms. Public providers' nodes trail the wall clock, so pass the tip's time. */
    chainNow?: () => Promise<number>;
    /** The proposal's validity window; the apply waits until it closes. Widen it on slow providers. */
    ttlMs?: number;
  } = {},
): Promise<void> {
  const chainNow = opts.chainNow ?? (async () => Date.now() - 10_000);
  const admin = { kind: "key" as const, hash: await keyHashOf(ctx) };
  const waitChain = async (t: number) => {
    while ((await chainNow()) < t) await pause(3_000);
  };
  // The allow-list UTxO as the provider sees it once `ok` holds (it lags after a tx).
  const read = async (ok: (s: ReturnType<typeof decodeAllowlistState>) => boolean) => {
    for (let i = 0; i < 40; i++) {
      const utxo = await findAllowlist(ctx.provider, dep);
      const state = decodeAllowlistState(utxo);
      if (ok(state)) return { utxo, state };
      await pause(3_000);
    }
    throw new Error("the allow-list UTxO did not reach the expected state");
  };
  const apply = async (utxo: UTxO, state: ReturnType<typeof decodeAllowlistState>) => {
    await waitChain(state.nextApply! + 1_000);
    await run(ctx, applyParts({
      script: dep.allowlist.script,
      settingsUtxo: utxo,
      datum: { current: allowlistToData(state.current), next: allowlistToData(state.next!), nextApply: state.nextApply! },
      validFrom: ctx.builder.timeAt(ctx.builder.slotAt(state.nextApply!, "up")),
      applyAuth: admin,
    }));
  };

  let { utxo, state } = await read(() => true);
  // A proposal left pending (an earlier run that stopped half-way) is applied first.
  if (state.next) {
    await apply(utxo, state);
    ({ utxo, state } = await read((s) => s.next === null));
  }
  const wanted = typeof investors === "function" ? investors(state.current) : investors;
  if (wanted.length === state.current.length && wanted.every((k) => state.current.includes(k))) return;

  const validFrom = slotStart(ctx.builder, (await chainNow()) - 5_000);
  await run(ctx, proposeParts({
    script: dep.allowlist.script,
    settingsUtxo: utxo,
    datum: { current: allowlistToData(state.current), next: null, nextApply: null },
    newValue: allowlistToData(wanted),
    validFrom,
    proposeAuth: admin,
    applyDelay: 0,
    ttlMs: opts.ttlMs,
  }));
  ({ utxo, state } = await read((s) => s.next !== null));
  await apply(utxo, state);
}
