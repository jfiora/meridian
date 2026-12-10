import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { MeshWallet, TxBuilder, YaciProvider } from "@meshsdk/core";
import { slotStart } from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import { type Ctx, deployProtocol, keyHashOf, mintStable, run, seedOf } from "./deploy.js";
import {
  claimParts,
  closeFundingParts,
  createNoteParts,
  depositParts,
  findPositions,
  findReserve,
  findSettings,
  findTreasury,
  findVault,
  meridianCompiledCode,
  type NoteTerms,
  pullReserveParts,
  buyParts,
} from "./meridian.js";
import { resolveNetwork } from "./node.js";

// End-to-end: the whole Meridian lifecycle against a local Yaci devnet.
// Deploy (stablecoin, Settings, treasury Smart wallet, stake registration) →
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

    // ---- deploy
    const usdcx = Buffer.from("USDCx").toString("hex");
    const stablePolicy = await mintStable(issuer.ctx, usdcx, [
      { address: issuer.address, amount: 1_000_000n },
      { address: alice.address, amount: 1_000_000n },
      { address: bob.address, amount: 1_000_000n },
    ]);
    const stable = stablePolicy + usdcx;
    const dep = await deployProtocol(issuer.ctx, {
      members: [issuer.pkh],
      threshold: 1,
      issueFeeBps: 150n,
      payoutFeeBps: 50n,
    });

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
    };
    const { parts: createParts, noteId } = createNoteParts({
      dep,
      seed: await seedOf(issuer.ctx),
      terms,
      validFrom: slotStart(builder, now - 30_000),
    });
    await run(issuer.ctx, createParts);

    // ---- two investors buy 4 and 6 units
    for (const [who, units] of [[alice, 4n], [bob, 6n]] as const) {
      const v = await findVault(provider, dep, noteId);
      await run(who.ctx, buyParts({ dep, vaultUtxo: v.utxo, vault: v.datum, units, owner: who.pkh }));
    }
    let vault = await findVault(provider, dep, noteId);
    expect(vault.datum.sold).toBe(10n);
    expect(await stableOf(provider, vault.utxo.output.address, stable)).toBeGreaterThanOrEqual(10_000n);

    // ---- close funding: 1,000 reserve into vesting, 75 fee to the treasury
    const issuerBefore = await stableOf(provider, issuer.address, stable);
    await run(issuer.ctx, closeFundingParts({
      dep,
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
      dep,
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
      const [pos] = await findPositions(provider, dep, noteId, who.pkh);
      const { parts, payout } = claimParts({
        dep, vaultUtxo: v.utxo, vault: v.datum, positionUtxo: pos.utxo, position: pos.datum, ownerAddress: who.address,
      });
      expect(payout).toBe(expected);
      await run(who.ctx, parts);
      expect(await stableOf(provider, who.address, stable)).toBe(before + expected);
    }

    // ---- the reserve streams into the vault (anyone can trigger it)
    await wait(5_000);
    vault = await findVault(provider, dep, noteId);
    const { parts: pullParts, pulled } = pullReserveParts({
      dep,
      vaultUtxo: vault.utxo,
      vault: vault.datum,
      vestingUtxo: (await findReserve(provider, dep, noteId))!,
      validFrom: slotStart(builder, Date.now() - 10_000),
    });
    expect(pulled).toBeGreaterThan(0n);
    await run(bob.ctx, pullParts);
    vault = await findVault(provider, dep, noteId);
    expect(vault.datum.stage.kind === "active" && vault.datum.stage.paid).toBe(1_990n + pulled);

    // ---- alice claims her share of the streamed reserve
    const [pos] = await findPositions(provider, dep, noteId, alice.pkh);
    const { parts, payout } = claimParts({
      dep, vaultUtxo: vault.utxo, vault: vault.datum, positionUtxo: pos.utxo, position: pos.datum, ownerAddress: alice.address,
    });
    expect(payout).toBe((pulled * 4n) / 10n);
    await run(alice.ctx, parts);
  }, 600_000);
});
