// The company portal (#/company): sign-in with email and password, the state of
// the debt, sales at Mercado Pago and Stripe, and customers' payments. Data
// comes from the API in backend/; nothing here uses a wallet.
import { date, esc } from "./format";
import { fact, paint, txUrl } from "./views/parts";

type Standing = "setup" | "current" | "late" | "breach" | "repaid";
type PaymentStatus = "paid" | "pending" | "failed" | "refunded" | "disputed";
type Dashboard = {
  company: { name: string; sector: string; email: string; payerEmail: string; noteId: string | null };
  sample: boolean; simulated: boolean; standing: Standing;
  loan: {
    totalCents: number; paidCents: number; inTransitCents: number; remainingCents: number; shareBps: number; minimumCents: number;
    outstandingCents: number; overdue: number;
    installments: { period: string; salesCents: number | null; amountCents: number; paidCents: number; dueAt: number; state: "paid" | "partial" | "due" | "overdue" }[];
  };
  months: { period: string; usdCents: number | null; paidCents: number; byRail: { rail: string; currency: string; minor: number }[] }[];
  solvency: { averageSalesCents: number | null; coverage: number | null; monthsLeft: number | null; level: "healthy" | "tight" | "at-risk" | "unknown" };
  customers: {
    summary: { status: PaymentStatus; currency: string; count: number; minor: number }[];
    latest: { id: string; rail: string; at: number; status: PaymentStatus; currency: string; minor: number; refundedMinor: number; description: string }[];
  };
  charges: { id: number; at: number; rail: string; currency: string; minor: number; usdCents: number; creditedCents: number; state: string; simulated: boolean; cardanoTx: string | null }[];
  rails: { id: string; name: string; currency: string; available: boolean; connection: "none" | "connected" | "revoked"; syncedAt: number | null }[];
  subscription: { rail: string; status: string; currency: string; amountMinor: number; url: string | null } | null;
  terms: { version: string; items: string[]; acceptedAt: number | null; acceptedBy: string | null };
  events: { at: number; kind: string; detail: string }[];
};

// In development through a tunnel, the dev server forwards /company to the API (vite.config.ts).
const API: string | undefined = import.meta.env.VITE_COMPANY_API?.trim().replace(/\/$/, "")
  || (import.meta.env.DEV ? (location.hostname === "localhost" ? "http://localhost:8787" : location.origin) : undefined);
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
let data: Dashboard | null = null;
let notice = "";

class SignedOut extends Error {}
async function api<T>(path: string, body?: unknown): Promise<T> {
  if (!API) throw new Error("The company portal is not available on this deployment yet.");
  let r: Response;
  try {
    r = await fetch(`${API}/company${path}`, {
      credentials: "include", ...(body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new Error("We couldn’t reach Meridian. Check your connection and try again.");
  }
  const json = await r.json().catch(() => ({})) as { error?: string };
  if (r.status === 401 && path === "/dashboard") throw new SignedOut();
  if (!r.ok) throw new Error(json.error ?? "Something went wrong. Try again in a minute.");
  return json as T;
}

// ------------------------------------------------------------------ format

const NO_CENTS = ["CLP", "PYG", "JPY"];
const usd = (cents: number, exact = true) => `$${(cents / 100).toLocaleString("en-US", exact && cents % 100 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 })}`;
const local = (minor: number, currency: string) => currency === "USD" ? usd(minor)
  : `${esc(currency)} ${(minor / (NO_CENTS.includes(currency) ? 1 : 100)).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
const month = (period: string, style: "short" | "long" = "long") =>
  new Date(`${period}-15T12:00:00Z`).toLocaleDateString("en-US", { month: style, ...(style === "long" ? { year: "numeric" } : {}), timeZone: "UTC" });
const RAIL: Record<string, string> = { mercadopago: "Mercado Pago", stripe: "Stripe" };

// ----------------------------------------------------------------- screens

const STANDING: Record<Standing, [label: string, tone: string, text: string]> = {
  setup: ["Setup pending", "neutral", "Finish the steps below to start your monthly payments."],
  current: ["Up to date", "paying", "Your payments are up to date."],
  late: ["Payment overdue", "risk", "An installment was not collected. It is added to your next charge."],
  breach: ["In breach", "risk", "Your subscription or a connected account was stopped. The debt is unchanged and still due. Reconnect it below."],
  repaid: ["Repaid", "neutral", "You paid back everything. You can close your account whenever you want."],
};
const LEVEL = {
  healthy: ["Healthy", "paying", "Your share of sales is above the minimum payment."],
  tight: ["Tight", "raising", "Your share of sales is close to the minimum payment."],
  "at-risk": ["At risk", "risk", "Your sales don’t cover the payments, or one is overdue."],
  unknown: ["Not enough data", "neutral", "We need one full month of sales to work this out."],
} as const;
const tag = (label: string, tone: string) => `<span class="badge badge-${tone}">${label}</span>`;

/** Monthly bars for one measure, with its own scale. Values are in the tooltip and in the table. */
function bars(label: string, rows: { period: string; value: number | null }[]) {
  const top = Math.max(1, ...rows.map(r => r.value ?? 0));
  const peak = rows.findLastIndex(r => r.value === top);
  return `<figure class="company-chart"><figcaption>${label}</figcaption><div class="company-bars">${rows.map((r, i) => {
    const text = `${month(r.period)}: ${r.value === null ? "no exchange rate" : usd(r.value, false)}`;
    return `<div tabindex="0" role="img" aria-label="${text}" data-tip="${text}"><b>${i === peak ? `<em>${usd(r.value!, false)}</em>` : ""}<i style="height:${((r.value ?? 0) / top) * 100}%"></i></b><span>${month(r.period, "short")}</span></div>`;
  }).join("")}</div></figure>`;
}

function setup(d: Dashboard) {
  const connected = d.rails.some(r => r.connection === "connected") && !d.rails.some(r => r.connection === "revoked");
  const subscribed = d.subscription?.status === "authorized";
  if (d.standing === "repaid" || d.terms.acceptedAt && connected && subscribed) return "";
  const off = (r: Dashboard["rails"][number]) => !d.terms.acceptedAt || !r.available ? " disabled" : "";
  const missing = d.rails.filter(r => !r.available).map(r => r.name);
  return `<section><h2>Set up your payments</h2><ol class="setup">
    <li${d.terms.acceptedAt ? " data-done" : ""}><h3>Accept the payment terms</h3>
      <ul class="company-terms">${d.terms.items.map(x => `<li>${esc(x)}</li>`).join("")}</ul>
      ${d.terms.acceptedAt ? `<p class="muted small">Accepted on ${date(d.terms.acceptedAt)} by ${esc(d.terms.acceptedBy ?? "")}</p>`
        : `<label class="consent"><input type="checkbox" id="company-consent" /> <span>I can act for ${esc(d.company.name)} and I accept these terms.</span></label>
      <button type="button" data-company="terms">Accept and continue</button>`}</li>
    <li${connected ? " data-done" : ""}><h3>Connect where you get paid</h3><p class="muted">We read your sales to work out each month’s payment. Connect every account you sell through.</p>
      <div class="actions">${d.rails.map(r => r.connection === "connected" ? tag(`${r.name} connected`, "paying")
        : `<button type="button" class="button-secondary" data-company="connect" data-rail="${r.id}"${off(r)}>${r.connection === "revoked" ? "Reconnect" : "Connect"} ${r.name}</button>`).join("")}</div></li>
    <li${subscribed ? " data-done" : ""}><h3>Authorize the monthly payment</h3>
      <p class="muted">It is charged on the 5th of each month: ${d.loan.shareBps / 100}% of last month’s sales, at least ${usd(d.loan.minimumCents)}. It runs until the debt is repaid.</p>
      ${subscribed ? "" : `<label class="field" for="company-payer">Email of the account that will pay<input id="company-payer" type="email" autocomplete="email" value="${esc(d.company.payerEmail)}" /></label>
      <div class="actions">${d.rails.map(r => `<button type="button" data-company="subscribe" data-rail="${r.id}"${off(r)}>Pay with ${r.name}</button>`).join("")}</div>`}</li>
  </ol>${missing.length ? `<p class="sample">${missing.join(" and ")} ${missing.length > 1 ? "are" : "is"} not set up on this server yet.</p>` : ""}</section>`;
}

const PAYMENT: Record<PaymentStatus, [label: string, tone: string]> = {
  paid: ["Paid", "paying"], pending: ["Pending", "raising"], failed: ["Failed", "risk"], refunded: ["Refunded", "neutral"], disputed: ["Disputed", "risk"],
};
const CHARGE: Record<string, string> = {
  collected: "Charged", transferring: "Being converted to digital dollars", usdc: "Converted", bridging: "On its way to Cardano", bridged: "On Cardano",
  depositing: "Being paid to investors", deposited: "Paid to investors", review: "Being checked by Meridian",
};
const INSTALLMENT: Record<Dashboard["loan"]["installments"][number]["state"], [label: string, tone: string]> = {
  paid: ["Paid", "paying"], partial: ["Partly paid", "raising"], due: ["Due", "neutral"], overdue: ["Overdue", "risk"],
};

function view(d: Dashboard) {
  const { loan, solvency: s } = d;
  const [label, tone, text] = STANDING[d.standing];
  const [level, levelTone, levelText] = LEVEL[s.level];
  const percent = Math.min(100, (loan.paidCents / loan.totalCents) * 100);
  const first = d.months.findIndex(m => m.byRail.length || m.paidCents);
  const shown = first < 0 ? [] : d.months.slice(first);
  const now = d.months.at(-1)!;
  const counts = (["paid", "pending", "failed", "refunded", "disputed"] as const).map(k => {
    const rows = d.customers.summary.filter(x => x.status === k);
    return rows.length ? fact(PAYMENT[k][0], `${rows.reduce((n, x) => n + x.count, 0).toLocaleString("en-US")}<br /><span class="muted small">${rows.map(x => local(x.minor, x.currency)).join(" · ")}</span>`) : "";
  }).join("");
  return `${d.sample ? `<p class="sample"><strong>Sample data.</strong> Sales, payments and charges on this account are made up.</p>`
      : d.simulated ? `<p class="sample"><strong>Test version.</strong> The conversion to digital dollars is simulated, and investors are paid in test money.</p>` : ""}
    <div class="note-header"><div><h1 id="company-heading" tabindex="-1">${esc(d.company.name)}</h1><p class="muted">${esc(d.company.sector)}</p></div>${tag(label, tone)}</div>
    <p class="${tone === "risk" ? "company-alert" : "muted"}">${text}</p>

    <section class="panel total"><div><p class="muted">Left to pay</p><p class="figure">${usd(loan.remainingCents)}</p></div>
      <div class="company-progress"><progress class="bar bar-paying" aria-label="Debt repaid" max="100" value="${percent}">${percent}%</progress>
        <p class="split small"><span>${usd(loan.paidCents)} paid</span><span class="muted">of ${usd(loan.totalCents)}</span></p></div>
      <dl class="facts">${fact("Next charge", loan.remainingCents === 0 ? "None" : loan.outstandingCents ? usd(loan.outstandingCents) : "Set when the month ends")}
        ${fact("Your share of sales", `${loan.shareBps / 100}%`)}${fact("Minimum per month", usd(loan.minimumCents))}
        ${loan.inTransitCents ? fact("On its way to investors", usd(loan.inTransitCents)) : ""}
        ${s.monthsLeft ? fact("At this pace, repaid in", `${s.monthsLeft} month${s.monthsLeft === 1 ? "" : "s"}`) : ""}</dl></section>

    ${setup(d)}

    <section><div class="section-heading"><h2>Can your sales carry the debt?</h2>${tag(level, levelTone)}</div><p>${levelText}</p>
      <dl class="facts">${fact("Average monthly sales", s.averageSalesCents === null ? "—" : usd(s.averageSalesCents, false))}
        ${fact("Share of sales vs. minimum", s.coverage === null ? "—" : `${s.coverage.toFixed(2)}x`)}${fact("Overdue installments", String(loan.overdue))}</dl></section>

    <section><div class="section-heading"><h2>What you sell and what you pay</h2><p class="muted">Sales so far in ${month(now.period)}: ${now.usdCents === null ? "—" : usd(now.usdCents, false)}</p></div>
      ${shown.length ? `<div class="company-charts">${bars("Sales per month", shown.map(m => ({ period: m.period, value: m.usdCents })))}${bars("Paid for each month’s sales", shown.map(m => ({ period: m.period, value: m.paidCents })))}</div>
      <p id="company-tip" class="small muted" role="status">Point at a month to see its amount. ${month(now.period)} is not over yet.</p>
      <details><summary>See every month as a table</summary><div class="company-scroll"><table><thead><tr><th scope="col">Month</th>${d.rails.map(r => `<th scope="col">${r.name}</th>`).join("")}<th scope="col">Sales in dollars</th><th scope="col">Paid for it</th></tr></thead>
        <tbody>${[...shown].reverse().map(m => `<tr><th scope="row">${month(m.period)}</th>${d.rails.map(r => `<td>${m.byRail.filter(x => x.rail === r.id).map(x => local(x.minor, x.currency)).join("<br />") || "—"}</td>`).join("")}<td>${m.usdCents === null ? "—" : usd(m.usdCents, false)}</td><td>${usd(m.paidCents)}</td></tr>`).join("")}</tbody></table></div></details>`
      : `<p class="empty muted">Your sales appear here once you connect an account.</p>`}</section>

    <section><h2>Installments</h2>${loan.installments.length ? `<ol class="rows">${loan.installments.map(i => `<li class="row"><div><strong>${month(i.period)}</strong><span class="muted">Charged on ${date(i.dueAt)}${i.salesCents === null ? " · minimum payment, sales not available" : ` · sales of ${usd(i.salesCents, false)}`}</span></div><span class="row-amount">${usd(i.amountCents)}</span>${tag(...INSTALLMENT[i.state])}</li>`).join("")}</ol>` : `<p class="muted">The first one is worked out when the month ends.</p>`}</section>

    <section><h2>Charges and where the money is</h2>${d.charges.length ? `<ol class="rows">${d.charges.map(x => `<li class="row"><div><strong>${CHARGE[x.state] ?? esc(x.state)}</strong><span class="muted">${RAIL[x.rail]} · ${date(x.at)} · charged ${local(x.minor, x.currency)}${x.currency === "USD" ? "" : ` (${usd(x.usdCents)})`}${x.state === "deposited" ? ` · this much reached investors after fees` : ""}</span></div><span class="row-amount">${usd(x.state === "deposited" ? x.creditedCents : x.usdCents)}</span>${x.cardanoTx ? `<a href="${txUrl(x.cardanoTx)}" target="_blank" rel="noopener noreferrer">Receipt</a>` : "<span></span>"}</li>`).join("")}</ol>` : `<p class="muted">No charges yet.</p>`}</section>

    <section><div class="section-heading"><h2>Your customers’ payments</h2><p class="muted">Last 30 days</p></div>${counts ? `<dl class="facts">${counts}</dl>` : `<p class="muted">No payments in the last 30 days.</p>`}
      ${d.customers.latest.length ? `<details><summary>See the latest ${d.customers.latest.length}</summary><ol class="rows">${d.customers.latest.map(x => `<li class="row"><div><strong>${esc(x.description)}</strong><span class="muted">${RAIL[x.rail]} · ${date(x.at)}</span></div><span class="row-amount">${local(x.minor, x.currency)}</span>${tag(...PAYMENT[x.status])}</li>`).join("")}</ol></details>` : ""}</section>

    <section><h2>Account</h2>${d.rails.some(r => r.connection !== "none") ? `<dl class="list">${d.rails.filter(r => r.connection !== "none").map(r => `<div><dt>${r.name}</dt><dd>${r.connection === "revoked" ? "Disconnected" : `Connected${r.syncedAt ? `, read on ${new Date(r.syncedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}` : ""}`}</dd></div>`).join("")}
      ${d.subscription ? `<div><dt>Monthly payment</dt><dd>${RAIL[d.subscription.rail]}, ${{ authorized: "active", pending: "waiting for you to authorize it", broken: "stopped", completed: "finished" }[d.subscription.status] ?? ""}</dd></div>` : ""}</dl>` : ""}
      <details><summary>History</summary><ol class="rows">${d.events.map(e => `<li class="row"><div><strong>${esc(e.detail)}</strong><span class="muted">${date(e.at)}</span></div></li>`).join("")}</ol></details>
      <p class="muted small">The monthly payment can’t be paused or cancelled from here: it ends when the debt is repaid. Having trouble paying? Write to Meridian before the 5th.</p>
      <div class="actions">${d.sample ? "" : `<button type="button" class="button-secondary" data-company="refresh">Update now</button>`}${d.standing === "repaid" && !d.sample ? `<button type="button" class="button-secondary" data-company="close">Close my account</button>` : ""}</div></section>`;
}

const params = () => new URLSearchParams(location.hash.split("?")[1] ?? "");
const CONNECT: Record<string, string> = {
  ok: "Account connected. Your sales will appear in a few minutes.", failed: "The account was not connected. Try again.",
  taken: "That account is already connected to another company.", different: "That is a different account from the one you connected before. Write to Meridian to change it.",
};

const SUBSCRIBED: Record<string, string> = {
  ok: "Monthly payment authorized. You’re all set: it will be charged on the 5th of each month.",
  pending: "The monthly payment is not authorized yet. Press the button again to finish it in Mercado Pago.",
};

function signedOut() {
  data = null;
  const inviting = !!params().get("invite");
  document.body.dataset.company = "out";
  paint("company", `<div class="company-sign"><h1 id="company-heading" tabindex="-1">${inviting ? "Create your password" : "Company sign-in"}</h1>
    <p class="muted">${inviting ? "You will use it with your email to see your financing." : "For companies that raised money with Meridian. Investors use their wallet instead."}</p>
    <form id="company-form" class="panel">${inviting ? "" : `<label class="field" for="company-email">Email<input id="company-email" type="email" autocomplete="username" required /></label>`}
      <label class="field" for="company-password">Password${inviting ? " <small>At least 12 characters</small>" : ""}<input id="company-password" type="password" autocomplete="${inviting ? "new-password" : "current-password"}" required${inviting ? ` minlength="12"` : ""} /></label>
      <button type="submit">${inviting ? "Save and sign in" : "Sign in"}</button></form>
    <p class="small muted">${inviting ? "" : `No account yet? <a href="#/companies">Apply to raise</a>. If you forgot your password, ask Meridian for a new link.`}</p></div>`);
}

function say(message: string) {
  notice = message;
  const n = $("company-notice");
  n.textContent = message;
  n.hidden = !message;
  // The button that caused it can be far down the page.
  if (message) n.scrollIntoView({ block: "center" });
}

export async function openCompany() {
  const connect = params().get("connect"), subscription = params().get("subscription");
  if (connect || subscription) {
    say((connect ? CONNECT[connect] : SUBSCRIBED[subscription!]) ?? "");
    history.replaceState(null, "", "#/company");
  } else if (notice) say("");
  if (params().get("invite")) return signedOut();
  if (!data) paint("company", `<div class="skeleton"></div>`);
  try {
    data = await api<Dashboard>("/dashboard");
    document.body.dataset.company = "in";
    paint("company", view(data));
  } catch (e) {
    signedOut();
    if (!(e instanceof SignedOut)) say((e as Error).message);
  }
}

async function act(button: HTMLButtonElement) {
  const rail = button.dataset.rail;
  const go = async (path: string, body: unknown = {}) => { location.href = (await api<{ url: string }>(path, body)).url; };
  switch (button.dataset.company) {
    case "terms":
      if (!$<HTMLInputElement>("company-consent").checked) return say("Tick the box to accept the terms.");
      await api("/terms", { version: data!.terms.version });
      break;
    case "connect": return go(`/connect/${rail}`);
    case "subscribe":
      button.textContent = "Opening Mercado Pago…";
      return go(`/subscription/${rail}`, { payerEmail: $<HTMLInputElement>("company-payer").value });
    case "refresh":
      if ((await api<{ wait?: boolean }>("/refresh", {})).wait) say("Updated less than a minute ago.");
      break;
    case "close":
      if (!confirm("Close your company account? You won’t be able to sign in again.")) return;
      await api("/close", {});
      data = null;
      break;
    case "logout":
      await api("/logout", {});
      data = null;
  }
  await openCompany();
}

async function busy(button: HTMLButtonElement, fn: () => Promise<void>) {
  const label = button.textContent;
  say("");
  button.disabled = true;
  try {
    await fn();
  } catch (e) {
    button.textContent = label;
    say((e as Error).message);
  } finally {
    button.disabled = false;
  }
}

export function setupCompany() {
  const root = $("company-view");
  document.addEventListener("click", event => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-company]");
    if (button) void busy(button, () => act(button));
  });
  root.addEventListener("submit", event => {
    event.preventDefault();
    void busy((event.target as HTMLElement).querySelector("button")!, async () => {
      const password = $<HTMLInputElement>("company-password").value;
      const token = params().get("invite");
      if (token) await api("/accept-invite", { token, password });
      else await api("/login", { email: $<HTMLInputElement>("company-email").value, password });
      history.replaceState(null, "", "#/company");
      await openCompany();
      window.scrollTo(0, 0);
      $("company-heading").focus({ preventScroll: true });
    });
  });
  const tip = (event: Event) => {
    const text = (event.target as HTMLElement).closest<HTMLElement>("[data-tip]")?.dataset.tip;
    if (text) $("company-tip").textContent = text;
  };
  root.addEventListener("pointerover", tip);
  root.addEventListener("focusin", tip);
}
