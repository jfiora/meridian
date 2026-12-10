// Minimal Meridian UI: connect a CIP-30 wallet, mint test tUSDCx, create a
// note, buy, close, deposit revenue, claim, pull the reserve. Every action uses
// the same builders as the off-chain library and the e2e test.

import deploymentJson from "../../off-chain/deployment.preprod.json?raw";
import {
  BlockfrostProvider,
  BrowserWallet,
  buyParts,
  capOf,
  claimParts,
  closeFundingParts,
  createNoteParts,
  depositParts,
  deserializeAddress,
  findPositions,
  findReserve,
  findSettings,
  findTreasury,
  KoiosProvider,
  listVaults,
  mintTestStableParts,
  parseDeployment,
  pendingPayout,
  pullReserveParts,
  slotStart,
  TEST_STABLE_NAME,
  testStablePolicy,
  TxBuilder,
  type VaultDatum,
} from "../../off-chain/src/browser.ts";

type PartEntry = ReturnType<typeof buyParts>;

const { dep } = parseDeployment(deploymentJson);
const env = import.meta.env;
const configured = env.VITE_BLOCKFROST_PROJECT_ID
  ? new BlockfrostProvider(env.VITE_BLOCKFROST_PROJECT_ID)
  : env.VITE_DEMETER_BLOCKFROST_KEY
    ? new BlockfrostProvider(`https://${env.VITE_DEMETER_BLOCKFROST_KEY}.cardano-preprod.blockfrost-m1.demeter.run/api/v0`)
    : env.VITE_KOIOS_TOKEN
      ? new KoiosProvider("preprod", env.VITE_KOIOS_TOKEN)
      : undefined;
if (!configured) {
  document.body.innerHTML =
    "<h1>Meridian</h1><p>Set a chain provider key in <code>frontend/.env.local</code> " +
    "(see <code>frontend/.env.example</code>): a Blockfrost project id, a Demeter Blockfrost key or a Koios token. Then restart the dev server.</p>";
  throw new Error("No provider configured");
}
const provider = configured;
const builder = new TxBuilder({ network: "preprod", provider });

const $ = (id: string) => document.getElementById(id)!;
const USD = 1_000_000n; // 6 decimals
const usd = (n: bigint) => `$${(Number(n) / 1e6).toLocaleString("en-US")}`;
const log = (msg: string) => ($("log").textContent = `${new Date().toLocaleTimeString()}  ${msg}\n` + $("log").textContent);

let wallet: BrowserWallet | undefined;
let me = { address: "", pkh: "" };

// ---------------------------------------------------------------- wallet

const installed = (BrowserWallet.getInstalledWallets?.() ?? []) as { id: string; name: string }[];
$("wallets").innerHTML = installed.length
  ? installed.map((w) => `<button data-wallet="${w.id}">Connect ${w.name}</button>`).join("")
  : "No CIP-30 wallet found. Install Lace or Eternl and switch it to preprod.";
$("wallets").querySelectorAll("button").forEach((b) =>
  b.addEventListener("click", async () => {
    wallet = await BrowserWallet.enable((b as HTMLButtonElement).dataset.wallet!);
    const address = await wallet.getChangeAddress();
    me = { address, pkh: deserializeAddress(address).pubKeyHash };
    $("me").innerHTML = `Connected: <code>${address}</code>`;
    ($("mint") as HTMLButtonElement).disabled = false;
    ($("create") as HTMLButtonElement).disabled = false;
    await refresh();
  }),
);

/** Build with the connected wallet as payer, sign in the wallet, submit. */
async function send(label: string, parts: () => Promise<PartEntry> | PartEntry) {
  if (!wallet) return log("Connect a wallet first.");
  try {
    log(`${label}: building…`);
    const built = await builder.build(await parts(), { payer: wallet as never });
    await built.sign();
    await built.submit();
    log(`${label}: submitted https://preprod.cardanoscan.io/transaction/${built.txHash} (refresh in ~30 s)`);
  } catch (e) {
    log(`${label}: ✗ ${e instanceof Error ? e.message : String(e)}`);
  }
}

// ---------------------------------------------------------------- actions

$("mint").addEventListener("click", () =>
  send("Mint tUSDCx", () => mintTestStableParts(me.address, 10_000n * USD)),
);

$("create").addEventListener("click", () => {
  const num = (id: string) => Number(($(id) as HTMLInputElement).value);
  send("Create note", async () => {
    // Any UTxO of the wallet works as the one-shot seed; prefer a pure-ADA one.
    const utxos = await wallet!.getUtxos();
    const seed = utxos.find((u) => u.output.amount.length === 1) ?? utxos[0];
    if (!seed) throw new Error("The wallet has no UTxOs on preprod.");
    const now = Date.now();
    return createNoteParts({
      dep,
      seed,
      validFrom: slotStart(builder, now - 60_000),
      terms: {
        issuer: me.pkh,
        stablePolicy: testStablePolicy(),
        stableName: TEST_STABLE_NAME,
        unitPrice: BigInt(Math.round(num("price") * 1e6)),
        maxUnits: BigInt(num("max")),
        capBps: BigInt(Math.round(num("cap") * 10_000)),
        reserveBps: BigInt(Math.round(num("reserve") * 100)),
        maturity: now + num("maturity") * 60_000,
        recovery: now + 2 * num("maturity") * 60_000,
      },
    }).parts;
  });
});

async function vaultOf(noteId: string) {
  const v = (await listVaults(provider, dep)).find((x) => x.datum.noteId === noteId);
  if (!v) throw new Error("Vault not found (refresh).");
  return v;
}

function act(noteId: string, action: string, input?: string) {
  const amount = BigInt(Math.round(Number(input ?? "0") * 1e6));
  switch (action) {
    case "buy":
      return send("Buy", async () => {
        const v = await vaultOf(noteId);
        return buyParts({ dep, vaultUtxo: v.utxo, vault: v.datum, units: BigInt(input ?? "1"), owner: me.pkh });
      });
    case "close":
      return send("Close funding", async () => {
        const v = await vaultOf(noteId);
        return closeFundingParts({
          dep, vaultUtxo: v.utxo, vault: v.datum, settings: dep.settings,
          settingsUtxo: await findSettings(provider, dep), treasuryUtxo: await findTreasury(provider, dep),
          validFrom: slotStart(builder, Date.now() - 60_000),
        });
      });
    case "deposit":
      return send("Deposit revenue", async () => {
        const v = await vaultOf(noteId);
        return depositParts({
          dep, vaultUtxo: v.utxo, vault: v.datum, amount, settings: dep.settings,
          settingsUtxo: await findSettings(provider, dep), treasuryUtxo: await findTreasury(provider, dep),
        });
      });
    case "claim":
      return send("Claim", async () => {
        const v = await vaultOf(noteId);
        const [pos] = (await findPositions(provider, dep, noteId, me.pkh)).filter((p) => pendingPayout(p.datum, v.datum) > 0n);
        if (!pos) throw new Error("Nothing to claim.");
        return claimParts({ dep, vaultUtxo: v.utxo, vault: v.datum, positionUtxo: pos.utxo, position: pos.datum, ownerAddress: me.address }).parts;
      });
    case "pull":
      return send("Pull reserve", async () => {
        const v = await vaultOf(noteId);
        const reserve = await findReserve(provider, dep, noteId);
        if (!reserve) throw new Error("No reserve left.");
        return pullReserveParts({ dep, vaultUtxo: v.utxo, vault: v.datum, vestingUtxo: reserve, validFrom: slotStart(builder, Date.now() - 60_000) }).parts;
      });
  }
}

// ---------------------------------------------------------------- notes table

function status(v: VaultDatum) {
  if (v.stage.kind === "funding") return `Funding · ${v.sold}/${v.terms.maxUnits} units sold`;
  const cap = capOf(v.terms, v.stage.raised);
  return `Active · raised ${usd(v.stage.raised)} · repaid ${usd(v.stage.paid)} / ${usd(cap)}`;
}

async function refresh() {
  try {
    const vaults = await listVaults(provider, dep);
    const rows = await Promise.all(vaults.map(async ({ datum: v }) => {
      const mine = me.pkh ? await findPositions(provider, dep, v.noteId, me.pkh) : [];
      const units = mine.reduce((s, p) => s + p.datum.units, 0n);
      const pending = mine.reduce((s, p) => s + pendingPayout(p.datum, v), 0n);
      const isIssuer = me.pkh === v.terms.issuer;
      const btn = (action: string, label: string, input?: string) =>
        `<button data-note="${v.noteId}" data-action="${action}"${input ? ` data-input="${input}"` : ""}>${label}</button>`;
      const actions = !me.pkh ? "" : v.stage.kind === "funding"
        ? `<input id="u-${v.noteId}" value="1" /> ${btn("buy", `Buy units (${usd(v.terms.unitPrice)} each)`, "u")}${isIssuer && v.sold > 0n ? btn("close", "Close funding") : ""}`
        : `<input id="d-${v.noteId}" value="1000" /> ${btn("deposit", "Deposit revenue ($)", "d")}${btn("pull", "Pull reserve")}${pending > 0n ? btn("claim", `Claim ${usd(pending)}`) : ""}`;
      return `<tr><td><code>${v.noteId.slice(0, 12)}…</code>${isIssuer ? "<br>(you issued)" : ""}</td>
        <td>${status(v)}<br>cap ${Number(v.terms.capBps) / 10_000}× · reserve ${Number(v.terms.reserveBps) / 100}%</td>
        <td>${units > 0n ? `${units} units` : "—"}</td><td>${actions}</td></tr>`;
    }));
    $("notes").innerHTML = vaults.length
      ? `<table><tr><th>Note</th><th>Status</th><th>You hold</th><th>Actions</th></tr>${rows.join("")}</table>`
      : "No notes yet.";
    $("notes").querySelectorAll("button[data-action]").forEach((b) => {
      const el = b as HTMLButtonElement;
      el.addEventListener("click", () => {
        const prefix = el.dataset.input;
        const value = prefix ? ($(`${prefix}-${el.dataset.note}`) as HTMLInputElement).value : undefined;
        act(el.dataset.note!, el.dataset.action!, value);
      });
    });
  } catch (e) {
    $("notes").textContent = `Could not load notes: ${e instanceof Error ? e.message : String(e)}`;
  }
}

$("refresh").addEventListener("click", refresh);
refresh();
