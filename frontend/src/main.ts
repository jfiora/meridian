import { env, provider, configured, diagnostic } from "./services/preprod";
import { log, purchaseFeedback, setLoading } from "./components/operation-feedback";
import { renderWalletStatus, walletState } from "./state/wallet";
import { bindCardFlips } from "./components/card-flip";
import { clearPending, readPending, submitOnce, type PendingTransaction, type TransactionState } from "./submission";
import { loadPresentationProfiles, resolvePresentation } from "./presentation";
import { animateFigure, animateMotion, captureLayout } from "./motion";
// Minimal Meridian UI: connect a CIP-30 wallet, mint test tUSDCx, create a
// note, buy, close, deposit revenue, claim, pull the reserve. Every action uses
// the same builders as the off-chain library and the e2e test.

import { formatAsset, makeInvestmentReview, renderPositions, showNoteDetails } from "./investor";
import { percent, renderOverview } from "./dashboard";
import { setupWorkspace } from "./workspace";
import deploymentJson from "../../off-chain/deployment.preprod.json?raw";
import {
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
  noteStatus as protocolNoteStatus,
  releaseParts,
  seizeParts,
  findReserve,
  findSettings,
  findTreasury,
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
setupWorkspace(dep.settings.issueFeeBps);
const reviewInvestment = makeInvestmentReview();

const builder = new TxBuilder({ network: "preprod", provider });

const $ = (id: string) => document.getElementById(id)!;
const USD = 1_000_000n; // 6 decimals
const usd = (n: bigint) => `$${(Number(n) / 1e6).toLocaleString("en-US")}`;

let wallet: BrowserWallet | undefined;
let me = { address: "", pkh: "" };

// ---------------------------------------------------------------- wallet

const installed = (BrowserWallet.getInstalledWallets?.() ?? []) as { id: string; name: string }[];
const walletOptions = $("wallets");
let connectedWalletId: string | undefined;
let connectingWallet = false;
let operationPending = false;
let operationSubmitted = false;
let refreshing = false;



let balances: { stable: bigint; ada: bigint } | undefined;
let submittedTx: PendingTransaction | undefined;
let transactionStorageBlocked = false;
const explorerUrl = (hash: string) => `https://preprod.cardanoscan.io/transaction/${hash}`;

function syncPending() {
  try {
    submittedTx = readPending(localStorage, sessionStorage);
    transactionStorageBlocked = false;
  } catch {
    transactionStorageBlocked = true;
  }
}
syncPending();
if (submittedTx) log(`${submittedTx.label}: ${submittedTx.state} ${explorerUrl(submittedTx.hash)}`,
  "A previous transaction remains unresolved. Meridian will check its hash before allowing another operation.");
else if (transactionStorageBlocked) log("Transactions: Browser storage is unavailable or the saved record is invalid.");

class WalletStateError extends Error {}

function walletError(error: unknown, fallback: string) {
  if (error instanceof WalletStateError) return error.message;
  const detail = diagnostic(error);
  if (/account.{0,20}chang|session.{0,20}expir|not enabled/i.test(detail)) {
    return "Your wallet session changed or expired. Disconnect and connect again.";
  }
  if (/reject|declin|cancel|refus|denied/i.test(detail)) {
    return "The wallet request was declined. Try again and approve it in the extension.";
  }
  if (/insufficient|no utxo|not enough/i.test(detail)) {
    return "Your wallet has insufficient funds. Check your tUSDCx and test ADA balances.";
  }
  if (/HTTP (404|429|5\d\d)|protocol parameters|failed to fetch/i.test(detail)) {
    return "Cardano Preprod is unavailable. Refresh and try again.";
  }
  return fallback;
}

async function readWalletAddress(connected: BrowserWallet) {
  if (await connected.getNetworkId() !== 0) {
    throw new WalletStateError("Wrong network. Switch your wallet to Cardano Preprod and reconnect.");
  }
  const address = await connected.getChangeAddress();
  if (!address.startsWith("addr_test1")) {
    throw new WalletStateError("The wallet did not return a testnet payment address. Switch to Preprod and reconnect.");
  }
  return address;
}

async function assertCurrentWallet(connected: BrowserWallet) {
  const address = await readWalletAddress(connected);
  if (connected !== wallet || address !== me.address) {
    throw new WalletStateError("The wallet account changed. Disconnect and connect the intended account.");
  }
}

function renderWalletSession(message: string) {
  $("me").textContent = message;
  $("wallet-session-actions").hidden = !wallet;
  $("wallet-assets").hidden = !wallet;
  $("preprod-tools").hidden = !wallet;
  $("wallet-receive").hidden = !(walletState.connection === "connected");
  $("wallet-address").textContent = (walletState.connection === "connected") ? me.address : "";
  $("wallet-session-address").textContent = $("wallet-address").textContent;
  $("wallet-copy-status").textContent = "";
  $("wallet-copy").removeAttribute("data-copied");
  for (const option of walletButtons) {
    option.button.textContent = option.id === connectedWalletId ? `${option.name} connected` : `Connect ${option.name}`;
  }
}

async function checkProvider() {
  $("provider-status").textContent = "Checking Cardano Preprod…";
  walletState.providerAvailable = false;
  $("provider-refresh").hidden = true;
  if (!configured) {
    $("provider-status").textContent = "Preprod provider not configured. Use a Preprod project ID or a configured hosted preview.";
    return;
  }
  setLoading("provider-status", true);
  try {
    const params = await provider.fetchProtocolParameters();
    if (!Number.isFinite(params.minFeeA) || !Number.isFinite(params.maxTxSize) || params.maxTxSize <= 0) {
      throw new Error("Invalid protocol parameters.");
    }
    walletState.providerAvailable = true;
    $("provider-status").textContent = "Cardano Preprod · provider available";
  } catch (error) {
    $("provider-status").textContent = "Preprod provider unavailable. Refresh to retry.";
    $("provider-refresh").hidden = false;
    console.warn("Preprod protocol parameters:", diagnostic(error));
  } finally {
    setLoading("provider-status", false);
  }
}

async function checkSubmittedTransaction(): Promise<boolean> {
  const transaction = submittedTx;
  if (!transaction) return false;
  try {
    const info = await provider.fetchTxInfo(transaction.hash);
    if (info.hash !== transaction.hash || !info.block ||
        typeof info.validContract !== "boolean") return false;
    clearPending(localStorage, sessionStorage, transaction.hash);
    syncPending();
    const status = info.validContract === false ? "failed on-chain" : "confirmed";
    log(`${transaction.label}: ${status} ${explorerUrl(transaction.hash)}`, undefined, transaction.amount);
    return true;
  } catch (error) {
    console.debug("Transaction not yet verified:", diagnostic(error));
    return false;
  }
}

const walletButtons = installed.map(({ id, name }) => {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.wallet = id;
  button.textContent = `Connect ${name}`;
  button.addEventListener("click", async () => {
    if (connectingWallet || operationPending || refreshing) return;
    connectingWallet = true;
    const previousConnection = walletState.connection;
    walletState.connection = "connecting";
    $("me").textContent = `Connecting to ${name}…`;
    updateActionButtons();
    try {
      const connected = await BrowserWallet.enable(id);
      const address = await readWalletAddress(connected);
      const pkh = deserializeAddress(address).pubKeyHash;
      wallet = connected;
      connectedWalletId = id;
      me = { address, pkh };
      balances = undefined;
      walletState.connection = "invalidated";
      walletState.eligibility = "not-checked";
      renderWalletSession(`${name} connected. Select Cardano Preprod in your extension.`);
      await refresh();
      await refreshKyc();
    } catch (error) {
      const message = walletError(error, "Could not connect. Unlock the wallet extension and try again.");
      walletState.connection = wallet && previousConnection === "connected" ? "connected"
        : /wrong network|testnet payment address/i.test(message) ? "wrong-network"
        : /declined/i.test(message) ? "rejected" : "invalidated";
      log(`Connect wallet: ✗ ${diagnostic(error)}`, message);
      renderWalletSession(wallet ? `${message} Your previous wallet is still connected.` : message);
    } finally {
      connectingWallet = false;
      updateActionButtons();
    }
  });
  return { id, name, button };
});
if (walletButtons.length) walletOptions.replaceChildren(...walletButtons.map(({ button }) => button));
else walletOptions.textContent = "No Cardano wallet detected. Open Meridian in a browser with Lace or Eternl enabled.";

$("provider-refresh").addEventListener("click", () => { void refreshWorkspace(); });
$("wallet-refresh").addEventListener("click", () => { void refreshWorkspace(); });
$("wallet-disconnect").addEventListener("click", () => {
  if (connectingWallet || operationPending || refreshing) return;
  wallet = undefined;
  connectedWalletId = undefined;
  me = { address: "", pkh: "" };
  balances = undefined;
  walletState.connection = "invalidated";
  walletState.eligibility = "not-checked";
  for (const id of ["wallet-available", "wallet-stable", "wallet-ada"]) {
    animateFigure($(id), undefined, formatAsset);
  }
  $("kyc").textContent = "Connect a wallet to see your status.";
  $("kyc-self").hidden = true;
  walletState.connection = "disconnected";
  renderWalletSession("Disconnected from Meridian.");
  renderPositions(false);
  void refreshWorkspace();
});
$("wallet-copy").addEventListener("click", async () => {
  const address = me.address;
  if (!address) return;
  $("wallet-copy").removeAttribute("data-copied");
  try {
    await navigator.clipboard.writeText(address);
    if (me.address === address && (walletState.connection === "connected")) {
      $("wallet-copy").setAttribute("data-copied", "");
      $("wallet-copy-status").textContent = "Address copied.";
    }
  } catch {
    if (me.address === address) $("wallet-copy-status").textContent = "Select the address above to copy it.";
  }
});

// Keep the lock across note-list replacement and wallet confirmation prompts.
function updateActionButtons() {
  renderWalletStatus($("wallet-header-status"), walletButtons.find(option => option.id === connectedWalletId)?.name, me.address);
  const busy = connectingWallet || operationPending || refreshing;
  document.querySelector(".masthead")?.toggleAttribute("data-wallet-connected", walletState.connection === "connected");
  setLoading("wallet-header-status", connectingWallet);
  setLoading("me", connectingWallet);
  const blocked = transactionStorageBlocked || !wallet || !(walletState.connection === "connected") || !walletState.providerAvailable || busy || operationSubmitted || Boolean(submittedTx);
  document.querySelectorAll<HTMLButtonElement>("#mint, #create, #kyc-add, #kyc-self, #notes button[data-action], #invest-review button[type=submit]")
    .forEach(button => {
      button.disabled = blocked || (!(walletState.eligibility === "authorized") && (button.dataset.action === "buy" || button.matches("#invest-submit")));
    });
  ($("refresh") as HTMLButtonElement).disabled = busy;
  ($("provider-refresh") as HTMLButtonElement).disabled = busy;
  for (const id of ["wallet-refresh", "wallet-disconnect", "wallet-copy"]) {
    ($(id) as HTMLButtonElement).disabled = !wallet || busy || (id === "wallet-copy" && !(walletState.connection === "connected"));
  }
  for (const option of walletButtons) {
    option.button.disabled = busy || option.id === connectedWalletId;
  }
}

function beginOperation() {
  syncPending();
  if (transactionStorageBlocked || !wallet || !(walletState.connection === "connected") || !walletState.providerAvailable || connectingWallet || operationPending || operationSubmitted || submittedTx || refreshing) return false;
  operationPending = true;
  updateActionButtons();
  return true;
}

function endOperation() {
  operationPending = false;
  updateActionButtons();
}

/** Use one explicit CIP-30 submitter. No HTTP submitter or fallback is invoked. */
async function send(label: string, parts: () => Promise<PartEntry> | PartEntry, amount?: string | (() => string | undefined)) {
  const connected = wallet;
  if (!connected || !beginOperation()) {
    if (label === "Buy") purchaseFeedback("Purchase unavailable. Check your wallet and any pending transaction.");
    return;
  }
  const progress: { state: TransactionState; hash?: string } = { state: "building" };
  try {
    if (!navigator.locks) throw new WalletStateError("Open Meridian in a browser that supports transaction locking.");
    await navigator.locks.request("meridian-preprod-submission", { ifAvailable: true }, async lock => {
      if (!lock) throw new WalletStateError("Another Meridian tab is preparing a transaction.");
      syncPending();
      if (transactionStorageBlocked || submittedTx) throw new WalletStateError("A previous transaction requires reconciliation.");
      await assertCurrentWallet(connected);
      if (typeof connected.walletInstance.submitTx !== "function") {
        throw new WalletStateError("This wallet cannot submit transactions through CIP-30.");
      }
      // CIP-30 network ID 0 also covers Preview. Verify an actual wallet input on Preprod.
      const inputs = await connected.getUtxos();
      if (!inputs.length || balances?.ada === 0n) throw new WalletStateError("No test ADA is available for fees.");
      const input = inputs[0];
      const known = await provider.fetchUTxOs(input.input.txHash);
      if (!known.some(utxo => utxo.input.txHash === input.input.txHash &&
          utxo.input.outputIndex === input.input.outputIndex && utxo.output.address === input.output.address)) {
        throw new WalletStateError("This wallet input was not found on Cardano Preprod. Verify the wallet network.");
      }
      log(`${label}: building`);
      const built = await builder.build(await parts(), { payer: connected as never });
      await assertCurrentWallet(connected);
      await submitOnce({
        built, label, storage: localStorage, session: sessionStorage,
        amount: typeof amount === "function" ? amount() : amount,
        beforeSubmit: () => assertCurrentWallet(connected),
        currentSlot: async () => {
          const slot = Number((await provider.fetchLatestBlock()).slot);
          if (!Number.isSafeInteger(slot) || slot < 0) throw new Error("Preprod tip slot is unavailable.");
          return slot;
        },
        submit: bytes => connected.submitTx(bytes),
        onState(next, txHash) {
          progress.state = next;
          progress.hash = txHash;
          syncPending();
          const message = next === "delivery unknown"
            ? "Delivery unknown. Meridian will check the original hash before allowing another transaction."
            : next === "awaiting wallet signature" ? "Approve or reject the transaction in your connected wallet." : undefined;
          log(`${label}: ${next} ${explorerUrl(txHash)}`, message,
            typeof amount === "function" ? amount() : amount);
        },
      });
    });
  } catch (error) {
    syncPending();
    const detail = diagnostic(error);
    const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
    const rejected = progress.state === "awaiting wallet signature" &&
      (code === 2 || code === "SIGN_DECLINED" || /reject|declin|cancel|refus|denied/i.test(detail));
    const status = submittedTx ? submittedTx.state : rejected ? "rejected" : "failed";
    log(`${label}: ${status}${progress.hash ? " " + explorerUrl(progress.hash) : ""} ${detail}`,
      submittedTx ? "The original transaction was saved and remains locked. Check its Cardanoscan receipt."
        : rejected ? "You rejected the wallet signature. Nothing was submitted."
        : walletError(error, `${label} could not be completed. Check Activity for details.`));
  } finally {
    endOperation();
  }
}

window.addEventListener("storage", () => { syncPending(); updateActionButtons(); });

// ---------------------------------------------------------------- actions

$("mint").addEventListener("click", () =>
  send("Mint tUSDCx", () => mintTestStableParts(me.address, 10_000n * USD), "10,000 tUSDCx"),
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
const holdingsOf = async (noteId: string, pkh: string, fetcher: Pick<typeof provider, "fetchAddressUTxOs"> = provider) => {
  const c = await units113();
  return findHoldings(fetcher, c.core, c.mod, noteId, pkh);
};

async function vaultOf(noteId: string) {
  const v = (await listVaults(provider, dep)).find((x) => x.datum.noteId === noteId);
  if (!v) throw new Error("Vault not found (refresh).");
  return v;
}

function act(noteId: string, action: string, input?: string, quote?: { unitPrice: bigint; capBps: bigint; cost: bigint }) {
  switch (action) {
    case "buy":
      if (!(walletState.eligibility === "authorized") || !quote || !input || !wallet) {
        purchaseFeedback("Purchase unavailable. Connect a verified Preprod wallet.");
        return;
      }
      return send("Buy", async () => {
        const units = BigInt(input);
        const [v, references, utxos] = await Promise.all([vaultOf(noteId), refs(), wallet!.getUtxos()]);
        const { terms } = v.datum;
        if (!decodeAllowlist(references.allowlistUtxo).includes(me.pkh)) {
          throw new WalletStateError("This wallet is no longer eligible. Refresh investor verification.");
        }
        if (protocolNoteStatus(v.datum) !== "funding" || units <= 0n || units > terms.maxUnits - v.datum.sold) {
          throw new WalletStateError("This offer is closed or the selected tickets are no longer available.");
        }
        if (terms.unitPrice <= 0n || terms.unitPrice !== quote.unitPrice || terms.capBps !== quote.capBps ||
            units * terms.unitPrice !== quote.cost) {
          throw new WalletStateError("The offer terms changed. Refresh and review the investment again.");
        }
        const stableUnit = terms.stablePolicy + terms.stableName;
        if (stableUnit !== testStablePolicy() + TEST_STABLE_NAME) {
          throw new WalletStateError("This offer uses an unsupported settlement asset.");
        }
        const assets = utxos.flatMap(utxo => utxo.output.amount);
        const total = (unit: string) => assets.filter(asset => asset.unit === unit)
          .reduce((sum, asset) => sum + BigInt(asset.quantity), 0n);
        if (total(stableUnit) < quote.cost) throw new WalletStateError("Your current wallet balance cannot cover this purchase.");
        if (total("lovelace") <= 0n) throw new WalletStateError("Add test ADA for network fees and the new position output.");
        // CIP-30 reports 0 for both Cardano testnets. Require an unspent wallet input on Preprod.
        const paymentInput = utxos.find(utxo => utxo.output.amount.some(asset => asset.unit === stableUnit && BigInt(asset.quantity) > 0n));
        if (!paymentInput) throw new WalletStateError("There is no tUSDCx input available to fund this purchase.");
        const preprodUtxos = await provider.fetchAddressUTxOs(paymentInput.output.address, stableUnit);
        const matches = new Set(preprodUtxos.map(utxo => `${utxo.input.txHash}#${utxo.input.outputIndex}`));
        if (!utxos.some(utxo => matches.has(`${utxo.input.txHash}#${utxo.input.outputIndex}`))) {
          throw new WalletStateError("No unspent input from this wallet was found on Preprod. Check Lace’s network and refresh.");
        }
        return buyParts113({
          ...(await units113()), vaultUtxo: v.utxo, vault: v.datum, units, owner: me.pkh, ...references,
        });
      }, formatAsset(quote.cost) + " tUSDCx");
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
        const amount = BigInt(Math.round(Number(input ?? "0") * 1e6));
        const v = await vaultOf(noteId);
        return depositParts({
          dep, vaultUtxo: v.utxo, vault: v.datum, amount, settings: dep.settings,
          settingsUtxo: await findSettings(provider, dep), treasuryUtxo: await findTreasury(provider, dep),
        });
      });
    case "claim": {
      let claimAmount: string | undefined;
      return send("Claim", async () => {
        const v = await vaultOf(noteId);
        const [pos] = (await holdingsOf(noteId, me.pkh)).filter((p) => pendingPayout(p.datum, v.datum) > 0n);
        if (!pos) throw new Error("Nothing to claim.");
        claimAmount = formatAsset(pendingPayout(pos.datum, v.datum)) + " tUSDCx";
        return claimParts113({
          ...(await units113()), vaultUtxo: v.utxo, vault: v.datum, holding: pos.utxo, position: pos.datum,
          ownerAddress: me.address, ...(await refs()),
        }).parts;
      }, () => claimAmount);
    }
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
          dep, pledgeUtxo: pledge, vaultUtxo: v.utxo, vault: v.datum, settingsUtxo: await findSettings(provider, dep),
          issuerAddress: me.address, validFrom: slotStart(builder, Date.now() - 60_000),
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

// ---------------------------------------------------------------- notes

function noteProgress(label: string, value: bigint, total: bigint) {
  if (total <= 0n) return "";
  const progress = percent(value, total);
  return `<div class="note-progress"><progress aria-label="${label}" max="100" value="${progress}"></progress><span class="motion-progress-track" aria-hidden="true"><i style="scale:${progress / 100} 1"></i></span><span>${progress}%</span></div>`;
}

const noteBadges: Record<ReturnType<typeof protocolNoteStatus>, { label: string; tone: string }> = {
  funding: { label: "Funding", tone: "funding" },
  refundable: { label: "Funding expired", tone: "expired" },
  repaying: { label: "Repaying", tone: "active" },
  repaid: { label: "Repaid", tone: "active" },
  late: { label: "Late", tone: "expired" },
  default: { label: "Default", tone: "expired" },
};

function noteBadge(status: ReturnType<typeof protocolNoteStatus>) {
  const { label, tone } = noteBadges[status];
  return `<span class="badge badge-${tone}">${label}</span>`;
}

function noteStatus(v: VaultDatum) {
  if (v.stage.kind === "funding") {
    return `<p class="financial-label">Funding</p>
      <p class="metric">${usd(v.sold * v.terms.unitPrice)} <span class="metric-target">of ${usd(v.terms.maxUnits * v.terms.unitPrice)}</span></p>
      ${noteProgress("Funding progress", v.sold, v.terms.maxUnits)}
      <p class="muted">${v.sold} of ${v.terms.maxUnits} units sold · ${Date.now() > v.terms.fundingDeadline ? "Funding closed" : `Closes ${new Date(v.terms.fundingDeadline).toLocaleString()}`}</p>`;
  }
  const cap = capOf(v.terms, v.stage.raised);
  return `<p class="financial-label">Repaid</p>
    <p class="metric">${usd(v.stage.paid)} <span class="metric-target">/ ${usd(cap)}</span></p>
    ${noteProgress("Repayment progress", v.stage.paid, cap)}
    <p class="note-raised"><span class="financial-label">Raised</span> <strong>${usd(v.stage.raised)}</strong></p>`;
}

function escapeText(value: string) {
  const element = document.createElement("span");
  element.textContent = value;
  return element.innerHTML;
}

function collateralText(pledges: { output: { amount: { unit: string; quantity: string }[] } }[], html = true) {
  const stable = testStablePolicy() + TEST_STABLE_NAME;
  const total = pledges.flatMap((p) => p.output.amount).filter((a) => a.unit === stable).reduce((s, a) => s + BigInt(a.quantity), 0n);
  // Other pledged assets (e.g. tokenized vehicles) by their readable token name.
  const named = new Map<string, bigint>();
  for (const a of pledges.flatMap((p) => p.output.amount)) {
    if (a.unit === stable || a.unit === "lovelace") continue;
    const hex = a.unit.slice(56);
    const name = /^([0-9a-f]{2})*$/.test(hex) && hex
      ? new TextDecoder().decode(Uint8Array.from(hex.match(/../g)!, (b) => parseInt(b, 16)))
      : "token";
    named.set(name, (named.get(name) ?? 0n) + BigInt(a.quantity));
  }
  const parts = [total > 0n ? usd(total) : "", ...Array.from(named, ([n, q]) => `${q} × ${html ? escapeText(n) : n}`)].filter(Boolean);
  return pledges.length ? `Collateral: ${parts.join(" + ") || "ADA only"}` : "No collateral";
}

async function refreshWalletAssets() {
  const connected = wallet;
  if (!connected) return;
  $("wallet-assets").hidden = false;
  setLoading("wallet-available", true);
  const stableUnit = testStablePolicy() + TEST_STABLE_NAME;
  try {
    const address = await readWalletAddress(connected);
    if (connected !== wallet) return;
    if (address !== me.address) {
      me = { address, pkh: deserializeAddress(address).pubKeyHash };
      walletState.eligibility = "not-checked";
      log("Wallet account changed. Checking the new account.");
    }
    const utxos = await connected.getUtxos();
    if (connected !== wallet) return;
    const assets = utxos.flatMap(utxo => utxo.output.amount);
    const balanceOf = (unit: string) => assets.filter(asset => asset.unit === unit)
      .reduce((sum, asset) => sum + BigInt(asset.quantity), 0n);
    balances = { stable: balanceOf(stableUnit), ada: balanceOf("lovelace") };
    walletState.connection = "connected";
    $("wallet-address").textContent = me.address;
    $("wallet-session-address").textContent = me.address;
    $("wallet-receive").hidden = false;
    const name = walletButtons.find(option => option.id === connectedWalletId)?.name ?? "Wallet";
    $("me").textContent = `${name} connected. Select Cardano Preprod in your extension.`;
    const animate = !submittedTx;
    animateFigure($("wallet-ada"), balances.ada, formatAsset, animate);
    animateFigure($("wallet-stable"), balances.stable, formatAsset, animate);
    animateFigure($("wallet-available"), balances.stable, value => formatAsset(value) + " tUSDCx", animate);
  } catch (error) {
    if (connected !== wallet) return;
    balances = undefined;
    walletState.connection = /wrong network|testnet payment address/i.test(diagnostic(error)) ? "wrong-network" : "invalidated";
    walletState.eligibility = "not-checked";
    $("wallet-receive").hidden = true;
    $("wallet-address").textContent = "";
    $("wallet-session-address").textContent = "";
    $("me").textContent = walletError(error, "Could not read wallet balances. Unlock your wallet and refresh.");
    console.warn("Wallet balances:", diagnostic(error));
    for (const id of ["wallet-available", "wallet-ada", "wallet-stable"]) {
      animateFigure($(id), undefined, formatAsset);
      $(id).textContent = "Unavailable";
    }
  } finally {
    setLoading("wallet-available", false);
    updateActionButtons();
  }
}

function filterNotes(animate = true) {
  const status = ($("note-filter") as HTMLSelectElement).value;
  $("mobile-note-filters").querySelectorAll<HTMLButtonElement>("button[data-note-filter]").forEach(button => {
    button.setAttribute("aria-pressed", String(button.dataset.noteFilter === status));
  });
  const cards = $("notes").querySelectorAll<HTMLElement>("[data-note-status]");
  const items = Array.from(cards);
  const move = animate ? captureLayout(items, card => card.id) : undefined;
  cards.forEach(card => {
    card.hidden = status === "closing"
      ? card.dataset.noteStatus !== "funding" || Number(card.dataset.fundingDeadline) > Date.now() + 10 * 86_400_000
      : status !== "all" && card.dataset.noteStatus !== status;
  });
  $("notes-filter-empty").hidden = !cards.length || items.some(card => !card.hidden);
  move?.(items);
}

$("note-filter").addEventListener("change", () => filterNotes());
$("mobile-note-filters").addEventListener("click", event => {
  const button = (event.target as Element).closest<HTMLButtonElement>("button[data-note-filter]");
  if (!button) return;
  const select = $("note-filter") as HTMLSelectElement;
  select.value = button.dataset.noteFilter!;
  select.dispatchEvent(new Event("change"));
});

async function refresh() {
  $("notes-filter-empty").hidden = true;
  setLoading("notes-title", true);
  setLoading("positions-title", Boolean(wallet));
  $("notes").setAttribute("aria-busy", "true");
  document.getElementById("financial-overview")?.setAttribute("aria-busy", "true");
  try {
    await refreshWalletAssets();
    if (!walletState.providerAvailable) throw new Error("Preprod provider unavailable");
    const vaults = await listVaults(provider, dep);
    const profiles = vaults.length ? await loadPresentationProfiles() : undefined;
    const issuerNames = new Map<string, Set<string>>();
    const addressReads = new Map<string, ReturnType<typeof provider.fetchAddressUTxOs>>();
    const refreshFetcher = {
      fetchAddressUTxOs(address: string, asset?: string) {
        const key = JSON.stringify([address, asset]);
        const pending = addressReads.get(key);
        if (pending) return pending;
        const next = provider.fetchAddressUTxOs(address, asset);
        addressReads.set(key, next);
        return next;
      },
    };
    const cards = await Promise.all(vaults.map(async ({ datum: v }) => {
      const mine = (walletState.connection === "connected") && me.pkh ? await holdingsOf(v.noteId, me.pkh, refreshFetcher) : [];
      const units = mine.reduce((s, p) => s + p.datum.units, 0n);
      const pending = mine.reduce((s, p) => s + pendingPayout(p.datum, v), 0n);
      const isIssuer = me.pkh === v.terms.issuer;
      const btn = (action: string, label: string, input?: string) =>
        `<button class="${action === "buy" || action === "claim" ? "" : "button-secondary"}" data-note="${v.noteId}" data-action="${action}"${input ? ` data-input="${input}"` : ""}>${label}</button>`;
      const status = protocolNoteStatus(v);
      const expired = status === "refundable";
      const actions = !me.pkh ? "" : v.stage.kind === "funding"
        ? expired
          ? `<p class="muted">Funding window closed without closing the raise.</p>${units > 0n ? btn("refund", `Refund ${usd(units * v.terms.unitPrice)}`) : ""}`
          : `<div class="action-fields">
              <label class="field">Units to buy<input id="u-${v.noteId}" value="1" inputmode="numeric" /></label>
              <div class="button-group workspace-filters" role="group" aria-label="Units to buy">
                ${[1n, 5n, 10n].filter(units => units <= v.terms.maxUnits - v.sold).map(units =>
                  `<button type="button" class="button-secondary" data-unit-preset="${units}">${units} ${units === 1n ? "unit" : "units"}</button>`).join("")}
              </div>
              <div class="button-group">${btn("buy", `Buy units (${usd(v.terms.unitPrice)} each)`, "u")}${isIssuer && v.sold > 0n ? btn("close", "Close funding") : ""}</div>
            </div>`
        : `<div class="action-fields">
            <label class="field">Revenue ($)<input id="d-${v.noteId}" value="1000" inputmode="decimal" /></label>
            <div class="button-group">${btn("deposit", "Deposit revenue ($)", "d")}${btn("pull", "Pull reserve")}${pending > 0n ? btn("claim", `Claim ${usd(pending)}`) : ""}</div>
          </div>`;
      const pledges = await findPledges(refreshFetcher, dep, v.noteId);
      const collateralButtons = pledges.length === 0 ? "" :
        (isIssuer && (status === "repaid" || status === "refundable") ? btn("release", "Release collateral") : "") +
        (status === "default" ? btn("seize", "Seize collateral → trustee") : "");
      const company = await fetchCompany(provider as never, dep, v.noteId);
      if (company?.name) {
        const names = issuerNames.get(v.terms.issuer) ?? new Set<string>();
        names.add(company.name);
        issuerNames.set(v.terms.issuer, names);
      }
      const profile = resolvePresentation(company, profiles?.application.get(v.noteId), profiles?.mock.get(v.noteId));
      const shortId = `${v.noteId.slice(0, 12)}…`;
      const subtitle = [profile.sector.value, profile.city.value, profile.revenue.value].filter(Boolean).join(" · ");
      const usesSample = [profile.name, profile.sector, profile.city, profile.description, profile.image].some(field => field.source === "mock");
      const who = `<h3>${escapeText(profile.name.value ?? shortId)}</h3>
        ${subtitle ? `<p class="muted">${escapeText(subtitle)}</p>` : ""}
        ${profile.description.value ? `<p class="note-description">${escapeText(profile.description.value)}</p>` : ""}
        ${profile.name.value ? `<code class="muted">${shortId}</code>` : ""}
        ${usesSample ? '<p class="financial-label">Illustrative profile</p>' : ""}`;
      const holdings = units > 0n
        ? `<div class="note-section">
            <h4>You hold <strong>${units} units</strong></h4>
            <details class="transfer-details">
              <summary>Transfer units</summary>
              <div class="action-fields">
                <label class="field">Units to transfer<input id="tu-${v.noteId}" value="1" inputmode="numeric" /></label>
                <label class="field field-grow">Recipient address<input id="ta-${v.noteId}" placeholder="addr_test1…" /></label>
                ${btn("transfer", "Transfer", "t")}
              </div>
            </details>
          </div>`
        : "";
      const hasActions = Boolean(holdings || actions || collateralButtons);
      const progress = v.stage.kind === "active"
        ? { label: "Note repayment", current: v.stage.paid, target: capOf(v.terms, v.stage.raised) }
        : { label: "Note funding", current: v.sold * v.terms.unitPrice, target: v.terms.maxUnits * v.terms.unitPrice };
      const cardFront = `<div class="note-front">
            <header class="note-company"><div>${who}${isIssuer ? '<p class="muted">You issued this note.</p>' : ""}</div>${noteBadge(status)}</header>
            <div class="note-status">${noteStatus(v)}
              ${units > 0n ? `<dl class="note-terms">
                <div><dt>Invested</dt><dd>${usd(units * v.terms.unitPrice)}</dd></div>
                <div><dt>Claimable</dt><dd class="${pending > 0n ? "claimable" : ""}">${usd(pending)}</dd></div>
              </dl>` : ""}
              <dl class="note-terms">
                <div><dt>Cap</dt><dd>${Number(v.terms.capBps) / 10_000}×</dd></div>
                <div><dt>Reserve</dt><dd>${Number(v.terms.reserveBps) / 100}%</dd></div>
              </dl>
              <p class="muted note-collateral">${collateralText(pledges)}</p>
            </div>
          </div>`;
      const position = { progress, noteId: v.noteId, title: profile.name.value ?? shortId, units,
        issueCost: units * v.terms.unitPrice, claimable: pending, cap: capOf(v.terms, units * v.terms.unitPrice),
        status: noteBadges[status].label, cardFront };
      const html = `<article class="note-card" id="note-${v.noteId}" data-note-status="${status}" data-funding-deadline="${v.terms.fundingDeadline}">
        <div class="note-faces">
          ${cardFront}
          <div class="note-back" id="note-actions-${v.noteId}" inert>
            <div class="note-action-panel">
              <div class="note-section">
                <h4>${escapeText(profile.name.value ?? shortId)}</h4>
                <p class="muted">${escapeText(profile.description.value ?? "Company details are unavailable.")}</p>
              </div>
              ${actions ? `<div class="note-section">${actions}</div>` : ""}
              ${collateralButtons ? `<div class="note-section button-group">${collateralButtons}</div>` : ""}
              ${holdings}
            </div>
          </div>
        </div>
        <div class="note-details note-card-controls">
          <button class="button-secondary" type="button" data-view-note="${v.noteId}" aria-haspopup="dialog">Note details</button>
          ${hasActions
            ? `<button class="note-flip-toggle" type="button" aria-expanded="false" aria-controls="note-actions-${v.noteId}">Holdings and actions</button>`
            : `<button class="button-secondary" type="button" data-view-note="${v.noteId}" data-company-details aria-haspopup="dialog">Company details</button>`}
        </div>
      </article>`;
      return { html, position, profile, collateral: collateralText(pledges, false) };
    }));
    const previousCards = Array.from($("notes").querySelectorAll<HTMLElement>(".note-card"));
    const move = captureLayout(previousCards, card => card.id);
    const previousProgress = new Map(previousCards.map(card => {
      const progress = card.querySelector<HTMLProgressElement>("progress");
      return [card.id, { label: progress?.getAttribute("aria-label"), value: progress?.value }];
    }));
    const previousFocus = document.activeElement?.closest<HTMLElement>(".note-card");
    const focusSelector = document.activeElement?.matches("[data-company-details]") ? "[data-company-details]"
      : document.activeElement?.matches("[data-view-note]") ? "[data-view-note]" : ".note-flip-toggle";
    if (vaults.length) {
      $("notes").innerHTML = `<div class="notes-list">${cards.map(({ html }) => html).join("")}</div>`;
    } else {
      $("notes").textContent = "No notes yet.";
    }
    for (const { position, profile } of cards) {
      if (!profile.image.value) continue;
      const image = document.createElement("img");
      image.className = "note-photo";
      image.alt = "";
      image.loading = "lazy";
      image.referrerPolicy = "no-referrer";
      image.addEventListener("error", () => { image.hidden = true; }, { once: true });
      image.src = profile.image.value;
      document.getElementById(`note-${position.noteId}`)?.querySelector(".note-front")?.prepend(image);
    }
    filterNotes(false);
    const nextCards = Array.from($("notes").querySelectorAll<HTMLElement>(".note-card"));
    move(nextCards);
    if (!submittedTx) for (const card of nextCards) {
      const previous = previousProgress.get(card.id);
      const progress = card.querySelector<HTMLProgressElement>("progress");
      const fill = card.querySelector<HTMLElement>(".motion-progress-track i");
      if (card.hidden || !progress || !fill || !previous || previous.value === undefined ||
          previous.label !== progress.getAttribute("aria-label") || previous.value === progress.value) continue;
      animateMotion(fill, [{ scale: `${previous.value / 100} 1` }, { scale: `${progress.value / 100} 1` }], "figure");
    }
    if (previousFocus) document.getElementById(previousFocus.id)?.querySelector<HTMLElement>(focusSelector)?.focus({ preventScroll: true });
    const noteData = new Map(vaults.map(({ datum, utxo }, index) => [datum.noteId, { datum, utxo, card: cards[index] }]));
    const openPurchase = (noteId: string, initial = "1") => {
      const note = noteData.get(noteId);
      if (!note) return;
      const unavailable = !wallet ? "Connect Lace on Cardano Preprod to continue."
        : !(walletState.connection === "connected") || !balances ? "Refresh your Preprod wallet balances to continue."
        : !(walletState.eligibility === "authorized") ? "Verify your wallet in Wallet to continue."
        : !walletState.providerAvailable || transactionStorageBlocked || operationPending || operationSubmitted ||
          submittedTx || refreshing || connectingWallet ? "Purchases are temporarily unavailable." : undefined;
      const { datum, card } = note;
      const { terms } = datum;
      if (protocolNoteStatus(datum) !== "funding" || terms.maxUnits <= datum.sold) return;
      reviewInvestment({
        title: card.profile.name.value ?? card.position.title,
        image: card.profile.image.value,
        unitPrice: terms.unitPrice,
        remaining: terms.maxUnits - datum.sold,
        stable: balances?.stable,
        ada: balances?.ada,
        unavailable,
        initial,
        maxRepayment: amount => capOf(terms, amount),
        confirm: units => { void act(noteId, "buy", String(units), {
          unitPrice: terms.unitPrice, capBps: terms.capBps, cost: units * terms.unitPrice,
        }); },
      });
    };
    const openDetails = (noteId: string, button: HTMLButtonElement, readOnly = false) => {
      const note = noteData.get(noteId);
      if (!note) return;
      const { datum, card: { position, profile, collateral } } = note;
      const { terms, sold, stage } = datum;
      const raised = stage.kind === "active" ? stage.raised : sold * terms.unitPrice;
      const target = stage.kind === "active" ? stage.raised : terms.maxUnits * terms.unitPrice;
      showNoteDetails(profile.name.value ?? position.title, profile, [
        ["Status", position.status],
        ["Units funded", `${sold} / ${terms.maxUnits}`],
        ["Price per unit", formatAsset(terms.unitPrice) + " tUSDCx"],
        ["Capital raised", formatAsset(raised) + " tUSDCx"],
        ["Repayment cap", formatAsset(capOf(terms, target)) + " tUSDCx"],
        ...(stage.kind === "active" ? [["Total note repayments", formatAsset(stage.paid) + " tUSDCx"] as const] : []),
        ["Reserve", `${Number(terms.reserveBps) / 100}%`],
        ["Collateral", collateral],
        ["Funding deadline", new Date(terms.fundingDeadline).toLocaleString()],
        ["Maturity", new Date(terms.maturity).toLocaleString()],
        ["Recovery", new Date(terms.recovery).toLocaleString()],
        ["Vault", note.utxo.output.address],
        ["Note ID", noteId],
      ], position.progress, button, amount => capOf(terms, amount), {
        readOnly, invest: !readOnly && protocolNoteStatus(datum) === "funding" && sold < terms.maxUnits
          ? () => openPurchase(noteId) : undefined,
      });
    };
    $("notes").querySelectorAll<HTMLButtonElement>("button[data-view-note]").forEach(button => {
      button.addEventListener("click", () => openDetails(button.dataset.viewNote!, button, button.hasAttribute("data-company-details")));
    });
    renderPositions(Boolean(wallet), (walletState.connection === "connected")
      ? cards.map(({ position }) => position).filter(position => position.units > 0n)
      : undefined, !submittedTx, (noteId, button) => openDetails(noteId, button, true));
    const names = new Map<string, string>();
    issuerNames.forEach((companies, issuer) => {
      if (companies.size === 1) names.set(issuer, companies.values().next().value!);
    });
    renderOverview(vaults.map(({ datum }) => datum), names);
    bindCardFlips($("notes"));
    $("notes").querySelectorAll<HTMLElement>(".note-card").forEach(card => {
      const unitsInput = card.querySelector<HTMLInputElement>('input[id^="u-"]');
      card.querySelectorAll<HTMLButtonElement>("[data-unit-preset]").forEach(button => {
        button.addEventListener("click", () => {
          if (!unitsInput) return;
          unitsInput.value = button.dataset.unitPreset!;
          unitsInput.setCustomValidity("");
        });
      });

    });
    $("notes").querySelectorAll("button[data-action]").forEach((b) => {
      const el = b as HTMLButtonElement;
      el.addEventListener("click", () => {
        const prefix = el.dataset.input;
        const read = (id: string) => ($(`${id}-${el.dataset.note}`) as HTMLInputElement).value;
        const value = prefix === "t" ? `${read("tu")}|${read("ta")}` : prefix ? read(prefix) : undefined;
        const noteId = el.dataset.note!;
        const operation = el.dataset.action!;
        if (operation !== "buy") {
          act(noteId, operation, value);
          return;
        }
        openPurchase(noteId, value);
      });
    });
  } catch (e) {
    $("notes").textContent = "Could not load Preprod notes. Refresh to retry.";
    if (walletState.providerAvailable) console.warn("Preprod notes:", diagnostic(e));
    renderOverview();
    renderPositions(Boolean(wallet));
  } finally {
    $("notes").setAttribute("aria-busy", "false");
    setLoading("notes-title", false);
    setLoading("positions-title", false);
    updateActionButtons();
  }
}

async function refreshKyc() {
  walletState.eligibility = "not-checked";
  if (!wallet || !(walletState.connection === "connected") || !walletState.providerAvailable) {
    $("kyc").textContent = wallet ? "Investor verification is unavailable. Refresh to retry." : "Connect a wallet to see your status.";
    $("kyc-self").hidden = true;
    return;
  }
  const account = me.pkh;
  walletState.eligibility = "checking";
  $("kyc").textContent = "Checking eligibility…";
  setLoading("kyc", true);
  updateActionButtons();
  try {
    const investors = decodeAllowlist(await findAllowlist(provider, dep));
    if (account !== me.pkh) return;
    walletState.eligibility = investors.includes(account) ? "authorized" : "unauthorized";
    $("kyc").textContent = !me.pkh
      ? `${investors.length} verified investors.`
      : (walletState.eligibility === "authorized")
        ? `✓ Verified investor (${investors.length} on the allow-list).`
        : `Not verified: you cannot buy notes yet (${investors.length} on the allow-list).`;
    // Testnet: the hosted app plays the KYC provider (frontend/api/kyc.ts).
    ($("kyc-self") as HTMLButtonElement).hidden = !me.pkh || (walletState.eligibility === "authorized") || !env.PROD;
  } catch (e) {
    walletState.eligibility = "unavailable";
    $("kyc").textContent = "Investor verification is unavailable. Try refreshing.";
    ($("kyc-self") as HTMLButtonElement).hidden = true;
    console.warn("Could not read the allow-list:", diagnostic(e));
  } finally {
    setLoading("kyc", false);
  }
}

$("kyc-add").addEventListener("click", async () => {
  if (!beginOperation()) return;
  const addr = ($("kyc-addr") as HTMLInputElement).value.trim();
  try {
    await assertCurrentWallet(wallet!);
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
    operationSubmitted = true;
    log(`Allow-list: ${addr.slice(0, 20)}… added.`);
    await refreshKyc();
  } catch (e) {
    log(`Allow-list: ✗ ${diagnostic(e)}`, walletError(e, "Could not update the allow-list. Check Activity for details."));
  } finally {
    endOperation();
  }
});

$("kyc-self").addEventListener("click", async () => {
  if (!beginOperation()) return;
  log("Testnet KYC: verifying your wallet (2 transactions, ~1-2 min)…");
  $("kyc").textContent = "Verifying… this takes a minute or two.";
  setLoading("kyc", true);
  try {
    await assertCurrentWallet(wallet!);
    const res = await fetch("/api/kyc", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address: me.address }),
    });
    const body = (await res.json().catch(() => ({}))) as { status?: string; error?: string };
    if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
    operationSubmitted = true;
    log(`Testnet KYC: ${body.status === "already-verified" ? "already verified" : "verified"}.`);
  } catch (e) {
    log(`Testnet KYC: ✗ ${diagnostic(e)}`, walletError(e, "Testnet verification is unavailable. Try again after refreshing."));
  } finally {
    await refreshKyc();
    setLoading("kyc", false);
    endOperation();
    void refreshWorkspace(); // unlocks the actions without a manual refresh
  }
});

async function refreshWorkspace() {
  if (connectingWallet || operationPending || refreshing) return;
  refreshing = true;
  updateActionButtons();
  try {
    await checkProvider();
    if (walletState.providerAvailable) await checkSubmittedTransaction();
    await refresh();
    await refreshKyc();
    operationSubmitted = false;
  } finally {
    refreshing = false;
    updateActionButtons();
  }
}

$("refresh").addEventListener("click", () => { void refreshWorkspace(); });
void refreshWorkspace();
window.addEventListener("focus", () => { if (wallet) void refreshWorkspace(); });

// Poll reads only. Refresh balances and positions after a verified chain result.
window.setInterval(async () => {
  if (document.hidden || !submittedTx || operationPending || connectingWallet || refreshing) return;
  refreshing = true;
  updateActionButtons();
  try {
    if (await checkSubmittedTransaction()) {
      await refresh();
      await refreshKyc();
    }
  } finally {
    refreshing = false;
    updateActionButtons();
  }
}, 15_000);
