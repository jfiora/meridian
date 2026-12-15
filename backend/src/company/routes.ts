// The company portal's API. Everything is scoped to the signed-in company.
// There is deliberately no route to pause, cancel or lower the subscription.
import { type Context, Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { getConnInfo } from "@hono/node-server/conninfo";

import { companies } from "../db.js";
import { acceptInvite, AuthError, canSeal, type CompanyUser, hash, login, logout, seal, SESSION_COOKIE, token, userOf } from "./auth.js";
import { apply, checkMandate, collectionsOf, createMandate, payerEmail, positionOf, rate, salesByMonth, syncSales } from "./billing.js";
import { atomic, type CustomerPayment, mandateOf, many, one, record, run } from "./db.js";
import { refreshCompany, simulated } from "./jobs.js";
import { addMonths, periodOf, solvency } from "./obligation.js";
import { isRail, rails } from "./rails/index.js";
import { ProviderError } from "./rails/http.js";
import { TERMS, TERMS_VERSION } from "./terms.js";

type Env = { Variables: { user: CompanyUser } };
const APP = () => (process.env.APP_URL?.trim() || "http://localhost:5173").replace(/\/$/, "");
const API = () => (process.env.API_URL?.trim() || `http://localhost:${process.env.PORT ?? 8787}`).replace(/\/$/, "");
const portal = () => `${APP()}/#/company`;
const callback = (rail: string) => `${API()}/company/connect/${rail}/callback`;

export const companyRoutes = new Hono<Env>();

/**
 * The caller's address. Behind a proxy (TRUST_PROXY=1) it is the last entry the
 * proxy added to X-Forwarded-For: the earlier ones are whatever the client sent.
 */
function clientIp(c: Context) {
  if (process.env.TRUST_PROXY === "1") return c.req.header("x-forwarded-for")?.split(",").at(-1)?.trim() || "";
  try {
    return getConnInfo(c).remote.address ?? "";
  } catch {
    return ""; // tests call the app without a socket
  }
}

const limit = bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.json({ error: "Too large." }, 413) });
companyRoutes.use("/webhooks/*", limit);
companyRoutes.use("/company/*", limit);

class Refused extends Error {
  constructor(public status: 400 | 403 | 404 | 409 | 503, message: string) { super(message); }
}
companyRoutes.onError((e, c) => {
  if (e instanceof Refused || e instanceof AuthError) return c.json({ error: e.message }, e.status);
  console.error(e instanceof ProviderError ? e.message : e);
  return c.json({ error: e instanceof ProviderError ? `${e.provider} did not answer as expected. Try again in a few minutes.` : "Something went wrong. Try again in a minute." }, 502);
});

// ----------------------------------------------------------- notifications

companyRoutes.post("/webhooks/:rail", async (c) => {
  const rail = c.req.param("rail");
  if (!isRail(rail) || !rails[rail].ready()) return c.json({ error: "Not set up." }, 404);
  const raw = await c.req.text();
  let body;
  try {
    body = rails[rail].verify({ raw, headers: c.req.raw.headers, url: new URL(c.req.url) });
  } catch {
    body = null;
  }
  if (!body) return c.json({ error: "Bad signature." }, 401);
  try {
    apply(rail, await rails[rail].interpret(body));
  } catch (e) {
    console.error(`${rail} webhook:`, e instanceof Error ? e.message : e);
    return c.json({ error: "Try again later." }, 500); // the provider retries
  }
  return c.json({ ok: true });
});

// ----------------------------------------------------------------- sign-in

companyRoutes.use("/company/*", cors({ origin: () => APP(), credentials: true }));
companyRoutes.use("/company/*", async (c, next) => {
  // Cookies travel with the request, so writes must come from the app itself.
  if (c.req.method !== "GET" && c.req.header("origin") !== new URL(APP()).origin) throw new Refused(403, "This request did not come from the app.");
  await next();
  c.header("Cache-Control", "no-store");
});

const json = async (c: Context) => (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
const signIn = (c: Context, s: { token: string; maxAge: number }) => {
  setCookie(c, SESSION_COOKIE, s.token, { httpOnly: true, sameSite: "Lax", secure: API().startsWith("https:") || process.env.NODE_ENV === "production", path: "/company", maxAge: s.maxAge });
  return c.json({ ok: true });
};
companyRoutes.post("/company/login", async (c) => {
  const b = await json(c);
  return signIn(c, await login(String(b.email ?? ""), String(b.password ?? ""), clientIp(c)));
});
companyRoutes.post("/company/accept-invite", async (c) => {
  const b = await json(c);
  return signIn(c, await acceptInvite(String(b.token ?? ""), String(b.password ?? "")));
});

// Where Mercado Pago sends the company back after authorizing. Before the sign-in
// check: it may have been confirmed in a browser that has no session here.
companyRoutes.get("/company/subscription/return", async (c) => {
  const user = userOf(getCookie(c, SESSION_COOKIE));
  if (!user) return c.redirect(portal());
  let status = mandateOf(user.company_id)?.status;
  for (let i = 0; i < 4 && status === "pending"; i++) {
    if (i) await new Promise((r) => setTimeout(r, 1_500)); // it can take a moment to show as authorized
    try {
      await checkMandate(user.company_id);
    } catch (e) {
      console.error("subscription return:", e instanceof Error ? e.message : e);
    }
    status = mandateOf(user.company_id)?.status;
  }
  return c.redirect(`${portal()}?subscription=${status === "authorized" ? "ok" : "pending"}`);
});

companyRoutes.use("/company/*", async (c, next) => {
  const user = userOf(getCookie(c, SESSION_COOKIE));
  if (!user) throw new AuthError(401, "Sign in to continue.");
  c.set("user", user);
  await next();
});
companyRoutes.post("/company/logout", (c) => {
  logout(getCookie(c, SESSION_COOKIE)!);
  deleteCookie(c, SESSION_COOKIE, { path: "/company" });
  return c.json({ ok: true });
});

// --------------------------------------------------------------- dashboard

companyRoutes.get("/company/dashboard", async (c) => {
  const { company_id: id, email } = c.get("user");
  const row = companies.get(id);
  const p = positionOf(id);
  if (!row || !p) throw new Refused(404, "Your financing is not set up yet. Write to Meridian.");
  const f = p.facility;
  const sales = salesByMonth(id);
  const current = periodOf(Date.now());
  // Months before the first recorded payment are unknown, not zero.
  const known = sales.slice(Math.max(0, sales.findIndex((m) => m.byRail.length)));
  const full = known.some((m) => m.byRail.length) && known.every((m) => m.usdCents !== null) ? known.filter((m) => m.period < current).map((m) => m.usdCents!) : [];
  const since = Date.now() - 30 * 86_400_000;
  const charges = collectionsOf(id);
  const paidByMonth = new Map<string, number>();
  // A month's sales are charged on the 5th of the next one: show each charge against the month it paid for.
  for (const x of charges) {
    const month = addMonths(periodOf(x.at), -1);
    paidByMonth.set(month, (paidByMonth.get(month) ?? 0) + x.usd_cents);
  }
  // Only needed until the monthly payment is authorized. A provider charges its own accounts, not any email.
  const paying = p.mandate?.status === "authorized" ? undefined : p.connections.find((x) => x.rail === "mercadopago");
  const suggested = paying ? await payerEmail(paying) : null;
  return c.json({
    company: { name: row.company, sector: row.sector, email, payerEmail: suggested ?? email, noteId: row.note_id },
    sample: !!f.sample, simulated: simulated(), standing: p.standing,
    loan: {
      totalCents: f.total_due_cents, paidCents: p.paidCents, inTransitCents: p.inTransitCents, remainingCents: p.remainingCents,
      shareBps: f.share_bps, minimumCents: f.minimum_cents, outstandingCents: p.outstandingCents, overdue: p.overdue,
      installments: p.installments.map((i) => ({ period: i.period, salesCents: i.sales_cents, amountCents: i.amount_cents, paidCents: i.paid_cents, dueAt: i.due_at, state: i.state })).reverse(),
    },
    months: sales.map((m) => ({ ...m, paidCents: paidByMonth.get(m.period) ?? 0 })),
    solvency: solvency({ recentSalesCents: full, shareBps: f.share_bps, minimumCents: f.minimum_cents, remainingCents: p.remainingCents, overdue: p.overdue }),
    customers: {
      summary: many("select status, currency, count(*) as count, sum(gross_minor) as minor from customer_payments where company_id = ? and at >= ? group by status, currency", id, since),
      latest: many<CustomerPayment>("select * from customer_payments where company_id = ? order by at desc limit 25", id)
        .map((x) => ({ id: x.external_id, rail: x.rail, at: x.at, status: x.status, currency: x.currency, minor: x.gross_minor, refundedMinor: x.refunded_minor, description: x.description })),
    },
    charges: charges.slice(0, 24).map((x) => ({
      id: x.id, at: x.at, rail: x.rail, currency: x.currency, minor: x.gross_minor, usdCents: x.usd_cents, creditedCents: x.credited_cents,
      state: x.state, simulated: !!x.simulated, cardanoTx: x.state === "deposited" ? x.cardano_tx : null,
    })),
    // A provider this server has no keys for is not offered, unless the company already uses it.
    rails: Object.values(rails).filter((r) => r.configured() || p.connections.some((x) => x.rail === r.id) || p.mandate?.rail === r.id).map((r) => {
      const conn = p.connections.find((x) => x.rail === r.id);
      return { id: r.id, name: r.name, currency: r.currency, available: r.ready() && canSeal(), connection: conn?.status ?? "none", syncedAt: conn?.synced_at ?? null };
    }),
    subscription: p.mandate ? { rail: p.mandate.rail, status: p.mandate.status, currency: p.mandate.currency, amountMinor: p.mandate.amount_minor, url: p.mandate.status === "pending" ? p.mandate.url : null } : null,
    terms: { version: TERMS_VERSION, items: TERMS, acceptedAt: f.accepted_at, acceptedBy: f.accepted_by },
    events: many("select at, kind, detail from company_events where company_id = ? order by id desc limit 20", id),
    arsPerUsd: rate("ARS"),
  });
});

// ------------------------------------------------------------------- setup

/** The caller's financing, when it can be changed from here. */
function live(c: Context<Env>) {
  const p = positionOf(c.get("user").company_id);
  if (!p) throw new Refused(404, "Your financing is not set up yet. Write to Meridian.");
  if (p.facility.sample) throw new Refused(409, "This is a sample account. Its data can't be changed.");
  return p;
}
function accepted(c: Context<Env>, rail: string) {
  const p = live(c);
  if (!p.facility.accepted_at) throw new Refused(409, "Accept the payment terms first.");
  if (!isRail(rail)) throw new Refused(404, "No such provider.");
  if (!rails[rail].ready() || !canSeal()) throw new Refused(503, `${rails[rail].name} is not set up on this server yet.`);
  return { p, rail: rails[rail] };
}

companyRoutes.post("/company/terms", async (c) => {
  live(c);
  const { company_id: id, email } = c.get("user");
  if ((await json(c)).version !== TERMS_VERSION) throw new Refused(409, "The terms changed. Read them again.");
  const r = run("update facilities set terms_version = ?, accepted_at = ?, accepted_by = ?, accepted_ip = ? where company_id = ? and accepted_at is null",
    TERMS_VERSION, Date.now(), email, clientIp(c) || null, id);
  if (r.changes) record(id, "terms", `${email} accepted the payment terms (${TERMS_VERSION})`);
  return c.json({ ok: true });
});

companyRoutes.post("/company/connect/:rail", (c) => {
  const { rail } = accepted(c, c.req.param("rail"));
  const state = token(), verifier = token();
  run("delete from oauth_states where expires_at < ?", Date.now());
  run("insert into oauth_states (state_hash, company_id, rail, verifier, expires_at) values (?, ?, ?, ?, ?)", hash(state), c.get("user").company_id, rail.id, verifier, Date.now() + 10 * 60_000);
  return c.json({ url: rail.authorizeUrl({ state, verifier, redirectUri: callback(rail.id) }) });
});

companyRoutes.get("/company/connect/:rail/callback", async (c) => {
  const id = c.get("user").company_id;
  const name = c.req.param("rail");
  const s = one<{ verifier: string }>("select verifier from oauth_states where state_hash = ? and company_id = ? and rail = ? and expires_at > ?", hash(c.req.query("state") ?? ""), id, name, Date.now());
  run("delete from oauth_states where state_hash = ?", hash(c.req.query("state") ?? ""));
  const code = c.req.query("code");
  if (!s || !code || !isRail(name)) return c.redirect(`${portal()}?connect=failed`);
  try {
    const t = await rails[name].exchange({ code, verifier: s.verifier, redirectUri: callback(name) });
    if (!t.accountId || t.accountId === "undefined") throw new Error("No account id.");
    const taken = one<{ company_id: string }>("select company_id from connections where rail = ? and account_id = ?", name, t.accountId);
    if (taken && taken.company_id !== id) return c.redirect(`${portal()}?connect=taken`);
    const old = one<{ account_id: string }>("select account_id from connections where company_id = ? and rail = ?", id, name);
    // Swapping in an emptier account would hide sales: a person has to approve it.
    if (old && old.account_id !== t.accountId) {
      record(id, "connection", `Tried to replace the ${rails[name].name} account. Meridian has to approve it`);
      return c.redirect(`${portal()}?connect=different`);
    }
    atomic(() => {
      run(`insert into connections (company_id, rail, account_id, access_token, refresh_token, expires_at, status) values (?, ?, ?, ?, ?, ?, 'connected')
        on conflict (company_id, rail) do update set access_token = excluded.access_token, refresh_token = excluded.refresh_token, expires_at = excluded.expires_at, status = 'connected'`,
        id, name, t.accountId, seal(t.accessToken), t.refreshToken ? seal(t.refreshToken) : null, t.expiresAt);
      record(id, "connection", `${rails[name].name} connected`);
    });
    const conn = positionOf(id)!.connections.find((x) => x.rail === name)!;
    void syncSales(conn).catch((e) => console.error("first sync:", e instanceof Error ? e.message : e));
    return c.redirect(`${portal()}?connect=ok`);
  } catch (e) {
    console.error(`${name} connect:`, e instanceof Error ? e.message : e);
    return c.redirect(`${portal()}?connect=failed`);
  }
});

companyRoutes.post("/company/subscription/:rail", async (c) => {
  const { p, rail } = accepted(c, c.req.param("rail"));
  if (p.remainingCents === 0) throw new Refused(409, "Your debt is already repaid.");
  if (p.mandate?.status === "authorized") throw new Refused(409, "Your subscription is already active.");
  if (p.mandate?.status === "pending") {
    // It may have been authorized a moment ago; two live subscriptions would charge twice.
    await checkMandate(p.facility.company_id);
    const m = positionOf(p.facility.company_id)!.mandate!;
    if (m.status === "authorized") throw new Refused(409, "Your subscription is already active.");
    if (m.status === "pending" && m.rail === rail.id && Date.now() - m.created_at < 12 * 3_600_000) return c.json({ url: m.url });
    if (m.status === "pending") {
      await rails[m.rail].endMandate(m);
      run("update mandates set status = 'broken' where id = ?", m.id);
    }
  }
  if (rate(rail.currency) === null) throw new Refused(503, `There is no ${rail.currency} exchange rate right now. Try again later.`);
  const given = String((await json(c)).payerEmail ?? "").trim();
  if (given && (given.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(given))) throw new Refused(400, "That email doesn't look right.");
  const email = given || c.get("user").email;
  try {
    return c.json({ url: await createMandate(p.facility.company_id, rail.id, email, `${API()}/company/subscription/return`) });
  } catch (e) {
    if (!(e instanceof ProviderError) || e.status !== 400) throw e;
    console.error("subscription:", e.message);
    throw new Refused(400, `${rail.name} did not accept ${email}. Use the email of the ${rail.name} account that will pay.`);
  }
});

// Reads this company's accounts again, at most once a minute. Settlement runs on its own schedule.
const refreshed = new Map<string, number>();
companyRoutes.post("/company/refresh", async (c) => {
  const id = live(c).facility.company_id;
  if (Date.now() - (refreshed.get(id) ?? 0) < 60_000) return c.json({ ok: true, wait: true });
  refreshed.set(id, Date.now());
  await refreshCompany(id);
  return c.json({ ok: true });
});

companyRoutes.post("/company/close", async (c) => {
  const p = live(c);
  const id = p.facility.company_id;
  if (p.remainingCents > 0) throw new Refused(409, `You can close your account once the debt is repaid. You still owe $${(p.remainingCents / 100).toFixed(2)}.`);
  if (p.mandate && (p.mandate.status === "authorized" || p.mandate.status === "pending")) {
    await rails[p.mandate.rail].endMandate(p.mandate);
    run("update mandates set status = 'completed' where id = ?", p.mandate.id);
  }
  atomic(() => {
    run("update facilities set closed_at = ? where company_id = ?", Date.now(), id);
    run("delete from connections where company_id = ?", id);
    run("delete from company_sessions where user_id in (select id from company_users where company_id = ?)", id);
    run("delete from company_users where company_id = ?", id);
    record(id, "account", "Account closed with the debt repaid");
  });
  deleteCookie(c, SESSION_COOKIE, { path: "/company" });
  return c.json({ ok: true });
});
