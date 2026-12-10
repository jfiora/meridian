// Meridian demo, on preprod (Demeter) or a local devnet (`just -f ../devnet/Justfile dev`).
//
//   npx tsx src/demo.ts setup   # once: fund investors, mint test USDCx, deploy the protocol
//   npx tsx src/demo.ts run     # the story: issue → buy → close → revenue → claim → reserve
//
// One MNEMONIC drives three accounts of the same wallet: #0 the issuer (and
// protocol admin), #1 Alice and #2 Bob. Only account #0 needs tADA from the
// faucet; `setup` funds the other two. The deployment is saved to
// deployment.<network>.json so `run` can be repeated.

import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { MeshWallet, output, TxBuilder, YaciProvider } from "@meshsdk/core";
import { slotStart } from "@contracts-library/meshjs";

import { type Ctx, deployProtocol, keyHashOf, mintStable, run, seedOf } from "./deploy.js";
import {
  buyParts,
  claimParts,
  closeFundingParts,
  createNoteParts,
  type Deployment,
  depositParts,
  findPositions,
  findReserve,
  findSettings,
  findTreasury,
  findVault,
  type NoteTerms,
  pullReserveParts,
} from "./meridian.js";
import { type ChainProvider, createProvider, loadEnv, resolveNetwork } from "./node.js";

const env = loadEnv();
if (!env.ok) {
  console.error(`Missing configuration: ${env.missing.join(", ")} (see .env.example)`);
  process.exit(1);
}
const { network } = env.env;
const file = `deployment.${env.env.provider.kind === "yaci" ? "devnet" : network}.json`;
const explorer = (h: string) =>
  env.env.provider.kind === "yaci" ? h : `https://${network}.cardanoscan.io/transaction/${h}`;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fmt = (n: bigint) => `${(Number(n) / 1e6).toLocaleString("en-US")} USDCx`;
const USDCX = Buffer.from("USDCx").toString("hex");

const json = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? `${x}n` : x), 2);
const parse = <T>(s: string): T =>
  JSON.parse(s, (_k, x) => (typeof x === "string" && /^-?\d+n$/.test(x) ? BigInt(x.slice(0, -1)) : x));

async function confirmed(provider: ChainProvider, txHash: string): Promise<void> {
  for (let i = 0; i < 120; i++) {
    try {
      if ((await provider.fetchUTxOs(txHash)).length > 0) return;
    } catch {
      // not on chain yet
    }
    await wait(3000);
  }
  throw new Error(`tx ${txHash} not confirmed after 6 minutes`);
}

async function context() {
  const provider = createProvider(env.ok ? env.env.provider : (undefined as never));
  if (!env.ok) throw new Error();
  const builder = new TxBuilder({ network: await resolveNetwork(env.env, provider), provider });
  const account = async (accountIndex: number) => {
    const wallet = new MeshWallet({
      networkId: env.env.networkId,
      fetcher: provider,
      submitter: provider,
      key: { type: "mnemonic", words: env.env.mnemonic },
      accountIndex,
    });
    await wallet.init();
    const ctx: Ctx = {
      builder,
      provider,
      wallet,
      networkId: env.env.networkId,
      confirm: (h) => confirmed(provider, h),
    };
    return { ctx, address: await wallet.getChangeAddress(), pkh: await keyHashOf(ctx) };
  };
  return { provider, builder, issuer: await account(0), alice: await account(1), bob: await account(2) };
}

async function step(label: string, ctx: Ctx, parts: Parameters<typeof run>[1]) {
  process.stdout.write(`• ${label} ... `);
  const h = await run(ctx, parts);
  console.log(explorer(h));
}

async function setup() {
  const { provider, issuer, alice, bob } = await context();
  if (provider instanceof YaciProvider) {
    for (const a of [issuer, alice, bob]) await provider.addressTopup(a.address, "10000");
    await wait(5000);
  } else {
    await step("Fund Alice and Bob with 100 tADA each", issuer.ctx, [
      output({ address: alice.address, value: { lovelace: 100_000_000n } }),
      output({ address: bob.address, value: { lovelace: 100_000_000n } }),
    ]);
  }
  process.stdout.write("• Mint test USDCx (1,000,000 each) ... ");
  const stablePolicy = await mintStable(issuer.ctx, USDCX, [
    { address: issuer.address, amount: 1_000_000_000_000n },
    { address: alice.address, amount: 1_000_000_000_000n },
    { address: bob.address, amount: 1_000_000_000_000n },
  ]);
  console.log(stablePolicy);
  console.log("• Deploy: treasury config (Settings) → treasury (Smart wallet) → protocol Settings → stake registration ...");
  const dep = await deployProtocol(issuer.ctx, {
    members: [issuer.pkh],
    threshold: 1,
    issueFeeBps: 150n,
    payoutFeeBps: 50n,
  });
  writeFileSync(file, json({ dep, stablePolicy }));
  console.log(`✓ Deployed. Saved to off-chain/${file}`);
}

async function runStory() {
  if (!existsSync(file)) throw new Error(`No ${file}: run \`npx tsx src/demo.ts setup\` first.`);
  const { dep, stablePolicy } = parse<{ dep: Deployment; stablePolicy: string }>(readFileSync(file, "utf-8"));
  const { provider, builder, issuer, alice, bob } = await context();
  const usd = (n: number) => BigInt(n) * 1_000_000n; // USDCx has 6 decimals

  console.log("\n— Meridian: a SaaS company sells 12% of revenue until investors get 1.10x —\n");
  const now = Date.now();
  const terms: NoteTerms = {
    issuer: issuer.pkh,
    stablePolicy,
    stableName: USDCX,
    unitPrice: usd(100),
    maxUnits: 2_500n, // a $250,000 note
    capBps: 11_000n,
    reserveBps: 500n, // 5% held back as a reserve
    maturity: now + 15 * 60_000,
    recovery: now + 30 * 60_000,
  };
  const { parts, noteId } = createNoteParts({ dep, seed: await seedOf(issuer.ctx), terms, validFrom: slotStart(builder, now - 60_000) });
  await step(`Issuer creates note ${noteId.slice(0, 12)}…`, issuer.ctx, parts);

  for (const [who, name, units] of [[alice, "Alice", 1_000n], [bob, "Bob", 1_500n]] as const) {
    const v = await findVault(provider, dep, noteId);
    await step(`${name} buys ${units} units (${fmt(units * terms.unitPrice)})`, who.ctx,
      buyParts({ dep, vaultUtxo: v.utxo, vault: v.datum, units, owner: who.pkh }));
  }

  let v = await findVault(provider, dep, noteId);
  await step("Issuer closes the raise: $250k in, 5% reserve → Vesting, 0.75% fee → treasury", issuer.ctx,
    closeFundingParts({
      dep, vaultUtxo: v.utxo, vault: v.datum, settings: dep.settings,
      settingsUtxo: await findSettings(provider, dep), treasuryUtxo: await findTreasury(provider, dep),
      validFrom: slotStart(builder, Date.now() - 60_000),
    }));

  v = await findVault(provider, dep, noteId);
  await step(`Month 1 revenue: 12% of $250k MRR = ${fmt(usd(30_000))} into the vault`, issuer.ctx,
    depositParts({
      dep, vaultUtxo: v.utxo, vault: v.datum, amount: usd(30_000), settings: dep.settings,
      settingsUtxo: await findSettings(provider, dep), treasuryUtxo: await findTreasury(provider, dep),
    }));

  for (const [who, name] of [[alice, "Alice"], [bob, "Bob"]] as const) {
    const vv = await findVault(provider, dep, noteId);
    const [pos] = await findPositions(provider, dep, noteId, who.pkh);
    const c = claimParts({ dep, vaultUtxo: vv.utxo, vault: vv.datum, positionUtxo: pos.utxo, position: pos.datum, ownerAddress: who.address });
    await step(`${name} claims ${fmt(c.payout)}`, who.ctx, c.parts);
  }

  v = await findVault(provider, dep, noteId);
  const pull = pullReserveParts({
    dep, vaultUtxo: v.utxo, vault: v.datum,
    vestingUtxo: (await findReserve(provider, dep, noteId))!,
    validFrom: slotStart(builder, Date.now() - 60_000),
  });
  await step(`Anyone streams the vested reserve into the vault: ${fmt(pull.pulled)}`, bob.ctx, pull.parts);

  v = await findVault(provider, dep, noteId);
  if (v.datum.stage.kind === "active") {
    const cap = (v.datum.stage.raised * terms.capBps) / 10_000n;
    console.log(`\n✓ Repaid so far: ${fmt(v.datum.stage.paid)} of ${fmt(cap)} (${Number((v.datum.stage.paid * 1000n) / cap) / 10}%)`);
  }
  console.log(`  Treasury fees: ${dep.treasury.address}`);
  console.log(`  Note id: ${noteId}`);
}

const cmd = process.argv[2];
(cmd === "setup" ? setup() : cmd === "run" ? runStory() : Promise.reject(new Error("usage: demo.ts setup|run")))
  .catch((e) => {
    console.error(`\n✗ ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  });
