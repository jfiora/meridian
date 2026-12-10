// `npx tsx src/wallets.ts`: the demo accounts (#0 issuer, #1 Alice, #2 Bob)
// derived from MNEMONIC, with their tADA balances. Never prints the mnemonic.

import { MeshWallet } from "@meshsdk/core";

import { createProvider, loadEnv } from "./node.js";

async function main() {
  const env = loadEnv();
  if (!env.ok) throw new Error(`Missing: ${env.missing.join(", ")}`);
  const provider = createProvider(env.env.provider);
  const names = ["issuer", "Alice", "Bob"];
  for (const accountIndex of [0, 1, 2]) {
    const wallet = new MeshWallet({
      networkId: env.env.networkId,
      fetcher: provider,
      submitter: provider,
      key: { type: "mnemonic", words: env.env.mnemonic },
      accountIndex,
    });
    await wallet.init();
    const address = await wallet.getChangeAddress();
    let lovelace = 0n;
    try {
      const utxos = await provider.fetchAddressUTxOs(address);
      lovelace = utxos.flatMap((u) => u.output.amount).filter((a) => a.unit === "lovelace")
        .reduce((s, a) => s + BigInt(a.quantity), 0n);
    } catch {
      // an address with no history can 404 on Blockfrost
    }
    console.log(`#${accountIndex} ${names[accountIndex].padEnd(6)} ${address}  ${Number(lovelace) / 1e6} tADA`);
  }
  const tip = await provider.get("blocks/latest");
  console.log(`${env.env.network} tip: block ${tip.height} at ${new Date(tip.time * 1000).toISOString()}`);
}

main().catch((e) => {
  console.error(`✗ ${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
