import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { MeshWallet, TxBuilder, type UTxO, YaciProvider } from "@meshsdk/core";
import { scriptAddressOf, slotStart } from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import { type Cip113Deployment, deployCip113Core } from "./cip113/deploy.js";
import { buyParts113, claimParts113, holdingAddress, transferParts113, type UnitsModule } from "./cip113/units.js";
import { type Ctx, deployProtocol, keyHashOf, mintStable, run, seedOf } from "./deploy.js";
import {
  closeFundingParts,
  createNoteParts,
  decodeMeridianDatum,
  type Deployment,
  depositParts,
  findAllowlist,
  findSettings,
  findTreasury,
  findVault,
  meridianScript,
  type PositionDatum,
  unitName,
} from "./meridian.js";
import { resolveNetwork } from "./node.js";

// Stage 2 (branch feat/cip113): note units as CIP-113 programmable tokens on a
// Yaci devnet — core deployment, module registration, buy (mint through
// issuance_mint into PLB holdings), claim through the PLB transfer path, and
// compliant transfers (allow-listed recipients only).
for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}
const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function confirmed(provider: YaciProvider, txHash: string): Promise<void> {
  for (let i = 0; i < 90; i++) {
    try {
      if ((await provider.fetchUTxOs(txHash)).length > 0) return;
    } catch {
      // not yet
    }
    await wait(1000);
  }
  throw new Error(`tx ${txHash} not confirmed in time`);
}

(indexerUrl ? describe : describe.skip)("Meridian units as CIP-113 programmable tokens (Yaci devnet)", () => {
  it("deploys the core, registers the units, and runs buy → claim → compliant transfer", async () => {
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
    const carol = await newWallet();

    // ---- CIP-113 core, then Meridian with its units module registered in it
    const core: Cip113Deployment = await deployCip113Core(issuer.ctx);
    const usdcx = Buffer.from("USDCx").toString("hex");
    const stablePolicy = await mintStable(issuer.ctx, usdcx, [
      { address: issuer.address, amount: 1_000_000n },
      { address: alice.address, amount: 1_000_000n },
      { address: bob.address, amount: 1_000_000n },
    ]);
    const dep: Deployment = await deployProtocol(issuer.ctx, {
      members: [issuer.pkh], threshold: 1, issueFeeBps: 150n, payoutFeeBps: 50n,
      investors: [alice.pkh, bob.pkh], cip113: core,
    });
    const units = dep.cip113!.units as UnitsModule;
    expect(dep.settings.unitsPolicy).toBe(units.unitsPolicy);
    const nodeAddress = scriptAddressOf(core.core.registryNodeCs, 0);
    const node = (await provider.fetchAddressUTxOs(nodeAddress))
      .find((u) => u.output.amount.some((a) => a.unit === core.core.registryNodeCs + units.unitsPolicy));
    expect(node, "units registered in the CIP-113 registry").toBeDefined();
    const c113 = { dep, core, mod: units, meridian: meridianScript(dep), node: node! };
    const refsNow = async () => ({ settingsUtxo: await findSettings(provider, dep), allowlistUtxo: await findAllowlist(provider, dep) });

    // ---- note
    const now = Date.now();
    const { parts, noteId } = createNoteParts({
      dep, seed: await seedOf(issuer.ctx), validFrom: slotStart(builder, now - 30_000),
      terms: {
        issuer: issuer.pkh, stablePolicy, stableName: usdcx, unitPrice: 1_000n, maxUnits: 100n,
        capBps: 11_000n, reserveBps: 0n, fundingDeadline: now + 300_000, maturity: now + 400_000, recovery: now + 500_000,
      },
    });
    await run(issuer.ctx, parts);

    // ---- buy: units are minted by issuance_mint into PLB holdings
    for (const [who, n] of [[alice, 4n], [bob, 6n]] as const) {
      const v = await findVault(provider, dep, noteId);
      await run(who.ctx, buyParts113({ ...c113, vaultUtxo: v.utxo, vault: v.datum, units: n, owner: who.pkh, ...(await refsNow()) }));
    }
    const unit = units.unitsPolicy + unitName(noteId);
    const holdingsOf = async (pkh: string): Promise<{ utxo: UTxO; datum: PositionDatum }[]> =>
      (await provider.fetchAddressUTxOs(holdingAddress(core, pkh)))
        .filter((u) => u.output.amount.some((a) => a.unit === unit) && u.output.plutusData)
        .map((u) => ({ utxo: u, datum: decodeMeridianDatum(u.output.plutusData!).datum as PositionDatum }));
    expect((await holdingsOf(alice.pkh))[0].datum.units).toBe(4n);

    // ---- close + revenue
    let v = await findVault(provider, dep, noteId);
    await run(issuer.ctx, closeFundingParts({
      dep, vaultUtxo: v.utxo, vault: v.datum, settings: dep.settings,
      settingsUtxo: await findSettings(provider, dep), treasuryUtxo: await findTreasury(provider, dep),
      validFrom: slotStart(builder, Date.now() - 20_000),
    }));
    v = await findVault(provider, dep, noteId);
    await run(issuer.ctx, depositParts({
      dep, vaultUtxo: v.utxo, vault: v.datum, amount: 2_000n, settings: dep.settings,
      settingsUtxo: await findSettings(provider, dep), treasuryUtxo: await findTreasury(provider, dep),
    }));

    // ---- claim through the PLB transfer path: 796 to Alice
    v = await findVault(provider, dep, noteId);
    const [h] = await holdingsOf(alice.pkh);
    const claim = claimParts113({ ...c113, vaultUtxo: v.utxo, vault: v.datum, holding: h.utxo, position: h.datum, ownerAddress: alice.address, ...(await refsNow()) });
    expect(claim.payout).toBe(796n);
    await run(alice.ctx, claim.parts);
    const [after] = await holdingsOf(alice.pkh);
    expect(after.datum.snapshot).toBe(v.datum.stage.kind === "active" ? v.datum.stage.acc : -1n);

    // ---- compliant secondary market, enforced by the CIP-113 transfer logic
    const [bh] = await holdingsOf(bob.pkh);
    await run(bob.ctx, transferParts113({ ...c113, holding: bh.utxo, position: bh.datum, units: 2n, to: alice.pkh, ...(await refsNow()) }));
    expect((await holdingsOf(bob.pkh)).reduce((s, x) => s + x.datum.units, 0n)).toBe(4n);
    expect((await holdingsOf(alice.pkh)).reduce((s, x) => s + x.datum.units, 0n)).toBe(6n);
    const [bh2] = await holdingsOf(bob.pkh);
    await expect(run(bob.ctx, transferParts113({ ...c113, holding: bh2.utxo, position: bh2.datum, units: 1n, to: carol.pkh, ...(await refsNow()) })))
      .rejects.toThrow();
  }, 600_000);
});
