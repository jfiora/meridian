// How a company gets to publish an offer: apply → review → call → decision.
// Only an approved company sees the offer form.
//
// There is no hosted database behind the web app, so on this test version the
// application is kept in this browser and the reviewer's side (#/admin) runs on
// it too. This is a product gate: the contracts themselves don't check it.
import { esc } from "./format";

type Stage = "review" | "call" | "approved" | "declined";
type Application = {
  stage: Stage; at: number; company: string; industry: string; city: string; founded: string; website: string;
  sales: number; debt: number; payments: string; goal: number; purpose: string; collateral: string;
  contact: string; role: string; email: string; slot: string;
};

const KEY = "meridian-application";
const SHARE = 0.12;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const dollars = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

let memory: Application | null = null; // used when storage is blocked
function read(): Application | null {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? "null") as Application | null;
    return value && ["review", "call", "approved", "declined"].includes(value.stage) ? value : memory;
  } catch {
    return memory;
  }
}
function write(value: Application | null) {
  memory = value;
  try {
    if (value) localStorage.setItem(KEY, JSON.stringify(value));
    else localStorage.removeItem(KEY);
  } catch { /* Kept in memory for this visit. */ }
  render();
}

export const canPublish = () => read()?.stage === "approved";

/** Call times on the next five working days, in the visitor's time zone. */
function callSlots(now = new Date()): string[] {
  const out: string[] = [];
  const day = new Date(now);
  while (out.length < 15) {
    day.setDate(day.getDate() + 1);
    if (day.getDay() === 0 || day.getDay() === 6) continue;
    const label = day.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
    for (const time of ["10:00 AM", "2:00 PM", "5:00 PM"]) out.push(`${label}, ${time}`);
  }
  return out;
}

const STEPS: { title: string; waiting: string }[] = [
  { title: "Application", waiting: "Received." },
  { title: "Review", waiting: "We check sales records, debts and who owns the company." },
  { title: "Call", waiting: "30 minutes with the owner, on video." },
  { title: "Decision", waiting: "If approved, you set the terms and publish your offer." },
];
const REACHED: Record<Stage, number> = { review: 1, call: 2, approved: 4, declined: 3 };
const HEADLINE: Record<Stage, (a: Application) => [string, string]> = {
  review: a => ["Your application is under review", `You asked for ${dollars(a.goal)}. Next, we review the information you sent.`],
  call: a => ["Your call is next", `${a.slot}, your local time. Have your last 12 months of sales, your tax registration and an ID at hand.`],
  approved: () => ["You’re approved", "Set the terms below and publish your offer. Investors will see it right away."],
  declined: () => ["We can’t approve this application", "The company doesn’t meet the requirements today. You can apply again when its situation changes."],
};

function render() {
  const a = read();
  $("apply-section").hidden = !!a;
  $("application-status").hidden = !a;
  $("create-section").hidden = a?.stage !== "approved";
  if (a) {
    const [title, detail] = HEADLINE[a.stage](a);
    $("application-title").textContent = title;
    $("application-detail").textContent = detail;
    $("application-steps").innerHTML = STEPS.map((step, i) =>
      `<li${i < REACHED[a.stage] ? " data-done" : ""}><strong>${step.title}</strong><span class="muted">${step.waiting}</span></li>`).join("");
    $("application-reset").textContent = a.stage === "declined" ? "Apply again" : "Withdraw application";
  }
  $("review-list").innerHTML = a ? reviewCard(a) : `<p class="muted">No applications in this browser.</p>`;
}

const row = (label: string, value: string) => `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`;
function reviewCard(a: Application) {
  const next = a.stage === "review" ? `<button type="button" data-review="call">Pass review, go to call</button>`
    : a.stage === "call" ? `<button type="button" data-review="approved">Approve after the call</button>` : "";
  const state = { review: "Under review", call: "Call scheduled", approved: "Approved", declined: "Declined" }[a.stage];
  return `<div class="review-head"><h3>${esc(a.company)}</h3><span class="badge">${state}</span></div>
    <dl class="list">${row("Business", `${a.industry} · ${a.city}`)}${row("Selling since", a.founded)}${a.website ? row("Website", a.website) : ""}
      ${row("Monthly sales", dollars(a.sales))}${row("Current debts", dollars(a.debt))}${row("Gets paid by", a.payments)}${row("Asks for", dollars(a.goal))}
      ${row("Time to pay back, at 12% of sales", `${monthsToRepay(a.goal, a.sales)} months`)}${row("Collateral", a.collateral || "None offered")}
      ${row("Contact", `${a.contact}, ${a.role}`)}${row("Email", a.email)}${row("Call", a.slot)}</dl>
    <p>${esc(a.purpose)}</p>
    ${next ? `<div class="actions">${next}<button type="button" class="button-secondary" data-review="declined">Decline</button></div>` : ""}`;
}

const monthsToRepay = (goal: number, sales: number) => Math.ceil(goal * 1.1 / (sales * SHARE));

function estimate() {
  const goal = Number($<HTMLInputElement>("a-goal").value), sales = Number($<HTMLInputElement>("a-sales").value);
  const ready = goal > 0 && sales > 0;
  const months = ready ? monthsToRepay(goal, sales) : 0;
  $("apply-months").textContent = ready ? `${months} month${months === 1 ? "" : "s"}` : "—";
  $("apply-hint").textContent = !ready ? "Enter your monthly sales and the amount you need."
    : months > 18 ? "That is long for your sales. A smaller amount is easier to approve."
    : `Paying ${dollars(goal * 1.1)} in total, with 12% of your sales each month.`;
}

/** The approved company's data goes into the offer form, so nobody types it twice. */
function prefill(a: Application) {
  const set = (id: string, value: string) => { $<HTMLInputElement>(id).value = value; };
  set("c-name", a.company);
  set("c-sector", `${a.industry} · ${a.city}`.slice(0, 60));
  set("c-revenue", dollars(a.sales * 12));
  set("c-desc", a.purpose);
  set("goal", String(a.goal));
  $("create-form").dispatchEvent(new Event("input"));
}

export function setupApplication() {
  const form = $<HTMLFormElement>("apply-form");
  $("a-slot").innerHTML = `<option value="">Choose a time</option>` + callSlots().map(s => `<option>${s}</option>`).join("");
  form.addEventListener("input", estimate);
  form.addEventListener("submit", event => {
    event.preventDefault(); // the browser has already checked every field
    const value = (id: string) => $<HTMLInputElement>(id).value.trim();
    write({
      stage: "review", at: Date.now(), company: value("a-company"), industry: value("a-industry"), city: value("a-city"),
      founded: value("a-founded"), website: value("a-website"), sales: Number(value("a-sales")), debt: Number(value("a-debt")),
      payments: value("a-payments"), goal: Number(value("a-goal")), purpose: value("a-purpose"), collateral: value("a-collateral"),
      contact: value("a-contact"), role: value("a-role"), email: value("a-email"), slot: value("a-slot"),
    });
    window.scrollTo(0, 0);
    $("application-title").focus({ preventScroll: true });
  });
  $("application-reset").addEventListener("click", () => write(null));
  $("review-list").addEventListener("click", event => {
    const stage = (event.target as HTMLElement).closest<HTMLElement>("[data-review]")?.dataset.review as Stage | undefined;
    const a = read();
    if (!stage || !a) return;
    write({ ...a, stage });
    if (stage === "approved") prefill(a);
  });
  window.addEventListener("storage", event => { if (event.key === KEY) render(); });
  const a = read();
  if (a?.stage === "approved") prefill(a);
  estimate();
  render();
}
