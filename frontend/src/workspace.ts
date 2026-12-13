import { animateMotion, captureLayout, setupMotion } from "./motion";

type ActivityStatus = "Building" | "Awaiting signature" | "Signed" | "Submitting" | "Delivery unknown" | "Expired" | "Rejected" | "Pending" | "Submitted" | "Confirmed" | "Failed" | "Applied" | "Info";

const cents = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 6,
});

export function setupWorkspace(issueFeeBps: bigint) {
  document.querySelector(".skip-link")?.addEventListener("click", event => {
    const main = document.getElementById("main-content");
    if (!main) return;
    event.preventDefault();
    main.focus({ preventScroll: true });
    main.scrollIntoView({ block: "start" });
  });
  setupMotion();
  const walletMenu = document.querySelector<HTMLDetailsElement>(".wallet-menu")!;
  const walletToggle = document.getElementById("wallet-title")!;
  document.addEventListener("pointerdown", event => {
    if (walletMenu.open && event.target instanceof Node && !walletMenu.contains(event.target)) {
      walletMenu.open = false;
    }
  });
  walletMenu.addEventListener("keydown", event => {
    if (event.key === "Escape" && walletMenu.open) {
      event.preventDefault();
      walletMenu.open = false;
      walletToggle.focus();
    }
  });

  const dialog = document.querySelector<HTMLDialogElement>("#create-dialog")!;
  const opener = document.querySelector<HTMLButtonElement>("#open-create")!;
  const fields = ["price", "max", "cap", "reserve"].map(id => document.getElementById(id) as HTMLInputElement);
  const outputs = ["gross", "reserve", "fee", "net", "cap"].map(id => document.getElementById("raise-" + id)!);
  const bps = 10_000n;
  const update = () => {
    const [price, units, cap, reserve] = fields.map(field => Number(field.value));
    const rounded = [Math.round(price * 1e6), units, Math.round(cap * 10_000), Math.round(reserve * 100)];
    if (fields.some(field => !field.value.trim()) ||
        rounded.some(value => !Number.isSafeInteger(value) || value < 0) ||
        rounded[0] === 0 || units <= 0 || rounded[2] === 0 || rounded[3] > 10_000) {
      outputs.forEach(output => { output.textContent = "—"; });
      return;
    }
    const [unitPrice, maxUnits, capBps, reserveBps] = rounded.map(BigInt);
    const gross = unitPrice * maxUnits;
    const withheld = gross * reserveBps / bps;
    const closingFee = gross * issueFeeBps / (2n * bps);
    const net = gross - withheld - closingFee;
    const amounts = [gross, withheld, closingFee, net, gross * capBps / bps];
    outputs.forEach((output, index) => {
      const amount = amounts[index];
      output.textContent = amount < 0n ? "—" : cents.format(Number(amount) / 1e6);
    });
  };

  dialog.addEventListener("input", update);
  opener.addEventListener("click", () => {
    update();
    dialog.showModal();
    animateMotion(dialog, [{ opacity: .75, translate: "0 8px" }, { opacity: 1, translate: "0 0" }], "modal");
  });
  document.getElementById("close-create")!.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => opener.focus());

  document.getElementById("portfolio-wallet")?.addEventListener("click", () => {
    location.hash = "wallet-view-title";
  });
  const walletControls = document.getElementById("wallet-controls")!;
  const walletViewControls = document.getElementById("wallet-view-controls")!;
  document.getElementById("wallet-claim-positions")!.addEventListener("click", () => {
    walletMenu.open = false;
  });
  const views = [
    ["notes-title", "explore-view", "nav-explore"],
    ["portfolio-title", "portfolio-view", "nav-portfolio"],
    ["activity-title", "activity-view", "nav-activity"],
    ["wallet-view-title", "wallet-view", "nav-wallet"],
  ] as const;
  let previousView: string | undefined;
  const selectView = () => {
    const hash = location.hash.slice(1);
    const active = views.find(([title]) => title === hash) ?? views[0];
    for (const view of views) {
      document.getElementById(view[1])!.hidden = view !== active;
      const link = document.getElementById(view[2])!;
      if (view === active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    const walletView = active[1] === "wallet-view";
    const container = walletView ? walletViewControls : walletMenu;
    if (walletControls.parentElement !== container) container.append(walletControls);
    if (walletView) walletMenu.open = false;
    if (previousView && active[1] !== previousView) {
      animateMotion(document.getElementById(active[1])!, [{ opacity: .72 }, { opacity: 1 }], "nav");
    }
    previousView = active[1];
    return document.getElementById(hash || active[0]);
  };
  walletToggle.addEventListener("click", event => {
    if (walletControls.parentElement !== walletViewControls) return;
    event.preventDefault();
    document.getElementById("wallet-view-title")?.focus();
  });
  document.getElementById("activity-filters")!.addEventListener("click", event => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-category]");
    if (!button) return;
    button.parentElement!.querySelectorAll("button").forEach(option => {
      option.setAttribute("aria-pressed", String(button === option));
    });
    filterActivity();
  });
  selectView();
  window.addEventListener("hashchange", () => {
    const target = selectView();
    target?.scrollIntoView({ block: "start" });
    target?.focus({ preventScroll: true });
  });
}

function activityRows() {
  return Array.from(document.querySelectorAll<HTMLElement>("#activity-timeline > li"));
}

function activityLayoutKey(row: HTMLElement) {
  return row.dataset.key!;
}

function filterActivity(animate = true) {
  const category = document.querySelector<HTMLButtonElement>('#activity-filters [aria-pressed="true"]')?.dataset.category;
  const rows = activityRows();
  const move = animate ? captureLayout(rows, activityLayoutKey) : undefined;
  for (const row of rows) row.hidden = category !== "all" && row.dataset.category !== category;
  document.getElementById("activity-filter-empty")!.hidden = !rows.length || rows.some(row => !row.hidden);
  move?.(rows);
}

let activitySequence = 0;

export function appendActivity(message: string, date: Date, amount?: string) {
  const match = /^([^:]+): (.*)$/.exec(message);
  const label = match?.[1] ?? message;
  const detail = match?.[2] ?? "";
  let status: ActivityStatus = "Info";
  if (detail.startsWith("submitted ")) status = "Submitted";
  else if (detail.startsWith("confirmed ")) status = "Confirmed";
  else if (detail.startsWith("rejected ")) status = "Rejected";
  else if (detail.startsWith("expired ")) status = "Expired";
  else if (detail.startsWith("failed") || detail.startsWith("✗ ")) status = "Failed";
  else if (detail.startsWith("delivery unknown")) status = "Delivery unknown";
  else if (detail.startsWith("awaiting wallet signature")) status = "Awaiting signature";
  else if (detail.startsWith("signed ")) status = "Signed";
  else if (detail.startsWith("submitting ")) status = "Submitting";
  else if (detail.startsWith("building")) status = "Building";
  else if (detail.startsWith("pending ") || detail.startsWith("proposing and applying") || detail.startsWith("verifying your wallet")) status = "Pending";
  else if ((label === "Allow-list" && detail.endsWith(" added.")) ||
    (label === "Testnet KYC" && (detail === "verified." || detail === "already verified."))) status = "Applied";

  const row = document.createElement("li");
  row.className = "activity-entry";
  row.dataset.key = String(++activitySequence);
  row.dataset.status = status;
  row.dataset.operation = label;
  row.dataset.category = label === "Claim" || label === "Deposit revenue" ? "payouts"
    : label === "Buy" ? "invested"
    : label === "Mint tUSDCx" || label === "Connect wallet" ? "wallet" : "other";
  const icon = document.createElement("span");
  icon.className = "activity-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = status === "Failed" ? "!" : status === "Submitted" ? "↗" : "·";
  const operation = document.createElement("span");
  operation.className = "activity-operation";
  operation.textContent = amount ? `${label} · ${amount}` : label;
  const transaction = /https:\/\/preprod\.cardanoscan\.io\/transaction\/([a-f0-9]{64})\b/i.exec(detail);
  if (transaction) {
    row.dataset.transaction = transaction[1];
    const link = document.createElement("a");
    link.href = transaction[0];
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = `${transaction[1].slice(0, 8)}…${transaction[1].slice(-6)}`;
    link.setAttribute("aria-label", `View transaction ${transaction[1]} on Cardanoscan`);
    operation.append(link);
  }
  const time = document.createElement("time");
  time.dateTime = date.toISOString();
  time.textContent = date.toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
  const badge = document.createElement("span");
  badge.className = "badge activity-state";
  badge.textContent = status;
  row.append(icon, operation, time, badge);
  const timeline = document.getElementById("activity-timeline")!;
  const move = captureLayout(activityRows(), activityLayoutKey);
  if (status !== "Pending" && status !== "Info") {
    const entries = Array.from(timeline.querySelectorAll<HTMLElement>("li"));
    const pending = entries.find(entry => entry.dataset.status === "Pending" && entry.dataset.operation === label);
    const submitted = transaction && status !== "Submitted"
      ? entries.find(entry => entry.dataset.status === "Submitted" && entry.dataset.transaction === transaction[1])
      : undefined;
    pending?.remove();
    if (submitted) row.dataset.key = submitted.dataset.key;
    submitted?.remove();
  }
  timeline.prepend(row);
  filterActivity(false);
  document.querySelector(".activity-empty")?.setAttribute("hidden", "");
  move(activityRows());
}
