// Minimal Meridian UI: connect a CIP-30 wallet, mint test tUSDCx, create a
// note, buy, close, deposit revenue, claim, pull the reserve. Every action uses
// the same builders as the off-chain library and the e2e test.

import deploymentJson from "../../off-chain/deployment.preprod.json?raw";
import {
  BlockfrostProvider,
  BrowserWallet,
  buyParts113,
  capOf,
  claimParts113,
  ctx113,
  type Ctx113,
  closeFundingParts,
  createNoteParts,
  decodeAllowlist,
  depositParts,
  deserializeAddress,
  fetchCompany,
  findAllowlist,
  findHoldings,
  findPledges,
  noteStatus,
  releaseParts,
  seizeParts,
  findReserve,
  findSettings,
  findTreasury,
  KoiosProvider,
  listVaults,
  mintTestStableParts,
  parseDeployment,
  pendingPayout,
  pullReserveParts,
  refundParts113,
  setAllowlist,
  transferParts113,
  slotStart,
  TEST_STABLE_NAME,
  testStablePolicy,
  TxBuilder,
  type VaultDatum,
} from "../../off-chain/src/browser.ts";

type PartEntry = ReturnType<typeof buyParts113>;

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
    ($("kyc-add") as HTMLButtonElement).disabled = false;
    await refresh();
    await refreshKyc();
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
        fundingDeadline: now + num("window") * 60_000,
      },
      ...(num("collateral") > 0
        ? { collateral: { [testStablePolicy() + TEST_STABLE_NAME]: BigInt(Math.round(num("collateral") * 1e6)) } }
        : {}),
      company: {
        name: ($("c-name") as HTMLInputElement).value,
        sector: ($("c-sector") as HTMLInputElement).value,
        revenue: ($("c-revenue") as HTMLInputElement).value,
        description: ($("c-desc") as HTMLInputElement).value,
      },
    }).parts;
  });
});

// Note units are CIP-113 programmable tokens: holdings live at the programmable
// logic base under the owner's key; every move goes through the registry.
let c113: Promise<Ctx113> | undefined;
const units113 = () => (c113 ??= ctx113(provider, dep));
const refs = async () => ({ settingsUtxo: await findSettings(provider, dep), allowlistUtxo: await findAllowlist(provider, dep) });
const holdingsOf = async (noteId: string, pkh: string) => {
  const c = await units113();
  return findHoldings(provider, c.core, c.mod, noteId, pkh);
};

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
        return buyParts113({
          ...(await units113()), vaultUtxo: v.utxo, vault: v.datum, units: BigInt(input ?? "1"), owner: me.pkh, ...(await refs()),
        });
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
        const [pos] = (await holdingsOf(noteId, me.pkh)).filter((p) => pendingPayout(p.datum, v.datum) > 0n);
        if (!pos) throw new Error("Nothing to claim.");
        return claimParts113({
          ...(await units113()), vaultUtxo: v.utxo, vault: v.datum, holding: pos.utxo, position: pos.datum,
          ownerAddress: me.address, ...(await refs()),
        }).parts;
      });
    case "refund":
      return send("Refund", async () => {
        const v = await vaultOf(noteId);
        const [pos] = await holdingsOf(noteId, me.pkh);
        if (!pos) throw new Error("You hold no units of this note.");
        return refundParts113({
          ...(await units113()), vaultUtxo: v.utxo, vault: v.datum, holding: pos.utxo, position: pos.datum,
          ownerAddress: me.address, validFrom: slotStart(builder, Date.now() - 60_000), ...(await refs()),
        });
      });
    case "transfer":
      return send("Transfer units", async () => {
        const [units, address] = (input ?? "").split("|");
        const to = deserializeAddress(address.trim()).pubKeyHash;
        const [pos] = (await holdingsOf(noteId, me.pkh)).sort((a, b) => Number(b.datum.units - a.datum.units));
        if (!pos) throw new Error("You hold no units of this note.");
        return transferParts113({
          ...(await units113()), holding: pos.utxo, position: pos.datum, units: BigInt(units), to, ...(await refs()),
        });
      });
    case "release":
      return send("Release collateral", async () => {
        const v = await vaultOf(noteId);
        const [pledge] = await findPledges(provider, dep, noteId);
        if (!pledge) throw new Error("No collateral pledged.");
        return releaseParts({
          dep, pledgeUtxo: pledge, vaultUtxo: v.utxo, vault: v.datum, issuerAddress: me.address,
          validFrom: slotStart(builder, Date.now() - 60_000),
        });
      });
    case "seize":
      return send("Seize collateral (default)", async () => {
        const v = await vaultOf(noteId);
        const [pledge] = await findPledges(provider, dep, noteId);
        if (!pledge) throw new Error("No collateral pledged.");
        return seizeParts({
          dep, pledgeUtxo: pledge, vaultUtxo: v.utxo, settingsUtxo: await findSettings(provider, dep),
          treasuryUtxo: await findTreasury(provider, dep), validFrom: slotStart(builder, Date.now() - 60_000),
        });
      });
    case "pull":
      return send("Pull reserve", async () => {
        const v = await vaultOf(noteId);
        const reserve = await findReserve(provider, dep, noteId);
        if (!reserve) throw new Error("No reserve left.");
        return pullReserveParts({ dep, vaultUtxo: v.utxo, vault: v.datum, vestingUtxo: reserve, settingsUtxo: await findSettings(provider, dep), validFrom: slotStart(builder, Date.now() - 60_000) }).parts;
      });
  }
}

// ---------------------------------------------------------------- notes table

const LABEL = { funding: "Funding", refundable: "Raise failed · refunds open", repaying: "Repaying", repaid: "✓ Repaid", late: "Late (past maturity)", default: "⚠ Default (past recovery)" };

function status(v: VaultDatum) {
  const s = LABEL[noteStatus(v)];
  if (v.stage.kind === "funding") return `${s} · ${v.sold}/${v.terms.maxUnits} units sold`;
  const cap = capOf(v.terms, v.stage.raised);
  return `${s} · raised ${usd(v.stage.raised)} · repaid ${usd(v.stage.paid)} / ${usd(cap)}`;
}

function collateralText(pledges: { output: { amount: { unit: string; quantity: string }[] } }[]) {
  const stable = testStablePolicy() + TEST_STABLE_NAME;
  const total = pledges.flatMap((p) => p.output.amount).filter((a) => a.unit === stable).reduce((s, a) => s + BigInt(a.quantity), 0n);
  const other = pledges.flatMap((p) => p.output.amount).filter((a) => a.unit !== stable && a.unit !== "lovelace").length;
  return pledges.length ? `collateral ${usd(total)}${other ? ` + ${other} other asset(s)` : ""}` : "no collateral";
}

async function refresh() {
  try {
    const vaults = await listVaults(provider, dep);
    const rows = await Promise.all(vaults.map(async ({ datum: v }) => {
      const mine = me.pkh ? await holdingsOf(v.noteId, me.pkh) : [];
      const units = mine.reduce((s, p) => s + p.datum.units, 0n);
      const pending = mine.reduce((s, p) => s + pendingPayout(p.datum, v), 0n);
      const isIssuer = me.pkh === v.terms.issuer;
      const btn = (action: string, label: string, input?: string) =>
        `<button data-note="${v.noteId}" data-action="${action}"${input ? ` data-input="${input}"` : ""}>${label}</button>`;
      const expired = Date.now() > v.terms.fundingDeadline;
      const actions = !me.pkh ? "" : v.stage.kind === "funding"
        ? expired
          ? `Funding window closed without closing the raise.${units > 0n ? btn("refund", `Refund ${usd(units * v.terms.unitPrice)}`) : ""}`
          : `<input id="u-${v.noteId}" value="1" /> ${btn("buy", `Buy units (${usd(v.terms.unitPrice)} each)`, "u")}${isIssuer && v.sold > 0n ? btn("close", "Close funding") : ""}<br>closes ${new Date(v.terms.fundingDeadline).toLocaleString()}`
        : `<input id="d-${v.noteId}" value="1000" /> ${btn("deposit", "Deposit revenue ($)", "d")}${btn("pull", "Pull reserve")}${pending > 0n ? btn("claim", `Claim ${usd(pending)}`) : ""}`;
      const pledges = await findPledges(provider, dep, v.noteId);
      const st = noteStatus(v);
      const collateralBtns = pledges.length === 0 ? "" :
        (isIssuer && (st === "repaid" || st === "refundable") ? btn("release", "Release collateral") : "") +
        (st === "default" ? btn("seize", "Seize collateral → trustee") : "");
      const company = await fetchCompany(provider as never, dep, v.noteId);
      const who = company ? `<b>${company.name}</b><br>${company.sector} · ${company.revenue}<br><small>${company.description}</small><br>` : "";
      return `<tr><td>${who}<code>${v.noteId.slice(0, 12)}…</code>${isIssuer ? "<br>(you issued)" : ""}</td>
        <td>${status(v)}<br>cap ${Number(v.terms.capBps) / 10_000}× · reserve ${Number(v.terms.reserveBps) / 100}% · ${collateralText(pledges)}${collateralBtns ? `<br>${collateralBtns}` : ""}</td>
        <td>${units > 0n ? `${units} units<br><input id="tu-${v.noteId}" value="1" style="width:40px" /> to <input id="ta-${v.noteId}" placeholder="addr_test1…" style="width:140px" />${btn("transfer", "Transfer", "t")}` : "—"}</td><td>${actions}</td></tr>`;
    }));
    $("notes").innerHTML = vaults.length
      ? `<table><tr><th>Note</th><th>Status</th><th>You hold</th><th>Actions</th></tr>${rows.join("")}</table>`
      : "No notes yet.";
    $("notes").querySelectorAll("button[data-action]").forEach((b) => {
      const el = b as HTMLButtonElement;
      el.addEventListener("click", () => {
        const prefix = el.dataset.input;
        const read = (id: string) => ($(`${id}-${el.dataset.note}`) as HTMLInputElement).value;
        const value = prefix === "t" ? `${read("tu")}|${read("ta")}` : prefix ? read(prefix) : undefined;
        act(el.dataset.note!, el.dataset.action!, value);
      });
    });
  } catch (e) {
    $("notes").textContent = `Could not load notes: ${e instanceof Error ? e.message : String(e)}`;
  }
}

async function refreshKyc() {
  try {
    const investors = decodeAllowlist(await findAllowlist(provider, dep));
    $("kyc").textContent = !me.pkh
      ? `${investors.length} verified investors.`
      : investors.includes(me.pkh)
        ? `✓ Verified investor (${investors.length} on the allow-list).`
        : `Not verified: you cannot buy notes until the admin adds you (${investors.length} on the allow-list).`;
  } catch (e) {
    $("kyc").textContent = `Could not read the allow-list: ${e instanceof Error ? e.message : String(e)}`;
  }
}

$("kyc-add").addEventListener("click", async () => {
  if (!wallet) return;
  const addr = ($("kyc-addr") as HTMLInputElement).value.trim();
  try {
    const pkh = deserializeAddress(addr).pubKeyHash;
    const current = decodeAllowlist(await findAllowlist(provider, dep));
    if (current.includes(pkh)) return log("Already on the allow-list.");
    log("Allow-list: proposing and applying (2 transactions, ~1-2 min)…");
    await setAllowlist({
      builder,
      provider,
      wallet: wallet as never,
      networkId: 0,
      confirm: async (h: string) => {
        for (let i = 0; i < 60; i++) {
          try { if ((await provider.fetchUTxOs(h)).length > 0) return; } catch { /* not yet */ }
          await new Promise((r) => setTimeout(r, 5_000));
        }
        throw new Error(`tx ${h} not confirmed`);
      },
    }, dep, [...current, pkh]);
    log(`Allow-list: ${addr.slice(0, 20)}… added.`);
    await refreshKyc();
  } catch (e) {
    log(`Allow-list: ✗ ${e instanceof Error ? e.message : String(e)}`);
  }
});

$("refresh").addEventListener("click", () => { refresh(); refreshKyc(); });
refreshKyc();
refresh();
