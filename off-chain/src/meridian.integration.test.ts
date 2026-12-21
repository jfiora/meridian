import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { MeshWallet, TxBuilder, YaciProvider } from "@meshsdk/core";
import { slotStart } from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import { type Ctx, deployProtocol, keyHashOf, mintStable, run, seedOf, setAllowlist } from "./deploy.js";
import {
  buyParts113,
  claimParts113,
  ctx113,
  findHoldings,
  refundParts113,
  transferParts113,
} from "./cip113/units.js";
import {
  closeFundingParts,
  createNoteParts,
  depositParts,
  fetchCompany,
  findAllowlist,
  findReserve,
  findSettings,
  findTreasury,
  findPledges,
  findVault,
  meridianCompiledCode,
  releaseParts,
  seizeParts,
  type NoteTerms,
  pullReserveParts,
  type Deployment,
} from "./meridian.js";
import { resolveNetwork } from "./node.js";

// End-to-end: the whole Meridian lifecycle against a local Yaci devnet.
// Note units are CIP-113 programmable tokens: they live in the programmable
// logic base, are minted through the registry's issuance policy and move only
// through Meridian's transfer logic (allow-listed recipients only).
// Deploy (CIP-113 core, stablecoin, Settings, treasury Smart wallet, units module) →
// create a note → two investors buy → close funding (reserve into vesting,
// half the issue fee to the treasury) → revenue deposit → both claim →
// the reserve streams into the vault → claim again. Self-skips without a devnet.

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}

const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
let hasBlueprint = true;
try {
  meridianCompiledCode();
} catch {
  hasBlueprint = false;
}
const canRun = indexerUrl !== "" && hasBlueprint;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function confirmed(provider: YaciProvider, txHash: string): Promise<void> {
  for (let i = 0; i < 90; i++) {
    try {
      if ((await provider.fetchUTxOs(txHash)).length > 0) return;
    } catch {
      // not indexed yet
    }
    await wait(1000);
  }
  throw new Error(`tx ${txHash} not confirmed in time`);
}

async function stableOf(provider: YaciProvider, address: string, unit: string): Promise<bigint> {
  const utxos = await provider.fetchAddressUTxOs(address);
  return utxos.flatMap((u) => u.output.amount).filter((a) => a.unit === unit)
    .reduce((s, a) => s + BigInt(a.quantity), 0n);
}

(canRun ? describe : describe.skip)("Meridian lifecycle on a Yaci devnet", () => {
  it("issues a note, distributes revenue pro-rata and streams the reserve", async () => {
    const provider = new YaciProvider(indexerUrl, adminUrl);
    const network = await resolveNetwork(
      { network: "preview", networkId: 0, provider: { kind: "yaci", url: indexerUrl, adminUrl }, mnemonic: [] },
      provider,
    );
    const builder = new TxBuilder({ network, provider });

    const newWallet = async () => {
      const brewed = MeshWallet.brew();
      const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
      const wallet = new MeshWallet({ networkId: 0, fetcher: provider, submitter: provider, key: { type: "mnemonic", words } });
      await wallet.init();
      const address = await wallet.getChangeAddress();
      await provider.addressTopup(address, "10");
      await provider.addressTopup(address, "10000");
      for (let i = 0; i < 60 && (await provider.fetchAddressUTxOs(address)).length < 2; i++) await wait(1000);
      const ctx: Ctx = { builder, provider, wallet, networkId: 0, confirm: (h) => confirmed(provider, h) };
      return { ctx, address, pkh: await keyHashOf(ctx) };
    };

    const issuer = await newWallet();
    const alice = await newWallet();
    const bob = await newWallet();
    const carol = await newWallet(); // not KYC'd at first

    // ---- deploy
    const usdcx = Buffer.from("USDCx").toString("hex");
    const stablePolicy = await mintStable(issuer.ctx, usdcx, [
      { address: issuer.address, amount: 1_000_000n },
      { address: alice.address, amount: 1_000_000n },
      { address: bob.address, amount: 1_000_000n },
      { address: carol.address, amount: 1_000_000n },
    ]);
    const stable = stablePolicy + usdcx;
    // Two tokenized trucks: the collateral the issuer pledges with the note.
    const truck = stablePolicy + Buffer.from("TRUCK").toString("hex");
    await mintStable(issuer.ctx, Buffer.from("TRUCK").toString("hex"), [{ address: issuer.address, amount: 2n }]);
    const dep = await deployProtocol(issuer.ctx, {
      members: [issuer.pkh],
      threshold: 1,
      issueFeeBps: 150n,
      payoutFeeBps: 50n,
      investors: [alice.pkh, bob.pkh],
    });
    const c = await ctx113(provider, dep);
    const refs = async () => ({ settingsUtxo: await findSettings(provider, dep), allowlistUtxo: await findAllowlist(provider, dep) });
    const holdings = (noteId: string, pkh: string) => findHoldings(provider, c.core, c.mod, noteId, pkh);
    const buy = async (who: typeof alice, noteId: string, units: bigint) => {
      const v = await findVault(provider, dep, noteId);
      await run(who.ctx, buyParts113({ ...c, vaultUtxo: v.utxo, vault: v.datum, units, owner: who.pkh, ...(await refs()) }));
    };

    // ---- create the note: 1,000 per unit, up to 100 units, 1.10x cap, 10% reserve
    const now = Date.now();
    const terms: NoteTerms = {
      issuer: issuer.pkh,
      stablePolicy,
      stableName: usdcx,
      unitPrice: 1_000n,
      maxUnits: 100n,
      capBps: 11_000n,
      reserveBps: 1_000n,
      maturity: now + 120_000,
      recovery: now + 240_000,
      fundingDeadline: now + 100_000,
    };
    const { parts: createParts, noteId } = createNoteParts({
      dep, refScripts: c.refScripts,
      seed: await seedOf(issuer.ctx),
      terms,
      validFrom: slotStart(builder, now - 30_000),
      collateral: { [truck]: 2n },
      pledger: issuer.address,
      company: {
        name: "Acme Route Optimizer",
        sector: "B2B SaaS · Logistics",
        revenue: "$3.0M ARR",
        description: "Route planning for mid-size fleets in LatAm. 140 customers, 4% monthly churn, paying in USD. A long description that needs more than sixty-four bytes of metadata.",
      },
    });
    await run(issuer.ctx, createParts);
    const company = await fetchCompany(provider as never, dep, noteId);
    if (company) expect(company.description).toContain("sixty-four bytes");
    else console.warn("fetchCompany: the devnet indexer does not serve asset/metadata endpoints");

    // ---- two investors buy 4 and 6 units
    for (const [who, units] of [[alice, 4n], [bob, 6n]] as const) await buy(who, noteId, units);
    let vault = await findVault(provider, dep, noteId);
    expect(vault.datum.sold).toBe(10n);
    expect(await stableOf(provider, vault.utxo.output.address, stable)).toBeGreaterThanOrEqual(10_000n);

    // ---- close funding: 1,000 reserve into vesting, 75 fee to the treasury
    const issuerBefore = await stableOf(provider, issuer.address, stable);
    await run(issuer.ctx, closeFundingParts({
      dep, refScripts: c.refScripts,
      vaultUtxo: vault.utxo,
      vault: vault.datum,
      settings: dep.settings,
      settingsUtxo: await findSettings(provider, dep),
      treasuryUtxo: await findTreasury(provider, dep),
      validFrom: slotStart(builder, Date.now() - 20_000),
    }));
    expect(await stableOf(provider, issuer.address, stable)).toBe(issuerBefore + 10_000n - 1_000n - 75n);
    expect(await stableOf(provider, dep.treasury.address, stable)).toBe(75n);
    const reserve = await findReserve(provider, dep, noteId);
    expect(reserve, "the reserve should be locked in vesting").toBeDefined();

    // ---- revenue: 2,000 deposited, 10 fee, 1,990 to holders
    vault = await findVault(provider, dep, noteId);
    await run(issuer.ctx, depositParts({
      dep, refScripts: c.refScripts,
      vaultUtxo: vault.utxo,
      vault: vault.datum,
      amount: 2_000n,
      settings: dep.settings,
      settingsUtxo: await findSettings(provider, dep),
      treasuryUtxo: await findTreasury(provider, dep),
    }));
    expect(await stableOf(provider, dep.treasury.address, stable)).toBe(85n);

    // ---- both claim pro-rata: 796 and 1,194
    for (const [who, expected] of [[alice, 796n], [bob, 1_194n]] as const) {
      const before = await stableOf(provider, who.address, stable);
      const v = await findVault(provider, dep, noteId);
      const [pos] = await holdings(noteId, who.pkh);
      const { parts, payout } = claimParts113({
        ...c, vaultUtxo: v.utxo, vault: v.datum, holding: pos.utxo, position: pos.datum, ownerAddress: who.address, ...(await refs()),
      });
      expect(payout).toBe(expected);
      await run(who.ctx, parts);
      expect(await stableOf(provider, who.address, stable)).toBe(before + expected);
    }

    // ---- the reserve streams into the vault (anyone can trigger it)
    await wait(5_000);
    vault = await findVault(provider, dep, noteId);
    const { parts: pullParts, pulled } = pullReserveParts({
      dep, refScripts: c.refScripts,
      vaultUtxo: vault.utxo,
      vault: vault.datum,
      vestingUtxo: (await findReserve(provider, dep, noteId))!,
      settingsUtxo: await findSettings(provider, dep),
      validFrom: slotStart(builder, Date.now() - 10_000),
    });
    expect(pulled).toBeGreaterThan(0n);
    await run(bob.ctx, pullParts);
    vault = await findVault(provider, dep, noteId);
    expect(vault.datum.stage.kind === "active" && vault.datum.stage.paid).toBe(1_990n + pulled);

    // ---- alice claims her share of the streamed reserve
    const [pos] = await holdings(noteId, alice.pkh);
    const { parts, payout } = claimParts113({
      ...c, vaultUtxo: vault.utxo, vault: vault.datum, holding: pos.utxo, position: pos.datum, ownerAddress: alice.address, ...(await refs()),
    });
    expect(payout).toBe((pulled * 4n) / 10n);
    await run(alice.ctx, parts);

    // ---- secondary market: Bob sells 2 of his 6 units to Alice (both KYC'd)
    const sell = async (to: string, units: bigint) => {
      const [bobPos] = await holdings(noteId, bob.pkh);
      await run(bob.ctx, transferParts113({ ...c, holding: bobPos.utxo, position: bobPos.datum, units, to, ...(await refs()) }));
    };
    await sell(alice.pkh, 2n);
    const unitsOf = async (pkh: string) =>
      (await holdings(noteId, pkh)).reduce((s, p) => s + p.datum.units, 0n);
    expect(await unitsOf(bob.pkh)).toBe(4n);
    expect(await unitsOf(alice.pkh)).toBe(6n);
    // Carol is not KYC'd (yet): units cannot be sold to her.
    await expect(sell(carol.pkh, 1n)).rejects.toThrow();

    await compliance(dep, { provider, builder, issuer, carol, stablePolicy, usdcx, buy, holdings, refs, c });

    // ---- default: past `recovery` with the cap unpaid, the trucks go to the trustee
    while (Date.now() < terms.recovery + 5_000) await wait(2_000);
    const [pledge] = await findPledges(provider, dep, noteId);
    expect(pledge, "the trucks are pledged with the note").toBeDefined();
    await run(bob.ctx, seizeParts({
      dep, refScripts: c.refScripts, pledgeUtxo: pledge, vaultUtxo: (await findVault(provider, dep, noteId)).utxo,
      settingsUtxo: await findSettings(provider, dep), treasuryUtxo: await findTreasury(provider, dep),
      validFrom: slotStart(builder, terms.recovery + 1_000),
    }));
    expect(await stableOf(provider, dep.treasury.address, truck)).toBe(2n);
    expect(await findPledges(provider, dep, noteId)).toHaveLength(0);
  }, 900_000);
});

/**
 * Compliance and liveness: a non-allow-listed investor cannot buy; once the
 * allow-list (a ContractsLibrary Settings UTxO) is updated they can; and a raise
 * never closed by its deadline is refunded in full.
 */
async function compliance(
  dep: Deployment,
  x: {
    provider: YaciProvider;
    builder: TxBuilder;
    issuer: { ctx: Ctx; pkh: string };
    carol: { ctx: Ctx; pkh: string; address: string };
    stablePolicy: string;
    usdcx: string;
    buy: (who: never, noteId: string, units: bigint) => Promise<void>;
    holdings: (noteId: string, pkh: string) => ReturnType<typeof findHoldings>;
    refs: () => Promise<{ settingsUtxo: import("@meshsdk/core").UTxO; allowlistUtxo: import("@meshsdk/core").UTxO }>;
    c: Awaited<ReturnType<typeof ctx113>>;
  },
) {
  const { provider, builder, issuer, carol } = x;
  const now = Date.now();
  const { parts, noteId } = createNoteParts({
    dep,
    seed: await seedOf(issuer.ctx),
    validFrom: slotStart(builder, now - 30_000),
    terms: {
      issuer: issuer.pkh, stablePolicy: x.stablePolicy, stableName: x.usdcx, unitPrice: 1_000n, maxUnits: 100n,
      capBps: 11_000n, reserveBps: 0n, fundingDeadline: now + 90_000, maturity: now + 120_000, recovery: now + 240_000,
    },
    collateral: { lovelace: 7_000_000n },
    pledger: await issuer.ctx.wallet.getChangeAddress(),
  });
  await run(issuer.ctx, parts);

  // Carol is not on the allow-list: the validator rejects her purchase.
  await expect(x.buy(carol as never, noteId, 3n)).rejects.toThrow();

  // KYC passed: the allow-list authority adds her (Settings propose → apply).
  const before = (await findAllowlist(provider, dep));
  expect(before).toBeDefined();
  await setAllowlist(issuer.ctx, dep, [...(await import("./meridian.js")).decodeAllowlist(before), carol.pkh]);
  await x.buy(carol as never, noteId, 3n);

  // The issuer never closes: after the deadline Carol gets her 3,000 back.
  const unit = x.stablePolicy + x.usdcx;
  const balance = async () =>
    (await provider.fetchAddressUTxOs(carol.address)).flatMap((u) => u.output.amount)
      .filter((a) => a.unit === unit).reduce((s, a) => s + BigInt(a.quantity), 0n);
  const beforeRefund = await balance();
  const deadline = now + 90_000;
  while (Date.now() < deadline + 5_000) await new Promise((r) => setTimeout(r, 2_000));
  const v = await findVault(provider, dep, noteId);
  const [pos] = await x.holdings(noteId, carol.pkh);
  await run(carol.ctx, refundParts113({
    ...x.c, vaultUtxo: v.utxo, vault: v.datum, holding: pos.utxo, position: pos.datum,
    ownerAddress: carol.address, validFrom: slotStart(builder, deadline + 1_000), ...(await x.refs()),
  }));
  expect(await x.holdings(noteId, carol.pkh)).toHaveLength(0); // units burned

  // The raise failed: the issuer takes the pledged collateral back.
  const [pledge] = await findPledges(provider, dep, noteId);
  const fv = await findVault(provider, dep, noteId);
  await run(issuer.ctx, releaseParts({
    dep, refScripts: x.c.refScripts, pledgeUtxo: pledge, vaultUtxo: fv.utxo, settingsUtxo: await findSettings(provider, dep),
    validFrom: slotStart(builder, deadline + 1_000),
  }));
  expect(await findPledges(provider, dep, noteId)).toHaveLength(0);
  expect(await balance()).toBe(beforeRefund + 3_000n);
  expect((await findVault(provider, dep, noteId)).datum.sold).toBe(0n);
}
