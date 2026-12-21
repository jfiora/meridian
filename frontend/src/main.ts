import { provider, configured, diagnostic } from "./services/preprod";
import { log, purchaseFeedback, setLoading } from "./components/operation-feedback";
import { renderWalletStatus, walletState } from "./state/wallet";
import { clearPending, readPending, submitOnce, type PendingTransaction, type TransactionState } from "./submission";
import { COMPANIES } from "./content/companies";
import { money } from "./format";
import { loadHistory, type HistoryEvent } from "./services/history";
// Minimal Meridian UI: connect a CIP-30 wallet, mint test tUSDCx, create a
// note, buy, close, deposit revenue, claim, pull the reserve. Every action uses
// the same builders as the off-chain library and the e2e test.

import { formatAsset, makeInvestmentReview } from "./investor";
import { renderInvest, renderInvestError } from "./views/invest";
import { renderNote, updateEstimate, type Investor } from "./views/note";
import { isOpen, notePath, type Note } from "./views/note-model";
import { badge, historyRows, paint } from "./views/parts";
import { renderPortfolio } from "./views/portfolio";
import { canPublish, setupApplication } from "./application";
import { openCompany, setupCompany } from "./company";
import { currentRoute, setTitle, setupWorkspace } from "./workspace";
import deploymentJson from "../../off-chain/deployment.preprod.json?raw";
import {
  BrowserWallet,
  buyParts113,
  capOf,
  claimParts113,
  closePositionParts113,
  ctx113,
  type Ctx113,
  closeFundingParts,
  closeVaultParts,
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
  meridianAddress,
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
} from "../../off-chain/src/browser.ts";

type PartEntry = ReturnType<typeof buyParts113>;

const { dep } = parseDeployment(deploymentJson);
const reviewInvestment = makeInvestmentReview();

const builder = new TxBuilder({ network: "preprod", provider });

const $ = (id: string) => document.getElementById(id)!;
const USD = 1_000_000n; // 6 decimals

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
  const connected = walletState.connection === "connected";
  $("me").textContent = message;
  $("wallet-session-actions").hidden = !wallet;
  $("wallet-assets").hidden = !wallet;
  $("preprod-tools").hidden = !wallet;
  $("wallet-receive").hidden = !connected;
  $("wallet-address").textContent = connected ? me.address : "";
  $("wallet-copy-status").textContent = "";
  for (const option of walletButtons) option.button.hidden = option.id === connectedWalletId;
}

async function checkProvider() {
  $("provider-status").textContent = "Connecting to Cardano Preprod";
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
    $("provider-status").textContent = "Connected to Cardano Preprod";
  } catch (error) {
    $("provider-status").textContent = "Cardano Preprod is not responding.";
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

const walletButtons = installed.map(({ id, name: raw }) => {
  const name = raw.charAt(0).toUpperCase() + raw.slice(1);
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
      renderWalletSession(`${name} is connected.`);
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
else {
  $("me").textContent = "No Cardano wallet was found in this browser. Install one, set it to the Preprod test network and reload this page.";
  walletOptions.innerHTML = '<a class="button" href="https://www.lace.io" target="_blank" rel="noopener noreferrer">Get Lace</a><a class="button button-secondary" href="https://eternl.io" target="_blank" rel="noopener noreferrer">Get Eternl</a>';
}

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
  $("wallet-stable").textContent = $("wallet-ada").textContent = "—";
  $("kyc").textContent = "Connect a wallet first.";
  $("kyc-self").hidden = true;
  walletState.connection = "disconnected";
  renderWalletSession("Disconnected. Choose a wallet to connect again.");
  render();
  void refreshWorkspace();
});
$("wallet-copy").addEventListener("click", async () => {
  const address = me.address;
  if (!address) return;
  try {
    await navigator.clipboard.writeText(address);
    if (me.address === address && (walletState.connection === "connected")) {
      $("wallet-copy-status").textContent = "Address copied.";
    }
  } catch {
    if (me.address === address) $("wallet-copy-status").textContent = "Select the address above to copy it.";
  }
});

// Keep the lock across note-list replacement and wallet confirmation prompts.
function updateActionButtons() {
  renderWalletStatus($("wallet-header-status"), me.address);
  $("step-connect").toggleAttribute("data-done", walletState.connection === "connected");
  $("step-verify").toggleAttribute("data-done", walletState.eligibility === "authorized");
  const busy = connectingWallet || operationPending || refreshing;
  setLoading("wallet-header-status", connectingWallet);
  setLoading("me", connectingWallet);
  const blocked = transactionStorageBlocked || !wallet || !(walletState.connection === "connected") || !walletState.providerAvailable || busy || operationSubmitted || Boolean(submittedTx);
  document.querySelectorAll<HTMLButtonElement>("#mint, #create, #kyc-add, #kyc-self, button[data-action], #invest-review button[type=submit]")
    .forEach(button => {
      button.disabled = blocked || (!(walletState.eligibility === "authorized") && button.matches("#invest-submit"));
    });
  document.querySelectorAll<HTMLButtonElement>("[data-retry]").forEach(button => { button.disabled = busy; });
  if (wallet) $("create-status").textContent = blocked ? "Waiting for your wallet or an earlier transaction." : "Your wallet will show the network fee before you approve. Fees on later payments are not included.";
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

$("create-form").addEventListener("submit", event => {
  event.preventDefault();
  if (!canPublish()) return; // only approved companies publish offers
  const form = event.currentTarget as HTMLFormElement;
  const invalid = Array.from(form.querySelectorAll<HTMLInputElement>("input, textarea")).find(field =>
    !field.validity.valid || (field.inputMode === "decimal" || field.inputMode === "numeric") && !(Number(field.value) > 0) && field.id !== "collateral" && field.id !== "reserve");
  form.querySelectorAll("[aria-invalid]").forEach(field => field.removeAttribute("aria-invalid"));
  if (invalid) {
    invalid.setAttribute("aria-invalid", "true");
    invalid.focus();
    $("create-status").textContent = "Complete the highlighted field.";
    return;
  }
  const DAY = 86_400_000;
  const num = (id: string) => Number(($(id) as HTMLInputElement).value);
  if (!Number.isSafeInteger(num("goal") / num("price"))) {
    $("goal").setAttribute("aria-invalid", "true");
    $("goal").focus();
    $("create-status").textContent = "The amount to raise must be a multiple of the minimum investment.";
    return;
  }
  send("Create note", async () => {
    // Any UTxO of the wallet works as the one-shot seed; prefer a pure-ADA one.
    const utxos = await wallet!.getUtxos();
    const seed = utxos.find((u) => u.output.amount.length === 1) ?? utxos[0];
    if (!seed) throw new Error("The wallet has no UTxOs on preprod.");
    const now = Date.now();
    return createNoteParts({
      dep, refScripts: (await units113()).refScripts,
      seed,
      validFrom: slotStart(builder, now - 60_000),
      terms: {
        issuer: me.pkh,
        stablePolicy: testStablePolicy(),
        stableName: TEST_STABLE_NAME,
        unitPrice: BigInt(Math.round(num("price") * 1e6)),
        maxUnits: BigInt(num("goal") / num("price")),
        capBps: BigInt(Math.round(num("cap") * 10_000)),
        reserveBps: BigInt(Math.round(num("reserve") * 100)),
        maturity: now + Math.round(num("maturity") * DAY),
        // Default can be declared a month after the repayment date, sooner on short test notes.
        recovery: now + Math.round((num("maturity") + Math.min(30, num("maturity"))) * DAY),
        fundingDeadline: now + Math.round(num("window") * DAY),
      },
      ...(num("collateral") > 0
        ? { collateral: { [testStablePolicy() + TEST_STABLE_NAME]: BigInt(Math.round(num("collateral") * 1e6)) }, pledger: me.address }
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
          dep, refScripts: (await units113()).refScripts, vaultUtxo: v.utxo, vault: v.datum, settings: dep.settings,
          settingsUtxo: await findSettings(provider, dep), treasuryUtxo: await findTreasury(provider, dep),
          validFrom: slotStart(builder, Date.now() - 60_000),
        });
      });
    case "deposit":
      return send("Deposit revenue", async () => {
        const amount = BigInt(Math.round(Number(input ?? "0") * 1e6));
        const v = await vaultOf(noteId);
        return depositParts({
          dep, refScripts: (await units113()).refScripts, vaultUtxo: v.utxo, vault: v.datum, amount, settings: dep.settings,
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
          dep, refScripts: (await units113()).refScripts, pledgeUtxo: pledge, vaultUtxo: v.utxo, settingsUtxo: await findSettings(provider, dep),
          validFrom: slotStart(builder, Date.now() - 60_000),
        });
      });
    case "closePosition": {
      let closeAmount: string | undefined;
      return send("Close position", async () => {
        const v = await vaultOf(noteId);
        const [pos] = await holdingsOf(noteId, me.pkh);
        if (!pos) throw new Error("No position to close.");
        const built = closePositionParts113({
          ...(await units113()), vaultUtxo: v.utxo, vault: v.datum, holding: pos.utxo, position: pos.datum,
          ownerAddress: me.address, ...(await refs()),
        });
        closeAmount = built.payout > 0n ? formatAsset(built.payout) + " tUSDCx" : undefined;
        return built.parts;
      }, () => closeAmount);
    }
    case "closeVault":
      return send("Close the note", async () => {
        const v = await vaultOf(noteId);
        return closeVaultParts({
          dep, refScripts: (await units113()).refScripts, vaultUtxo: v.utxo, settingsUtxo: await findSettings(provider, dep),
          validFrom: slotStart(builder, Date.now() - 60_000),
        });
      });
    case "seize":
      return send("Seize collateral (default)", async () => {
        const v = await vaultOf(noteId);
        const [pledge] = await findPledges(provider, dep, noteId);
        if (!pledge) throw new Error("No collateral pledged.");
        return seizeParts({
          dep, refScripts: (await units113()).refScripts, pledgeUtxo: pledge, vaultUtxo: v.utxo, settingsUtxo: await findSettings(provider, dep),
          treasuryUtxo: await findTreasury(provider, dep), validFrom: slotStart(builder, Date.now() - 60_000),
        });
      });
    case "pull":
      return send("Pull reserve", async () => {
        const v = await vaultOf(noteId);
        const reserve = await findReserve(provider, dep, noteId);
        if (!reserve) throw new Error("No reserve left.");
        return pullReserveParts({ dep, refScripts: (await units113()).refScripts, vaultUtxo: v.utxo, vault: v.datum, vestingUtxo: reserve, settingsUtxo: await findSettings(provider, dep), validFrom: slotStart(builder, Date.now() - 60_000) }).parts;
      });
  }
}

// ---------------------------------------------------------------- notes

function collateralText(pledges: { output: { amount: { unit: string; quantity: string }[] } }[]) {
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
  const parts = [total > 0n ? money(total) : "", ...Array.from(named, ([n, q]) => `${q} × ${n}`)].filter(Boolean);
  return pledges.length ? parts.join(" + ") || "ADA only" : "None";
}

async function refreshWalletAssets() {
  const connected = wallet;
  if (!connected) return;
  $("wallet-assets").hidden = false;
  setLoading("wallet-stable", true);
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
    $("wallet-receive").hidden = false;
    const name = walletButtons.find(option => option.id === connectedWalletId)?.name ?? "Wallet";
    $("me").textContent = `${name} is connected.`;
    $("wallet-ada").textContent = `${(Number(balances.ada) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 })} ADA`;
    $("wallet-stable").textContent = money(balances.stable);
  } catch (error) {
    if (connected !== wallet) return;
    balances = undefined;
    walletState.connection = /wrong network|testnet payment address/i.test(diagnostic(error)) ? "wrong-network" : "invalidated";
    walletState.eligibility = "not-checked";
    $("wallet-receive").hidden = true;
    $("wallet-address").textContent = "";
    $("me").textContent = walletError(error, "Could not read wallet balances. Unlock your wallet and refresh.");
    console.warn("Wallet balances:", diagnostic(error));
    $("wallet-ada").textContent = $("wallet-stable").textContent = "Unavailable";
  } finally {
    setLoading("wallet-stable", false);
    updateActionButtons();
  }
}

let notes: Note[] | undefined;
let notesFailed = false;
const histories = new Map<string, HistoryEvent[] | "error">();
const stale = new Set<string>(); // shown as it is while a newer one is read

const investor = (): Investor => walletState.connection !== "connected" ? "disconnected"
  : walletState.eligibility === "unauthorized" ? "unverified" : "ready";

/** Draw the current screen from the last data read. */
function render() {
  const route = currentRoute();
  if (notesFailed && !notes) {
    renderInvestError();
    if (route.view === "note") paint("note-view", '<div class="empty"><h1 tabindex="-1">We couldn’t load this offer</h1><p class="muted">The Cardano test network didn’t respond.</p><button type="button" class="button-secondary" data-retry>Try again</button></div>');
  }
  if (notes) renderInvest(notes);
  if (notes || notesFailed || investor() === "disconnected") renderPortfolio(notes, investor());
  if (notes && route.view === "note") {
    const note = notes.find(({ id }) => id.startsWith(route.noteId!));
    renderNote(note, investor(), note && histories.get(note.id));
    if (note) {
      setTitle(note.name);
      if (!histories.has(note.id) || stale.has(note.id)) void readHistory([note]);
    }
  }
  if (notes && route.view === "activity") {
    const missing = notes.filter(({ id }) => !histories.has(id));
    const outdated = notes.filter(({ id }) => stale.has(id));
    if (missing.length || outdated.length) void readHistory([...missing, ...outdated]);
    if (!missing.length) {
      const events = notes.flatMap(({ id }) => { const history = histories.get(id); return Array.isArray(history) ? history : []; })
        .sort((a, b) => b.time - a.time).slice(0, 30);
      paint("protocol-activity", events.length ? historyRows(events, new Map(notes.map(({ id, name }) => [id, name])))
        : '<p class="muted">The transactions could not be loaded. <button type="button" class="link" data-retry>Try again</button></p>');
    }
  } else if (notesFailed) paint("protocol-activity", '<p class="muted">The transactions could not be loaded. <button type="button" class="link" data-retry>Try again</button></p>');
  const issued = notes?.filter(note => note.isIssuer) ?? [];
  $("issued-section").hidden = !issued.length;
  paint("issued", issued.map(note => `<p class="row"><a href="${notePath(note)}" data-name="${note.id}"></a><span class="muted">${money(note.raised)} raised</span>${badge(note.status)}</p>`).join(""));
  for (const note of issued) document.querySelector(`[data-name="${note.id}"]`)!.textContent = note.name;
  updateActionButtons();
}

const reading = new Set<string>();
async function readHistory(list: Note[]) {
  const pending = list.filter(({ id }) => !reading.has(id));
  if (!pending.length) return;
  await Promise.all(pending.map(async ({ id }) => {
    reading.add(id);
    stale.delete(id);
    try {
      histories.set(id, await loadHistory(provider, dep, id));
    } catch (error) {
      console.warn("Note history:", diagnostic(error));
      histories.set(id, "error");
    } finally {
      reading.delete(id);
    }
  }));
  render();
}

async function refresh() {
  try {
    await refreshWalletAssets();
    if (!walletState.providerAvailable) throw new Error("Preprod provider unavailable");
    const vaults = await listVaults(provider, dep);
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
    notes = await Promise.all(vaults.map(async ({ datum: v, utxo }): Promise<Note> => {
      const mine = walletState.connection === "connected" && me.pkh ? await holdingsOf(v.noteId, me.pkh, refreshFetcher) : [];
      const units = mine.reduce((sum, position) => sum + position.datum.units, 0n);
      const pledges = await findPledges(refreshFetcher, dep, v.noteId);
      const company = await fetchCompany(provider as never, dep, v.noteId);
      const { terms, stage, sold } = v;
      const invested = units * terms.unitPrice;
      const raised = stage.kind === "active" ? stage.raised : sold * terms.unitPrice;
      return {
        id: v.noteId,
        name: company?.name || `Note ${v.noteId.slice(0, 8)}`,
        sector: company?.sector ?? "",
        description: company?.description ?? "",
        revenue: company?.revenue ?? "",
        profile: COMPANIES[v.noteId],
        status: protocolNoteStatus(v),
        unitPrice: terms.unitPrice,
        unitsLeft: stage.kind === "funding" ? terms.maxUnits - sold : 0n,
        capBps: terms.capBps,
        reserveBps: terms.reserveBps,
        goal: terms.maxUnits * terms.unitPrice,
        raised,
        cap: capOf(terms, raised),
        paid: stage.kind === "active" ? stage.paid : 0n,
        fundingDeadline: terms.fundingDeadline,
        maturity: terms.maturity,
        recovery: terms.recovery,
        collateral: collateralText(pledges),
        pledged: pledges.length > 0,
        sold,
        vaultAddress: utxo.output.address,
        isIssuer: Boolean(me.pkh) && me.pkh === terms.issuer,
        units,
        invested,
        claimable: mine.reduce((sum, position) => sum + pendingPayout(position.datum, v), 0n),
        back: capOf(terms, invested),
      };
    }));
    notesFailed = false;
    histories.forEach((_, id) => stale.add(id)); // a note may have moved
  } catch (e) {
    notesFailed = true;
    if (walletState.providerAvailable) console.warn("Preprod notes:", diagnostic(e));
  } finally {
    $("offers").setAttribute("aria-busy", "false");
    render();
  }
}

function openPurchase(noteId: string) {
  const note = notes?.find(({ id }) => id === noteId);
  if (!note || !isOpen(note)) return;
  const typed = ($("estimate") as HTMLInputElement | null)?.value.replace(/[,\s]/g, "") ?? "";
  const unavailable = !wallet || walletState.connection !== "connected" || !balances ? "Connect your wallet again to continue."
    : walletState.eligibility !== "authorized" ? "Your wallet is not verified yet. Check it in Wallet."
    : !walletState.providerAvailable || transactionStorageBlocked || operationPending || operationSubmitted ||
      submittedTx || refreshing || connectingWallet ? "Wait for your earlier transaction to finish." : undefined;
  reviewInvestment({
    title: note.name, unitPrice: note.unitPrice, remaining: note.unitsLeft, stable: balances?.stable, ada: balances?.ada, unavailable,
    capBps: note.capBps, maturity: note.maturity, months: note.profile?.months,
    initial: /^\d{1,12}$/.test(typed) ? BigInt(typed) * USD : 0n,
    maxRepayment: amount => (amount * note.capBps) / 10_000n,
    confirm: units => { void act(noteId, "buy", String(units), { unitPrice: note.unitPrice, capBps: note.capBps, cost: units * note.unitPrice }); },
  });
}

document.addEventListener("click", event => {
  const button = (event.target as Element).closest<HTMLButtonElement>("button");
  if (!button) return;
  if (button.hasAttribute("data-retry")) void refreshWorkspace();
  else if (button.dataset.invest) openPurchase(button.dataset.invest);
  else if (button.dataset.action) {
    const { note, action, input } = button.dataset;
    const read = (id: string) => ($(`${id}-${note}`) as HTMLInputElement).value;
    void act(note!, action!, input === "t" ? `${read("tu")}|${read("ta")}` : input ? read(input) : undefined);
  }
});
document.addEventListener("input", event => {
  if ((event.target as Element).id === "estimate") updateEstimate(event.target as HTMLInputElement);
});
$("operation-dismiss").addEventListener("click", () => { document.querySelector<HTMLElement>(".operation-feedback")!.hidden = true; });
($("contract-link") as HTMLAnchorElement).href = `https://preprod.cardanoscan.io/address/${meridianAddress(dep)}`;

async function refreshKyc() {
  walletState.eligibility = "not-checked";
  if (!wallet || !(walletState.connection === "connected") || !walletState.providerAvailable) {
    $("kyc").textContent = wallet ? "We couldn’t check your wallet. Try again in a moment." : "Connect a wallet first.";
    $("kyc-self").hidden = true;
    return;
  }
  const account = me.pkh;
  walletState.eligibility = "checking";
  $("kyc").textContent = "Checking your wallet";
  setLoading("kyc", true);
  updateActionButtons();
  try {
    const investors = decodeAllowlist(await findAllowlist(provider, dep));
    if (account !== me.pkh) return;
    walletState.eligibility = investors.includes(account) ? "authorized" : "unauthorized";
    const verified = walletState.eligibility === "authorized";
    $("kyc").textContent = verified ? "Your wallet is verified. You can invest and receive notes."
      : "Only verified investors can hold notes. On this test version, verification is automatic and takes one or two minutes.";
    // Testnet: the hosted app plays the KYC provider (frontend/api/kyc.ts).
    $("kyc-self").hidden = verified;
    const startedAt = verified ? undefined : verificationStarted(account);
    if (startedAt) setTimeout(() => { void verifyWallet(startedAt); }); // resume after a reload
  } catch (e) {
    walletState.eligibility = "unavailable";
    $("kyc").textContent = "We couldn’t check your wallet. Try again in a moment.";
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

// Verification takes two transactions. The request can be cut short (a reload, a
// slow connection) or find the list busy while the wallet is still being added,
// so the on-chain list decides the result, not the response.
const KYC_WAIT = 5 * 60_000;
const KYC_RECORD = "meridian-verification";
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** When this wallet asked to be verified, if that could still be under way. */
function verificationStarted(pkh: string): number | undefined {
  try {
    const record = JSON.parse(localStorage.getItem(KYC_RECORD) ?? "null") as { pkh?: string; at?: number } | null;
    return record?.pkh === pkh && typeof record.at === "number" && Date.now() - record.at < KYC_WAIT ? record.at : undefined;
  } catch {
    return undefined;
  }
}

function rememberVerification(pkh?: string) {
  try {
    if (pkh) localStorage.setItem(KYC_RECORD, JSON.stringify({ pkh, at: Date.now() }));
    else localStorage.removeItem(KYC_RECORD);
  } catch { /* Without storage a reload just shows the button again. */ }
}

async function verifyWallet(startedAt?: number) {
  if (!beginOperation()) return;
  const { address, pkh } = me;
  log("Testnet KYC: verifying your wallet", "Verifying your wallet. You can keep browsing.");
  $("kyc").textContent = "Verifying your wallet. This takes one or two minutes.";
  $("kyc-self").hidden = true;
  setLoading("kyc", true);
  try {
    await assertCurrentWallet(wallet!);
    if (!startedAt) rememberVerification(pkh);
    const deadline = (startedAt ?? Date.now()) + KYC_WAIT;
    // After a reload, give the earlier request time to finish before asking again.
    let nextRequest = startedAt ? startedAt + 3 * 60_000 : 0;
    let asking = false;
    let verified = false;
    let refused: string | undefined;
    const ask = async () => {
      asking = true;
      try {
        const res = await fetch("/api/kyc", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ address }),
        });
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        if (res.ok) verified = true;
        else if (res.status === 400 || res.status === 503) refused = body.error ?? `HTTP ${res.status}`;
        else console.warn("Verification:", body.error ?? `HTTP ${res.status}`);
      } catch (error) {
        console.warn("Verification:", diagnostic(error));
      } finally {
        asking = false;
        nextRequest = Date.now() + 45_000;
      }
    };
    while (!verified) {
      if (me.pkh !== pkh) return;
      if (refused) throw new WalletStateError(refused);
      if (Date.now() > deadline) throw new WalletStateError("Verification is taking longer than usual. Wait a minute and try again.");
      if (!asking && Date.now() >= nextRequest) void ask();
      await pause(4_000);
      try {
        verified ||= decodeAllowlist(await findAllowlist(provider, dep)).includes(pkh);
      } catch { /* The next check may get through. */ }
    }
    log("Testnet KYC: verified", "Your wallet is verified. You can invest now.");
  } catch (e) {
    log(`Testnet KYC: ✗ ${diagnostic(e)}`, walletError(e, "We couldn’t verify your wallet. Try again in a minute."));
  } finally {
    rememberVerification();
    setLoading("kyc", false);
    endOperation();
    void refreshWorkspace(); // unlocks the actions without a manual refresh
  }
}

$("kyc-self").addEventListener("click", () => { void verifyWallet(); });

async function refreshWorkspace() {
  if (connectingWallet || operationPending || refreshing) return;
  refreshing = true;
  updateActionButtons();
  try {
    await checkProvider();
    if (walletState.providerAvailable) await checkSubmittedTransaction();
    await refresh();
    await refreshKyc();
    render();
    operationSubmitted = false;
  } finally {
    refreshing = false;
    updateActionButtons();
  }
}

setupCompany();
setupWorkspace(dep.settings.issueFeeBps, route => {
  render();
  if (route.view === "company") void openCompany();
});
setupApplication();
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
      render();
    }
  } finally {
    refreshing = false;
    updateActionButtons();
  }
}, 15_000);
