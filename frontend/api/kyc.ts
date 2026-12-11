// Vercel function: self-serve "KYC" for the preprod demo. A tester connects a
// wallet and asks to be verified; this function plays the KYC provider and adds
// the wallet's payment key to the on-chain investor allow-list (a
// ContractsLibrary Settings UTxO) with the testnet admin key, through the same
// propose → apply flow an admin would use.
//
// Testnet only. The admin mnemonic lives in the server-side env var
// MERIDIAN_ADMIN_MNEMONIC; the chain provider key in DEMETER_BLOCKFROST_KEY.
// In production this endpoint is replaced by a real KYC provider (or by signed
// KYC attestations: see spec/meridian.md, roadmap).

import deploymentJson from "../../off-chain/deployment.preprod.json" with { type: "json" };
import {
  BlockfrostProvider,
  type Ctx,
  decodeAllowlist,
  deserializeAddress,
  findAllowlist,
  MeshWallet,
  parseDeployment,
  setAllowlist,
  TxBuilder,
} from "../../off-chain/src/server.js";

const MAX_INVESTORS = 45; // one Settings UTxO holds about 50 (spec §8)

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export async function POST(request: Request): Promise<Response> {
  const key = process.env.DEMETER_BLOCKFROST_KEY?.trim();
  const words = process.env.MERIDIAN_ADMIN_MNEMONIC?.trim().split(/\s+/);
  if (!key || !words || words.length < 12) return json(503, { error: "Self-serve verification is not configured." });

  let address = "";
  try {
    address = String(((await request.json()) as { address?: unknown }).address ?? "").trim();
  } catch {
    return json(400, { error: "Send {\"address\": \"addr_test1…\"}." });
  }
  if (!address.startsWith("addr_test1")) return json(400, { error: "A preprod address (addr_test1…) is required." });
  let pkh: string;
  try {
    pkh = deserializeAddress(address).pubKeyHash;
  } catch {
    return json(400, { error: "That is not a valid Cardano address." });
  }
  if (!pkh) return json(400, { error: "Use a wallet address with a payment key, not a script address." });

  const { dep } = parseDeployment(JSON.stringify(deploymentJson));
  const base = `https://${key}.cardano-preprod.blockfrost-m1.demeter.run/api/v0`;
  const provider = new BlockfrostProvider(base);
  const current = decodeAllowlist(await findAllowlist(provider, dep));
  if (current.includes(pkh)) return json(200, { status: "already-verified", investors: current.length });
  if (current.length >= MAX_INVESTORS) return json(409, { error: "The demo allow-list is full. Ask the team to verify you." });

  const builder = new TxBuilder({ network: "preprod", provider });
  const wallet = new MeshWallet({ networkId: 0, fetcher: provider, submitter: provider, key: { type: "mnemonic", words } });
  await wallet.init();
  const ctx: Ctx = {
    builder,
    provider,
    wallet,
    networkId: 0,
    confirm: async (txHash: string) => {
      for (let i = 0; i < 60; i++) {
        try {
          if ((await provider.fetchUTxOs(txHash)).length > 0) return;
        } catch {
          // not on chain yet
        }
        await new Promise((r) => setTimeout(r, 3_000));
      }
      throw new Error(`tx ${txHash} not confirmed`);
    },
  };
  try {
    // Public providers' nodes trail the wall clock: time the txs by the chain tip.
    const chainNow = async () => ((await (await fetch(`${base}/blocks/latest`)).json()) as { time: number }).time * 1000;
    // A 2-minute proposal window lets it land on a slow provider; the apply waits for it to close.
    await setAllowlist(ctx, dep, (list) => (list.includes(pkh) ? list : [...list, pkh]), { chainNow, ttlMs: 120_000 });
  } catch (e) {
    // Most often another tester's verification spent the allow-list UTxO first.
    const chain: string[] = [];
    for (let c: unknown = e; c && chain.length < 4; c = (c as { cause?: unknown }).cause) {
      const data = (c as { data?: { message?: string } }).data;
      chain.push(String(data?.message ?? (c as Error).message ?? c).slice(0, 400));
    }
    return json(409, { error: "The allow-list was busy. Try again in a minute.", detail: chain.join(" <- ") });
  }
  return json(200, { status: "verified", investors: current.length + 1 });
}
