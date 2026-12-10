import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { MeshWallet, TxBuilder, YaciProvider } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { deployCip113Core } from "./cip113/deploy.js";
import { type Ctx, keyHashOf } from "./deploy.js";
import { resolveNetwork } from "./node.js";

// Stage 2 (branch feat/cip113): the CIP-113 core deploys on a Yaci devnet.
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

(indexerUrl ? describe : describe.skip)("CIP-113 core on a Yaci devnet", () => {
  it("deploys the core: registry, issuance template, protocol params", async () => {
    const provider = new YaciProvider(indexerUrl, adminUrl);
    const network = await resolveNetwork(
      { network: "preview", networkId: 0, provider: { kind: "yaci", url: indexerUrl, adminUrl }, mnemonic: [] },
      provider,
    );
    const builder = new TxBuilder({ network, provider });
    const brewed = MeshWallet.brew();
    const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
    const wallet = new MeshWallet({ networkId: 0, fetcher: provider, submitter: provider, key: { type: "mnemonic", words } });
    await wallet.init();
    const address = await wallet.getChangeAddress();
    await provider.addressTopup(address, "10");
    await provider.addressTopup(address, "10000");
    for (let i = 0; i < 60 && (await provider.fetchAddressUTxOs(address)).length < 2; i++) await wait(1000);
    const ctx: Ctx = { builder, provider, wallet, networkId: 0, confirm: (h) => confirmed(provider, h) };
    expect(await keyHashOf(ctx)).toMatch(/^[0-9a-f]{56}$/);

    const core = await deployCip113Core(ctx);
    expect(core.refs.protocolParams.output.plutusData).toBeDefined();
    expect(core.refs.originNode.output.amount.some((a) => a.unit === core.core.registryNodeCs)).toBe(true);
  }, 300_000);
});
