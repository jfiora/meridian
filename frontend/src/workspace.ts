// Navigation between screens, the offer form's summary and the visit's activity.
import { money } from "./format";

export type Route = { view: string; noteId?: string };
const VIEWS = ["invest", "portfolio", "activity", "wallet", "companies", "company", "admin"];
// Links shared before the redesign.
const LEGACY: Record<string, string> = { "portfolio-title": "portfolio", "activity-title": "activity", "wallet-view-title": "wallet" };
const TITLES: Record<string, string> = { portfolio: "Portfolio", activity: "Activity", wallet: "Wallet", companies: "For companies", company: "Company account", admin: "Administration" };

export function currentRoute(): Route {
  const hash = location.hash.slice(1);
  const note = /^\/note\/([0-9a-f]{8,56})$/.exec(hash);
  if (note) return { view: "note", noteId: note[1] };
  const name = LEGACY[hash] ?? hash.replace(/^\//, "").split("?")[0];
  return { view: VIEWS.includes(name) ? name : "invest" };
}

export const setTitle = (title?: string) => { document.title = title ? `${title} · Meridian` : "Meridian: fund growing businesses, get paid from their sales"; };

export function setupWorkspace(issueFeeBps: bigint, onRoute: (route: Route) => void) {
  const main = document.getElementById("main-content")!;
  document.querySelector(".skip-link")!.addEventListener("click", event => {
    event.preventDefault();
    main.focus({ preventScroll: true });
    main.scrollIntoView({ block: "start" });
  });

  const show = () => {
    const route = currentRoute();
    document.querySelectorAll<HTMLElement>("[data-view]").forEach(view => { view.hidden = view.dataset.view !== route.view; });
    document.querySelectorAll<HTMLElement>("[data-nav]").forEach(link => {
      if (link.dataset.nav === (route.view === "note" ? "invest" : route.view)) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
    document.body.dataset.route = route.view;
    setTitle(TITLES[route.view]);
    onRoute(route);
    return route;
  };
  window.addEventListener("hashchange", () => {
    const { view } = show();
    window.scrollTo(0, 0);
    document.querySelector<HTMLElement>(`[data-view="${view}"] h1`)?.focus({ preventScroll: true });
  });

  const fields = ["price", "goal", "cap", "reserve"].map(id => document.getElementById(id) as HTMLInputElement);
  const outputs = ["gross", "reserve", "fee", "net", "cap"].map(id => document.getElementById("raise-" + id)!);
  const bps = 10_000n;
  const update = () => {
    const [price, goal, cap, reserve] = fields.map(field => Number(field.value));
    const units = goal / price; // whole units only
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
    const amounts = [gross, withheld, closingFee, gross - withheld - closingFee, gross * capBps / bps];
    outputs.forEach((output, index) => { output.textContent = amounts[index] < 0n ? "—" : money(amounts[index]); });
  };
  document.getElementById("create-form")!.addEventListener("input", update);
  update();
  show();
}

const LABELS: Record<string, string> = {
  "Mint tUSDCx": "Add test dollars", Buy: "Investment", Claim: "Collected payment", Refund: "Refund", "Create note": "New offer",
  "Close funding": "Close the raise", "Deposit revenue": "Payment to investors", "Pull reserve": "Release reserve",
};
export const operationName = (label: string) => LABELS[label] ?? label;

const STATES: [RegExp, string][] = [
  [/^submitted /, "Waiting for confirmation"], [/^confirmed /, "Confirmed"], [/^rejected /, "You declined it"], [/^expired /, "Expired"],
  [/^(failed|✗ )/, "Failed"], [/^delivery unknown/, "Checking"], [/^awaiting wallet signature/, "Approve it in your wallet"],
  [/^(signed|submitting) /, "Sending"],
];

/** One line per transaction: later states of the same one replace the earlier. */
export function appendActivity(message: string, time: Date, amount?: string) {
  const match = /^([^:]+): (.*)$/.exec(message);
  const state = match && STATES.find(([pattern]) => pattern.test(match[2]))?.[1];
  const hash = /transaction\/([a-f0-9]{64})\b/i.exec(message)?.[1];
  if (!match || !state || !hash) return; // the technical log keeps everything
  const timeline = document.getElementById("activity-timeline")!;
  document.getElementById("session-activity")!.hidden = false;
  timeline.querySelector(`[data-transaction="${hash}"]`)?.remove();
  const row = document.createElement("li");
  row.className = "row";
  row.dataset.transaction = hash;
  const what = document.createElement("div");
  const name = document.createElement("strong");
  name.textContent = operationName(match[1]);
  const detail = document.createElement("span");
  detail.className = "muted";
  detail.textContent = `${state} · ${time.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
  what.append(name, detail);
  const value = document.createElement("span");
  value.className = "row-amount";
  value.textContent = amount?.replace(/^([\d,.]+) tUSDCx$/, "$$$1") ?? "";
  const link = document.createElement("a");
  link.href = `https://preprod.cardanoscan.io/transaction/${hash}`;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = "Receipt";
  link.hidden = /^(rejected|awaiting|signed|submitting)/.test(match[2]);
  row.append(what, value, link);
  timeline.prepend(row);
}
