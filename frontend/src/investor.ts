// The investment dialog: amount, then a review with the risk, then the result.
import { setLoading } from "./components/operation-feedback";
import { date, esc, money, multiple } from "./format";
import { fact } from "./views/parts";

const amount = new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 });
export const formatAsset = (value: bigint) => {
  const whole = value / 1_000_000n;
  const fraction = value % 1_000_000n;
  return amount.format(whole) + (fraction ? "." + String(fraction).padStart(6, "0").replace(/0+$/, "") : "");
};

const element = (id: string) => document.getElementById(id)!;

type PurchaseQuote = {
  title: string; unitPrice: bigint; remaining: bigint; stable?: bigint; ada?: bigint; unavailable?: string;
  capBps: bigint; maturity: number; months?: number; initial: bigint;
  maxRepayment: (amount: bigint) => bigint; confirm: (units: bigint) => void;
};

/** Dollars as typed ("1,500") to base units, or nothing if it isn't a number. */
export function parseDollars(value: string): bigint | undefined {
  const clean = value.replace(/[,\s$]/g, "");
  const match = /^(\d{1,12})(?:\.(\d{1,6}))?$/.exec(clean);
  return match ? BigInt(match[1]) * 1_000_000n + BigInt((match[2] ?? "").padEnd(6, "0")) : undefined;
}

export function makeInvestmentReview() {
  const dialog = element("invest-dialog") as HTMLDialogElement;
  const form = element("invest-review") as HTMLFormElement;
  const input = element("invest-amount") as HTMLInputElement;
  const consent = element("invest-consent") as HTMLInputElement;
  const submit = element("invest-submit") as HTMLButtonElement;
  let quote: PurchaseQuote | undefined;
  let stage: "amount" | "review" | "status" = "amount";
  const focusHeading = () => {
    dialog.scrollTop = 0;
    element("invest-title").focus({ preventScroll: true });
  };

  function update() {
    if (!quote) return;
    const cost = parseDollars(input.value) ?? 0n;
    const { unitPrice } = quote;
    const units = unitPrice > 0n ? cost / unitPrice : 0n;
    const error = quote.unavailable ?? (unitPrice <= 0n ? "This offer has no valid price."
      : cost < unitPrice ? `The minimum is ${money(unitPrice)}.`
      : cost % unitPrice ? `Enter a multiple of ${money(unitPrice)}.`
      : units > quote.remaining ? `Only ${money(quote.remaining * unitPrice)} is still available.`
      : quote.stable !== undefined && cost > quote.stable ? "You don’t have enough test dollars. Add some in Wallet."
      : (quote.ada ?? 0n) <= 0n ? "You need some test ADA for network fees. Get it in Wallet." : "");
    const validation = element("invest-validation");
    if (validation.textContent !== error) validation.textContent = error;
    input.setAttribute("aria-invalid", String(Boolean(error)));
    element("invest-presets").querySelectorAll<HTMLButtonElement>("button").forEach(preset => {
      preset.setAttribute("aria-pressed", String(BigInt(preset.value) === cost));
    });
    element("invest-total").textContent = cost > 0n ? money(quote.maxRepayment(cost)) : "—";
    element("invest-terms").innerHTML = (stage === "review" ? fact("You invest", money(cost)) : "")
      + fact("Return", `Up to ${multiple(quote.capBps)}`)
      + (quote.months ? fact("Expected time", `About ${quote.months} months`) : "")
      + fact("Latest by", esc(date(quote.maturity)))
      + (stage === "review" ? fact("Network fee", "Shown by your wallet") : "");
    submit.disabled = Boolean(error) || (stage === "review" && !consent.checked);
    return error ? undefined : units;
  }
  function showStep(next: "amount" | "review") {
    stage = next;
    element("invest-step").textContent = next === "amount" ? "Step 1 of 2" : "Step 2 of 2";
    element("invest-title").textContent = next === "amount" ? `Invest in ${quote!.title}` : "Check and confirm";
    element("invest-quantity-panel").hidden = next !== "amount";
    element("invest-acknowledgement").hidden = next !== "review";
    element("invest-back").hidden = next !== "review";
    submit.textContent = next === "amount" ? "Review" : `Invest ${money(parseDollars(input.value) ?? 0n)}`;
    update();
  }
  element("invest-cancel").addEventListener("click", () => dialog.close());
  element("invest-done").addEventListener("click", () => dialog.close());
  element("invest-back").addEventListener("click", () => { showStep("amount"); focusHeading(); });
  input.addEventListener("input", update);
  consent.addEventListener("change", update);
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!quote || stage === "status") return;
    const units = update();
    if (units === undefined) {
      if (stage === "amount") input.focus();
      return;
    }
    if (stage === "amount") {
      showStep("review");
      focusHeading();
      return;
    }
    if (!consent.checked) return;
    stage = "status";
    element("invest-quote").hidden = true;
    element("invest-footer").hidden = true;
    element("invest-receipt").hidden = false;
    element("invest-step").textContent = quote.title;
    element("invest-title").textContent = "Your investment";
    setLoading("invest-status", true);
    element("invest-status").textContent = "Preparing the transaction";
    focusHeading();
    quote.confirm(units);
  });
  return (next: PurchaseQuote) => {
    if (dialog.open) return;
    quote = next;
    form.reset();
    const available = next.remaining * next.unitPrice;
    const most = next.stable === undefined || next.unitPrice <= 0n || next.stable > available ? available : next.stable - (next.stable % next.unitPrice);
    input.value = amount.format((next.initial < next.unitPrice ? next.unitPrice : next.initial) / 1_000_000n);
    element("invest-available").textContent = next.stable === undefined ? "" : `You have ${money(next.stable)} available`;
    const presets = [1n, 5n, 10n, 50n].map(units => units * next.unitPrice).filter(value => value <= most);
    element("invest-presets").innerHTML = [...presets.map(value => [money(value), value] as const), ...(most > 0n ? [["Max", most] as const] : [])]
      .map(([label, value]) => `<button type="button" class="button-secondary" value="${value}" aria-pressed="false">${label}</button>`).join("");
    element("invest-presets").querySelectorAll<HTMLButtonElement>("button").forEach(preset => {
      preset.addEventListener("click", () => { input.value = formatAsset(BigInt(preset.value)); update(); });
    });
    for (const id of ["invest-explorer", "invest-done", "invest-receipt"]) element(id).hidden = true;
    element("invest-quote").hidden = false;
    element("invest-footer").hidden = false;
    showStep("amount");
    dialog.showModal();
    input.focus();
    input.select();
  };
}
