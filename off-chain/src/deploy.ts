// Deploying Meridian: a test stablecoin, the treasury Smart wallet (with its
// M-of-N config in a Settings UTxO), the protocol Settings UTxO, and the stake
// registration of the meridian script (needed for its withdraw-0).
// Every step composes ContractsLibrary parts.

import {
  deserializeAddress,
  mint,
  output,
  type PartEntry,
  resolveNativeScriptHash,
  resolveScriptHash,
  type TxBuilder,
  type TxWallet,
  type UTxO,
} from "@meshsdk/core";
import {
  launchParts,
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

import {
  type Deployment,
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
export async function run(ctx: Ctx, parts: PartEntry[]): Promise<string> {
  const built = await ctx.builder.build(parts, { payer: ctx.wallet });
  await built.sign();
  await built.submit();
  await ctx.confirm(built.txHash);
  return built.txHash;
}

export async function keyHashOf(ctx: Pick<Ctx, "wallet">): Promise<string> {
  return deserializeAddress(await ctx.wallet.getChangeAddress()).pubKeyHash;
}

/** A pure-ADA wallet UTxO to use as a one-shot seed. */
export async function seedOf(ctx: Ctx): Promise<UTxO> {
  const utxos = await ctx.provider.fetchAddressUTxOs(await ctx.wallet.getChangeAddress());
  const pure = utxos
    .filter((u) => u.output.amount.length === 1)
    .sort((a, b) => Number(BigInt(b.output.amount[0].quantity) - BigInt(a.output.amount[0].quantity)));
  if (!pure[0]) throw new Error("No pure-ADA UTxO to use as a seed.");
  return pure[0];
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
  opts: { members: string[]; threshold: number; issueFeeBps: bigint; payoutFeeBps: bigint },
): Promise<Deployment> {
  const admin = { kind: "key" as const, hash: await keyHashOf(ctx) };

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

  // 3. The protocol's own Settings: fees and treasury.
  const settings: ProtocolSettings = {
    treasuryPolicy: resolveScriptHash(treasury.code, treasury.version),
    treasuryName: walletTokenName,
    issueFeeBps: opts.issueFeeBps,
    payoutFeeBps: opts.payoutFeeBps,
  };
  const seed3 = await seedOf(ctx);
  const protocolSettings = settingsScript({
    seedUtxo: seed3.input,
    proposeAuth: admin,
    applyAuth: admin,
    applyDelay: 0,
    settingsTokenName: SETTINGS_TOKEN_NAME,
  });
  await run(ctx, launchParts({
    script: protocolSettings,
    seedUtxo: seed3,
    datum: { current: protocolSettingsToData(settings), next: null, nextApply: null },
    applyAuth: admin,
    networkId: ctx.networkId,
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
  };

  // 4. Register the meridian stake credential once (withdraw-0 needs it).
  await run(ctx, [registerWithdrawalScript(meridianScript(dep))]);
  return dep;
}
