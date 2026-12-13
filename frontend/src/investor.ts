import { setLoading } from "./components/operation-feedback";
import type { NotePresentation } from "./presentation";
import { animateFigure, animateMotion, captureLayout } from "./motion";

type NoteProgress = { label: string; current: bigint; target: bigint };

type Position = {
  noteId: string;
  title: string;
  units: bigint;
  issueCost: bigint;
  claimable: bigint;
  status: string;
  cardFront: string;
  cap: bigint;
  progress: NoteProgress;
};

const amount = new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 });
export const formatAsset = (value: bigint) => {
  const whole = value / 1_000_000n;
  const fraction = value % 1_000_000n;
  return amount.format(whole) + (fraction ? "." + String(fraction).padStart(6, "0").replace(/0+$/, "") : "");
};

const element = (id: string) => document.getElementById(id)!;

function progressMeter({ label, current, target }: NoteProgress) {
  const group = document.createElement("div");
  group.className = "investor-progress";
  const caption = document.createElement("span");
  caption.textContent = `${label} · ${formatAsset(current)} of ${formatAsset(target)} tUSDCx`;
  const meter = document.createElement("progress");
  meter.max = 100;
  meter.value = target > 0n ? Number((current > target ? target : current) * 10_000n / target) / 100 : 0;
  meter.setAttribute("aria-label", label);
  group.append(caption, meter);
  return group;
}

export function renderPositions(connected: boolean, positions?: readonly Position[], animate = true,
  openCompanyDetails?: (noteId: string, source: HTMLButtonElement) => void) {
  const list = element("portfolio-positions");
  const move = captureLayout(Array.from(list.querySelectorAll<HTMLElement>("[data-position]")), card => card.dataset.position!);
  const focus = document.activeElement?.closest<HTMLElement>("[data-position]")?.dataset.position;
  const restoreCompanyFocus = document.activeElement?.hasAttribute("data-company-details");
  list.replaceChildren();
  for (const [id, metric] of [
    ["portfolio-cost", positions?.reduce((sum, position) => sum + position.issueCost, 0n)],
    ["portfolio-claimable", positions?.reduce((sum, position) => sum + position.claimable, 0n)],
    ["portfolio-cap", positions?.reduce((sum, position) => sum + position.cap, 0n)],
    ["wallet-invested", positions?.reduce((sum, position) => sum + position.issueCost, 0n)],
    ["wallet-claimable", positions?.reduce((sum, position) => sum + position.claimable, 0n)],
  ] as const) animateFigure(element(id), connected ? metric : undefined, value => formatAsset(value) + " tUSDCx", animate);

  if (!positions?.length) {
    list.textContent = !connected ? "Connect a wallet to see your positions."
      : positions ? "You have no open positions." : "Positions could not be loaded.";
    return;
  }
  for (const position of positions) {
    const card = document.createElement("article");
    card.className = "note-card";
    card.dataset.position = position.noteId;
    const faces = document.createElement("div");
    faces.className = "note-faces";
    // The same escaped card face produced for Explore.
    faces.innerHTML = position.cardFront;
    const link = document.createElement("a");
    link.href = "#notes-title";
    link.textContent = "View note and actions";
    link.addEventListener("click", () => {
      const filter = document.querySelector<HTMLSelectElement>("#note-filter")!;
      filter.value = "all";
      filter.dispatchEvent(new Event("change"));
      requestAnimationFrame(() => {
        const note = document.getElementById(`note-${position.noteId}`);
        note?.scrollIntoView({ block: "nearest" });
        note?.querySelector<HTMLButtonElement>(".note-flip-toggle, [data-view-note]")?.focus({ preventScroll: true });
      });
    });
    const actions = document.createElement("div");
    actions.className = "note-details note-card-controls";
    actions.append(link);
    const companyDetails = document.createElement("button");
    companyDetails.type = "button";
    companyDetails.className = "button-secondary";
    companyDetails.textContent = "Company details";
    companyDetails.setAttribute("aria-haspopup", "dialog");
    companyDetails.dataset.companyDetails = "";
    companyDetails.addEventListener("click", () => openCompanyDetails?.(position.noteId, companyDetails));
    actions.append(companyDetails);
    card.append(faces, actions);
    list.append(card);
    if (focus === position.noteId) (restoreCompanyFocus ? companyDetails : link).focus({ preventScroll: true });
  }
  move(Array.from(list.querySelectorAll<HTMLElement>("[data-position]")));
}

type PurchaseQuote = {
  title: string; image?: string; unitPrice: bigint; remaining: bigint; stable?: bigint; ada?: bigint; unavailable?: string;
  initial: string; maxRepayment: (amount: bigint) => bigint; confirm: (units: bigint) => void;
};

export function makeInvestmentReview() {
  const dialog = element("invest-dialog") as HTMLDialogElement;
  const form = element("invest-review") as HTMLFormElement;
  const input = element("invest-quantity") as HTMLInputElement;
  const consent = element("invest-consent") as HTMLInputElement;
  const submit = element("invest-submit") as HTMLButtonElement;
  let quote: PurchaseQuote | undefined;
  let stage: "quantity" | "review" | "status" = "quantity";
  let pressedPreset: HTMLButtonElement | undefined;
  const focusHeading = () => {
    dialog.scrollTop = 0;
    element("invest-title").focus({ preventScroll: true });
  };

  const stable = (value: bigint) => formatAsset(value) + " tUSDCx";
  function update() {
    if (!quote) return;
    const value = input.value.trim();
    const units = /^\d{1,24}$/.test(value) ? BigInt(value) : 0n;
    const cost = units * quote.unitPrice;
    const error = quote.unavailable ?? (quote.unitPrice <= 0n ? "This offer has no valid unit price."
      : units < 1n ? "Enter a positive whole number of tickets."
      : units > quote.remaining ? "There are not enough tickets remaining."
      : quote.stable !== undefined && cost > quote.stable ? "Insufficient tUSDCx for this purchase."
      : (quote.ada ?? 0n) <= 0n ? "Add test ADA to cover fees and the new position output." : "");
    const validation = element("invest-validation");
    if (validation.textContent !== error) validation.textContent = error;
    input.setAttribute("aria-invalid", String(Boolean(error)));
    const presets = Array.from(element("invest-presets").querySelectorAll<HTMLButtonElement>("button"));
    const selection = pressedPreset ?? presets.find(preset => !preset.disabled && units === BigInt(preset.value));
    for (const preset of presets) preset.setAttribute("aria-pressed", String(preset === selection));
    element("invest-total").textContent = units > 0n ? stable(cost) : "—";
    renderTerms(element("invest-terms"), [
      ["Unit price", stable(quote.unitPrice)], ["Tickets", String(units)],
      ["Tickets remaining", String(quote.remaining)],
      ["You could get back up to", stable(quote.maxRepayment(cost))],
      ["Network balance", quote.ada === undefined ? "—" : formatAsset(quote.ada) + " test ADA"],
    ]);
    submit.disabled = Boolean(error) || (stage === "review" && !consent.checked);
    return error ? undefined : units;
  }
  function showStep(next: "quantity" | "review") {
    stage = next;
    element("invest-step").textContent = next === "quantity" ? "Step 1 of 2" : "Step 2 of 2";
    element("invest-title").textContent = next === "quantity" ? "Choose tickets" : "Check and confirm";
    element("invest-quantity-panel").hidden = next !== "quantity";
    element("invest-acknowledgement").hidden = next !== "review";
    element("invest-back").hidden = next !== "review";
    submit.textContent = next === "quantity" ? "Review Investment" : "Continue to Wallet";
    input.required = next === "quantity";
    consent.required = next === "review";
    update();
  }
  element("invest-cancel").addEventListener("click", () => dialog.close());
  element("invest-done").addEventListener("click", () => dialog.close());
  element("invest-back").addEventListener("click", () => {
    showStep("quantity");
    focusHeading();
  });
  input.addEventListener("input", () => {
    pressedPreset = undefined;
    update();
  });
  consent.addEventListener("change", update);
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!quote || stage === "status") return;
    const units = update();
    if (units === undefined) {
      if (stage === "quantity") input.focus();
      return;
    }
    if (stage === "quantity") {
      showStep("review");
      focusHeading();
      return;
    }
    if (!consent.checked) return;
    const confirm = quote.confirm;
    stage = "status";
    element("invest-quote").hidden = true;
    element("invest-photo").hidden = true;
    element("invest-footer").hidden = true;
    element("invest-receipt").hidden = false;
    element("invest-step").textContent = "Preprod transaction";
    element("invest-title").textContent = "Investment status";
    setLoading("invest-status", true);
    element("invest-status").textContent = "Preparing your Preprod transaction…";
    focusHeading();
    confirm(units);
  });
  return (next: PurchaseQuote) => {
    if (dialog.open) return;
    quote = next;
    pressedPreset = undefined;
    form.reset();
    input.value = next.initial || "1";
    const byBalance = next.stable === undefined ? next.remaining : next.unitPrice > 0n ? next.stable / next.unitPrice : 0n;
    const max = byBalance < next.remaining ? byBalance : next.remaining;
    element("invest-issuer").textContent = "You’re investing in " + next.title;
    element("invest-available").textContent = next.stable === undefined ? "Wallet balance unavailable" : "Available to invest: " + stable(next.stable);
    const photo = element("invest-photo") as HTMLImageElement;
    photo.hidden = !next.image;
    photo.onerror = () => { photo.hidden = true; };
    if (next.image) photo.src = next.image;
    else photo.removeAttribute("src");
    const presets = element("invest-presets");
    presets.replaceChildren();
    for (const [label, value] of [["1", 1n], ["5", 5n], ["10", 10n], ["Max", max]] as const) {
      const button = document.createElement("button");
      button.className = "button-secondary";
      button.type = "button";
      button.textContent = label;
      button.value = String(value);
      button.disabled = value <= 0n || value > max;
      button.addEventListener("click", () => {
        pressedPreset = button;
        input.value = String(value);
        update();
      });
      presets.append(button);
    }
    for (const id of ["invest-explorer", "invest-done", "invest-receipt"]) element(id).hidden = true;
    element("invest-quote").hidden = false;
    element("invest-footer").hidden = false;
    showStep("quantity");
    dialog.showModal();
    focusHeading();
    animateMotion(dialog, [{ opacity: .75, translate: "0 8px" }, { opacity: 1, translate: "0 0" }], "modal");
  };
}

type Terms = ReadonlyArray<readonly [string, string]>;

function renderTerms(list: HTMLElement, terms: Terms) {
  list.replaceChildren();
  for (const [label, value] of terms) {
    const row = document.createElement("div");
    const term = document.createElement("dt");
    const definition = document.createElement("dd");
    term.textContent = label;
    definition.textContent = value;
    row.append(term, definition);
    list.append(row);
  }
}

function renderSales(profile: NotePresentation["sales"], readOnly: boolean) {
  const section = element("note-dialog-sales");
  section.replaceChildren();
  const sales = profile.value;
  const title = document.createElement("h3");
  title.className = "financial-label";
  title.textContent = "Monthly revenue";
  const status = document.createElement("p");
  status.className = "muted";
  section.append(title, status);
  status.textContent = sales?.length
    ? profile.source === "mock" ? "Illustrative revenue from the local demo."
      : "Issuer profile data. Past revenue does not guarantee future payments."
    : "No monthly revenue has been reported for this note.";
  if (!sales?.length) return;
  const chart = document.createElement("ul");
  const readout = document.createElement("p");
  readout.className = "muted";
  readout.setAttribute("role", "status");
  readout.textContent = "Select a month to see its revenue.";
  chart.className = "note-sales-chart";
  const highest = Math.max(1, ...sales.map(point => point.value));
  const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
  for (const point of sales) {
    const column = document.createElement("li");
    const bar = document.createElement("span");
    bar.className = "note-sales-bar";
    bar.style.setProperty("--sales-height", `${point.value / highest * 100}%`);
    const label = document.createElement("span");
    label.textContent = point.month;
    const amount = document.createElement("span");
    amount.className = "note-sales-value";
    amount.textContent = dollars.format(point.value * 1000);
    if (readOnly) {
      column.className = "note-sales-static";
      column.append(bar, label, amount);
      chart.append(column);
      continue;
    }
    const control = document.createElement("button");
    control.type = "button";
    control.className = "note-sales-point";
    control.setAttribute("aria-label", `${point.month} · ${amount.textContent}`);
    const show = () => { readout.textContent = control.getAttribute("aria-label"); };
    control.addEventListener("click", show);
    control.addEventListener("focus", show);
    control.addEventListener("pointerenter", show);
    control.append(bar, label, amount);
    column.append(control);
    chart.append(column);
  }
  section.append(chart);
  if (!readOnly) section.append(readout);
}

export function showNoteDetails(title: string, profile: NotePresentation, terms: Terms, progress: NoteProgress, source: HTMLElement, repayment: (amount: bigint) => bigint, { readOnly, invest }: { readOnly: boolean; invest?: () => void }) {
  element("note-dialog-title").textContent = title;
  const noteId = terms.find(([label]) => label === "Note ID")?.[1];
  element("note-detail-reference").textContent = noteId ? `Note ${noteId.slice(0, 12)}…` : "Note details";
  const city = element("note-detail-city");
  city.textContent = profile.city.value ?? "";
  city.hidden = !profile.city.value;
  const summary = element("note-dialog-description");
  const description = profile.description;
  summary.textContent = description.value
    ? description.value + (description.source === "mock" ? " (Illustrative profile)" : "")
    : "";
  summary.hidden = !description.value;
  element("note-detail-purpose").textContent = profile.purpose.value ?? "No itemized use of funds has been reported for this note.";
  element("note-detail-team").textContent = profile.team.value ?? "No management profile has been reported for this note.";
  element("note-detail-sample").hidden = !Object.values(profile).some(field => field.source === "mock");
  renderSales(profile.sales, readOnly);
  element("note-dialog-progress").replaceChildren(progressMeter(progress));
  const badge = source.closest(".note-card")?.querySelector(".note-company .badge");
  const status = element("note-detail-status");
  status.className = badge?.className ?? "badge";
  status.textContent = badge?.textContent ?? terms.find(([label]) => label === "Status")?.[1] ?? "";
  const format = (value: bigint) => formatAsset(value) + " tUSDCx";
  const reference = 1_000_000_000n;
  element("note-detail-repayment").textContent = format(repayment(reference));
  element("note-detail-current").textContent = format(progress.current);
  element("note-detail-target").textContent = "of " + format(progress.target);
  const estimate = element("note-detail-estimate");
  const options = Array.from(element("note-detail-amounts").querySelectorAll<HTMLButtonElement>("button"));
  element("note-detail-amounts").hidden = readOnly;
  const setEstimate = (option: HTMLButtonElement) => {
    for (const other of options) other.setAttribute("aria-pressed", String(other === option));
    const principal = BigInt(option.value) * 1_000_000n;
    const cap = repayment(principal);
    estimate.textContent = format(cap);
    const invested = element("note-estimate-invested") as HTMLMeterElement;
    const maximum = element("note-estimate-cap") as HTMLMeterElement;
    invested.max = maximum.max = Number(cap > principal ? cap : principal);
    invested.value = Number(principal);
    maximum.value = Number(cap);
  };
  for (const option of options) option.onclick = readOnly ? null : () => setEstimate(option);
  setEstimate(options.find(option => option.value === "1000")!);
  (element("note-detail-terms") as HTMLDetailsElement).open = false;
  renderTerms(element("note-dialog-terms"), terms.filter(([label]) => label !== "Note ID" && label !== "Vault"));
  renderTerms(element("note-dialog-chain"), terms.filter(([label]) => label === "Note ID" || label === "Vault"));
  const dialog = document.querySelector<HTMLDialogElement>("#note-dialog")!;
  element("note-invest-footer").hidden = !invest;
  element("note-invest").onclick = invest ? () => { dialog.close(); invest(); } : null;
  const origin = source.getBoundingClientRect();
  dialog.showModal();
  dialog.scrollTop = 0;
  element("note-detail-reference").focus({ preventScroll: true });
  const destination = dialog.getBoundingClientRect();
  const x = Math.max(-18, Math.min(18, (origin.left + origin.width / 2 - destination.left - destination.width / 2) * .14));
  const y = Math.max(-18, Math.min(18, (origin.top + origin.height / 2 - destination.top - destination.height / 2) * .14));
  animateMotion(dialog, [{ opacity: .76, translate: `${x}px ${y}px`, scale: ".985" }, { opacity: 1, translate: "0 0", scale: "1" }], "modal");
}
