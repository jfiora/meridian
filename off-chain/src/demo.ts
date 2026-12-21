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
import { buyParts113, claimParts113, ctx113, findHoldings, transferParts113 } from "./cip113/units.js";
import {
  closeFundingParts,
  createNoteParts,
  type Deployment,
  depositParts,
  findAllowlist,
  findReserve,
  findSettings,
  findTreasury,
  findVault,
  meridianAddress,
  pendingPayout,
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
const DAY = 86_400_000;
const USDCX = Buffer.from("USDCx").toString("hex");
const TRUCK = Buffer.from("TRUCK").toString("hex");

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

// Public providers sometimes answer a request with an empty list (rate limits):
// retry a step a few times before giving up. A step that was submitted is
// never retried, so nothing can happen twice.
async function step(label: string, ctx: Ctx, parts: Parameters<typeof run>[1] | (() => Promise<Parameters<typeof run>[1]>)) {
  process.stdout.write(`• ${label} ... `);
  for (let attempt = 1; ; attempt++) {
    try {
      const built = await ctx.builder.build(typeof parts === "function" ? await parts() : parts, { payer: ctx.wallet });
      await built.sign();
      await built.submit();
      await ctx.confirm(built.txHash);
      console.log(explorer(built.txHash));
      return;
    } catch (e) {
      if (attempt >= 4) throw e;
      process.stdout.write(`(retry ${attempt}) `);
      await wait(15_000);
    }
  }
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
  process.stdout.write("• Tokenize the issuer's collateral: 2 delivery trucks ... ");
  await mintStable(issuer.ctx, TRUCK, [{ address: issuer.address, amount: 2n }]);
  console.log("TRUCK × 2");
  console.log("• Deploy: CIP-113 core → treasury (Settings + Smart wallet) → allow-list → protocol Settings → units module → reference scripts ...");
  const dep = await deployProtocol(issuer.ctx, {
    members: [issuer.pkh],
    threshold: 1,
    issueFeeBps: 150n,
    payoutFeeBps: 50n,
    investors: [alice.pkh, bob.pkh], // KYC'd investors
  });
  writeFileSync(file, json({ dep, stablePolicy }));
  console.log(`✓ Deployed. Saved to off-chain/${file}`);
}

async function runStory(resumeId?: string) {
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
    reserveBps: 750n, // 7.5% held back as a reserve
    // Real-world terms, so the note stays "Repaying" while people look at the demo.
    // The default path (Seize) is covered by the devnet e2e test.
    maturity: now + 365 * DAY,
    recovery: now + 395 * DAY,
    fundingDeadline: now + 7 * DAY,
  };
  let noteId: string;
  if (resumeId) {
    // Accept a prefix of the note id, as printed by `run`.
    const vaults = await provider.fetchAddressUTxOs(meridianAddress(dep));
    const unit = vaults.flatMap((u) => u.output.amount.map((a) => a.unit))
      .find((u) => u.slice(56).startsWith("00" + resumeId));
    if (!unit) throw new Error(`No note starting with ${resumeId}.`);
    noteId = unit.slice(58);
    console.log(`• Resuming note ${noteId.slice(0, 12)}…`);
  } else {
    const created = createNoteParts({
      dep,
      seed: await seedOf(issuer.ctx),
      terms,
      validFrom: slotStart(builder, now - 60_000),
      // Pledged with the note: back to Acme once repaid, to the trustee on default.
      collateral: { [stablePolicy + TRUCK]: 2n },
      pledger: await issuer.ctx.wallet.getChangeAddress(),
      company: {
        name: "Acme Route Optimizer",
        sector: "B2B SaaS · Logistics",
        revenue: "$3.0M ARR ($250k MRR)",
        description: "Route planning for mid-size delivery fleets in LatAm. 140 customers billed in USD. Raising $250k for sales expansion in Mexico without giving up equity.",
        website: "https://example.com/acme",
      },
    });
    noteId = created.noteId;
    await step(`Issuer creates note ${noteId.slice(0, 12)}… pledging 2 tokenized trucks as collateral`, issuer.ctx, created.parts);
  }
  const unitPrice = (await findVault(provider, dep, noteId)).datum.terms.unitPrice;
  // Note units are CIP-113 programmable tokens held at the programmable logic base.
  const c = await ctx113(provider, dep);
  const refs = async () => ({ settingsUtxo: await findSettings(provider, dep), allowlistUtxo: await findAllowlist(provider, dep) });
  const holdings = (pkh: string) => findHoldings(provider, c.core, c.mod, noteId, pkh);

  if ((await findVault(provider, dep, noteId)).datum.stage.kind === "funding") {
    for (const [who, name, units] of [[alice, "Alice", 1_000n], [bob, "Bob", 1_500n]] as const) {
      if ((await holdings(who.pkh)).length > 0) continue;
      await step(`${name} buys ${units} units (${fmt(units * unitPrice)}), minted as CIP-113 tokens`, who.ctx, async () => {
        const v = await findVault(provider, dep, noteId);
        return buyParts113({ ...c, vaultUtxo: v.utxo, vault: v.datum, units, owner: who.pkh, ...(await refs()) });
      });
    }
    const reserve = Number((await findVault(provider, dep, noteId)).datum.terms.reserveBps) / 100;
    await step(`Issuer closes the raise: $250k in, ${reserve}% reserve → Vesting, 0.75% fee → treasury`, issuer.ctx, async () => {
      const v = await findVault(provider, dep, noteId);
      return closeFundingParts({
        dep, refScripts: c.refScripts, vaultUtxo: v.utxo, vault: v.datum, settings: dep.settings,
        settingsUtxo: await findSettings(provider, dep), treasuryUtxo: await findTreasury(provider, dep),
        validFrom: slotStart(builder, Date.now() - 60_000),
      });
    });
  }

  // Steps below read fresh chain state inside the step, so a retry (or a
  // resumed run) never repeats what is already on-chain.
  let v = await findVault(provider, dep, noteId);
  if (v.datum.stage.kind === "active" && v.datum.stage.paid === 0n) {
    await step(`Month 1 revenue: 12% of $250k MRR = ${fmt(usd(30_000))} into the vault`, issuer.ctx, async () => {
      const vv = await findVault(provider, dep, noteId);
      return depositParts({
        dep, refScripts: c.refScripts, vaultUtxo: vv.utxo, vault: vv.datum, amount: usd(30_000), settings: dep.settings,
        settingsUtxo: await findSettings(provider, dep), treasuryUtxo: await findTreasury(provider, dep),
      });
    });
  }

  const claim = async (who: typeof alice, name: string) => {
    let payout = 0n;
    await step(`${name} claims`, who.ctx, async () => {
      const vv = await findVault(provider, dep, noteId);
      const [pos] = (await holdings(who.pkh)).filter((h) => pendingPayout(h.datum, vv.datum) > 0n);
      if (!pos) throw new Error(`${name} has nothing to claim`);
      const cl = claimParts113({
        ...c, vaultUtxo: vv.utxo, vault: vv.datum, holding: pos.utxo, position: pos.datum, ownerAddress: who.address, ...(await refs()),
      });
      payout = cl.payout;
      return cl.parts;
    });
    console.log(`    → ${name} received ${fmt(payout)}`);
  };
  for (const [who, name] of [[alice, "Alice"], [bob, "Bob"]] as const) {
    const vv = await findVault(provider, dep, noteId);
    const mine = await holdings(who.pkh);
    if (mine.some((h) => pendingPayout(h.datum, vv.datum) > 0n)) await claim(who, name);
  }

  let pulled = 0n;
  await step("Anyone streams the vested reserve into the vault", bob.ctx, async () => {
    const vv = await findVault(provider, dep, noteId);
    const reserve = await findReserve(provider, dep, noteId);
    if (!reserve) throw new Error("reserve not found yet");
    const pull = pullReserveParts({ dep, refScripts: c.refScripts, vaultUtxo: vv.utxo, vault: vv.datum, vestingUtxo: reserve, settingsUtxo: await findSettings(provider, dep), validFrom: slotStart(builder, Date.now() - 60_000) });
    pulled = pull.pulled;
    return pull.parts;
  });
  console.log(`    → ${fmt(pulled)} of reserve now distributable to holders`);

  // Secondary market: CIP-113 transfer logic only lets units reach allow-listed investors.
  const bobUnits = (await holdings(bob.pkh)).reduce((s, h) => s + h.datum.units, 0n);
  if (bobUnits === 1_500n) {
    await step("Bob sells 500 units to Alice (both KYC'd; the transfer logic checks the allow-list)", bob.ctx, async () => {
      const [h] = (await holdings(bob.pkh)).sort((a, b) => Number(b.datum.units - a.datum.units));
      return transferParts113({ ...c, holding: h.utxo, position: h.datum, units: 500n, to: alice.pkh, ...(await refs()) });
    });
  }

  v = await findVault(provider, dep, noteId);
  if (v.datum.stage.kind === "active") {
    const cap = (v.datum.stage.raised * terms.capBps) / 10_000n;
    console.log(`\n✓ Repaid so far: ${fmt(v.datum.stage.paid)} of ${fmt(cap)} (${Number((v.datum.stage.paid * 1000n) / cap) / 10}%)`);
  }
  console.log(`  Treasury fees: ${dep.treasury.address}`);
  console.log(`  Note id: ${noteId}`);
}

const cmd = process.argv[2];
(cmd === "setup" ? setup() : cmd === "run" ? runStory(process.argv[3]) : Promise.reject(new Error("usage: demo.ts setup|run")))
  .catch((e) => {
    console.error(`\n✗ ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  });
