// A whole Meridian deployment on a MemoryChain: protocol, CIP-113 core,
// stablecoin and wallets, ready for transactions built by the real
// off-chain code. Time is the mocked Date (the caller fakes it).

import { MeshWallet, TxBuilder, type UTxO } from "@meshsdk/core";

import { type Ctx, deployProtocol, keyHashOf, mintStable, run } from "../deploy.js";
import { ctx113, findHoldings } from "../cip113/units.js";
import { type Deployment, findAllowlist, findSettings, findTreasury, findVault } from "../meridian.js";
import { MemoryChain } from "./memory-chain.js";

export type Actor = { name: string; ctx: Ctx; address: string; pkh: string };

export type World = {
  chain: MemoryChain;
  builder: TxBuilder;
  dep: Deployment;
  c: Awaited<ReturnType<typeof ctx113>>;
  stable: string; // unit
  stablePolicy: string;
  stableName: string;
  issuer: Actor;
  investors: Actor[]; // allow-listed
  outsider: Actor; // never KYC'd
  refs(): Promise<{ settingsUtxo: UTxO; allowlistUtxo: UTxO }>;
  settingsUtxo(): Promise<UTxO>;
  treasuryUtxo(): Promise<UTxO>;
  vault(noteId: string): ReturnType<typeof findVault>;
  holdings(noteId: string, pkh: string): ReturnType<typeof findHoldings>;
  stableOf(address: string): Promise<bigint>;
};

export async function makeWorld(opts: { investors?: number; seedPhrases?: string[][] } = {}): Promise<World> {
  const chain = new MemoryChain(Date.now() - 3_600_000);
  const builder = new TxBuilder({ network: chain.network as never, provider: chain as never });

  let made = 0;
  const actor = async (name: string): Promise<Actor> => {
    const brewed = opts.seedPhrases?.[made++] ?? MeshWallet.brew();
    const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
    const wallet = new MeshWallet({
      networkId: 0,
      fetcher: chain as never,
      submitter: chain as never,
      key: { type: "mnemonic", words },
    });
    await wallet.init();
    const address = await wallet.getChangeAddress();
    // Two pure-ADA UTxOs: one to spend, one left for collateral.
    chain.fund(address, 5_000_000_000n);
    chain.fund(address, 50_000_000n);
    const ctx: Ctx = { builder, provider: chain, wallet: wallet as never, networkId: 0, confirm: async () => {} };
    return { name, ctx, address, pkh: await keyHashOf(ctx) };
  };

  const issuer = await actor("issuer");
  const investors: Actor[] = [];
  for (let i = 0; i < (opts.investors ?? 2); i++) investors.push(await actor(`investor${i}`));
  const outsider = await actor("outsider");

  const stableName = Buffer.from("USDCx").toString("hex");
  const everyone = [issuer, ...investors, outsider];
  const stablePolicy = await mintStable(
    issuer.ctx,
    stableName,
    everyone.map((a) => ({ address: a.address, amount: 10_000_000n })),
  );
  const dep = await deployProtocol(issuer.ctx, {
    members: [issuer.pkh],
    threshold: 1,
    issueFeeBps: 150n,
    payoutFeeBps: 50n,
    investors: investors.map((a) => a.pkh),
  });
  const c = await ctx113(chain, dep);
  const stable = stablePolicy + stableName;

  return {
    chain,
    builder,
    dep,
    c,
    stable,
    stablePolicy,
    stableName,
    issuer,
    investors,
    outsider,
    refs: async () => ({ settingsUtxo: await findSettings(chain, dep), allowlistUtxo: await findAllowlist(chain, dep) }),
    settingsUtxo: () => findSettings(chain, dep),
    treasuryUtxo: () => findTreasury(chain, dep),
    vault: (noteId) => findVault(chain, dep, noteId),
    holdings: (noteId, pkh) => findHoldings(chain, c.core, c.mod, noteId, pkh),
    stableOf: async (address) =>
      (await chain.fetchAddressUTxOs(address))
        .flatMap((u) => u.output.amount)
        .filter((a) => a.unit === stable)
        .reduce((s, a) => s + BigInt(a.quantity), 0n),
  };
}

export { run };
