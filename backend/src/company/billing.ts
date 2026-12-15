// The monthly cycle: read the company's sales, work out the installment, and
// keep the subscription charging what is owed, arrears included.
import { companies } from "../db.js";
import { open, seal } from "./auth.js";
import {
  atomic, type Collection, type Connection, connectionsOf, facilityOf, type Facility, type Installment, type Mandate, mandateOf, many, one, record, run,
} from "./db.js";
import { addMonths, allocate, dueAt, installmentFor, nextBilling, periodOf, standing } from "./obligation.js";
import { toMinor, fromMinor, ProviderError } from "./rails/http.js";
import { rails } from "./rails/index.js";
import type { Charge, Signal } from "./rails/types.js";

const DAY = 86_400_000;

// ------------------------------------------------------------------- rates

/** Units of a currency per US dollar; null when there is no recent rate. */
export function rate(currency: string): number | null {
  if (currency === "USD") return 1;
  const r = one<{ per_usd: number; at: number }>("select * from rates where currency = ?", currency);
  return r && Date.now() - r.at < 3 * DAY ? r.per_usd : null;
}
export const setRate = (currency: string, perUsd: number) => {
  if (!(perUsd > 0)) throw new Error(`Bad ${currency} rate.`);
  run("insert into rates (currency, per_usd, at) values (?, ?, ?) on conflict (currency) do update set per_usd = excluded.per_usd, at = excluded.at", currency, perUsd, Date.now());
};
export const usdCents = (minor: number, currency: string, perUsd: number) => Math.round((fromMinor(minor, currency) / perUsd) * 100);

// ------------------------------------------------------------------- sales

/** An access token for a connection, renewed a week before it expires. */
async function accessToken(c: Connection) {
  if (!c.refresh_token || !c.expires_at || c.expires_at > Date.now() + 7 * DAY) return open(c.access_token);
  const t = await rails[c.rail].refresh(open(c.refresh_token));
  run("update connections set access_token = ?, refresh_token = ?, expires_at = ? where company_id = ? and rail = ?",
    seal(t.accessToken), t.refreshToken ? seal(t.refreshToken) : c.refresh_token, t.expiresAt, c.company_id, c.rail);
  return t.accessToken;
}

export async function syncSales(c: Connection) {
  // 60 days again every time, so late refunds and disputes are picked up.
  const since = c.synced_at ? c.synced_at - 60 * DAY : Date.now() - 360 * DAY;
  const started = Date.now();
  let list;
  try {
    list = await rails[c.rail].payments({ account_id: c.account_id, token: await accessToken(c) }, since);
  } catch (e) {
    if (e instanceof ProviderError && (e.status === 401 || e.status === 403)) return disconnected(c);
    throw e;
  }
  atomic(() => {
    for (const p of list)
      run(`insert into customer_payments (rail, external_id, company_id, at, status, gross_minor, refunded_minor, currency, description)
        values (?, ?, ?, ?, ?, ?, ?, ?, ?) on conflict (rail, external_id) do update set status = excluded.status,
        gross_minor = excluded.gross_minor, refunded_minor = excluded.refunded_minor`,
        p.rail, p.external_id, c.company_id, p.at, p.status, p.gross_minor, p.refunded_minor, p.currency, p.description);
    run("update connections set synced_at = ? where company_id = ? and rail = ?", started, c.company_id, c.rail);
  });
}

function disconnected(c: Connection) {
  if (c.status === "revoked") return;
  run("update connections set status = 'revoked' where company_id = ? and rail = ?", c.company_id, c.rail);
  record(c.company_id, "breach", `${rails[c.rail].name} was disconnected, so sales can't be read`);
}

export type MonthSales = { period: string; usdCents: number | null; byRail: { rail: string; currency: string; minor: number }[] };

/** Net sales per month (paid, less refunds; disputed payments don't count). */
export function salesByMonth(companyId: string, months = 12, now = Date.now()): MonthSales[] {
  const first = addMonths(periodOf(now), 1 - months);
  const rows = many<{ at: number; rail: string; currency: string; net: number }>(
    "select at, rail, currency, gross_minor - refunded_minor as net from customer_payments where company_id = ? and status in ('paid', 'refunded') and at >= ?",
    companyId, Date.parse(`${first}-01T00:00:00Z`) - DAY);
  const out = new Map<string, MonthSales>(Array.from({ length: months }, (_, i) => {
    const period = addMonths(first, i);
    return [period, { period, usdCents: 0, byRail: [] }];
  }));
  for (const r of rows) {
    const m = out.get(periodOf(r.at));
    if (!m) continue;
    const line = m.byRail.find((x) => x.rail === r.rail && x.currency === r.currency);
    if (line) line.minor += r.net;
    else m.byRail.push({ rail: r.rail, currency: r.currency, minor: r.net });
  }
  for (const m of out.values()) {
    for (const l of m.byRail) {
      const perUsd = rate(l.currency);
      m.usdCents = perUsd === null || m.usdCents === null ? null : m.usdCents + usdCents(l.minor, l.currency, perUsd);
    }
  }
  return [...out.values()];
}

// -------------------------------------------------------------------- debt

export type Position = {
  facility: Facility; paidCents: number; inTransitCents: number; remainingCents: number;
  installments: ReturnType<typeof allocate<Installment>>; outstandingCents: number; overdue: number;
  mandate: Mandate | undefined; connections: Connection[]; standing: ReturnType<typeof standing>;
};

export function positionOf(companyId: string, now = Date.now()): Position | null {
  const facility = facilityOf(companyId);
  if (!facility) return null;
  const c = one<{ credited: number; transit: number; charged: number }>(`select coalesce(sum(credited_cents), 0) as credited,
    coalesce(sum(case when state = 'deposited' then 0 else usd_cents end), 0) as transit, coalesce(sum(usd_cents), 0) as charged
    from collections where company_id = ?`, companyId)!;
  const raw = many<Installment>("select * from installments where company_id = ? order by period", companyId);
  const installments = allocate(raw, c.charged, now);
  // The vault also counts reserve releases and deposits made outside this portal.
  const remainingCents = Math.max(0, Math.min(facility.total_due_cents - c.credited, facility.chain_remaining_cents ?? Infinity));
  const overdue = installments.filter((i) => i.state === "overdue").length;
  const mandate = mandateOf(companyId);
  const connections = connectionsOf(companyId);
  return {
    facility, paidCents: facility.total_due_cents - remainingCents, inTransitCents: c.transit, remainingCents, installments, overdue, mandate, connections,
    outstandingCents: Math.max(0, raw.reduce((s, i) => s + i.amount_cents, 0) - c.charged),
    standing: standing({
      remainingCents, accepted: !!facility.accepted_at, overdue,
      // A new link replaces a broken subscription only once it is authorized.
      mandate: !mandate ? "none" : mandate.status === "authorized" ? "authorized"
        : one("select 1 from mandates where company_id = ? and was_authorized = 1 and status = 'broken'", companyId) ? "broken"
        : mandate.status === "pending" ? "pending" : "none",
      connection: connections.some((x) => x.status === "revoked") ? "revoked" : connections.length ? "connected" : "none",
    }),
  };
}

/** Records the installment for every finished month that has none. */
export function closeMonths(companyId: string, now = Date.now()) {
  const last = addMonths(periodOf(now), -1);
  for (let period = facilityOf(companyId)?.starts_on ?? "9999-12"; period <= last; period = addMonths(period, 1)) {
    if (one("select 1 from installments where company_id = ? and period = ?", companyId, period)) continue;
    const p = positionOf(companyId, now)!;
    const left = p.remainingCents - p.inTransitCents - p.outstandingCents;
    if (left <= 0) return;
    const sales = salesByMonth(companyId, 24, now).find((m) => m.period === period);
    const connected = p.connections.some((c) => c.status === "connected");
    // Every connection has to be read past the end of the month first.
    if (connected && p.connections.some((c) => c.status === "connected" && (!c.synced_at || periodOf(c.synced_at) <= period))) return;
    if (connected && sales && sales.usdCents === null) throw new Error(`No exchange rate to close ${period}.`);
    const salesCents = connected ? sales?.usdCents ?? 0 : null; // without access to sales, the minimum is due
    const amount = installmentFor({ salesCents: salesCents ?? 0, shareBps: p.facility.share_bps, minimumCents: p.facility.minimum_cents, remainingCents: left });
    run("insert into installments (company_id, period, sales_cents, amount_cents, due_at) values (?, ?, ?, ?, ?)", companyId, period, salesCents, amount, dueAt(period));
    record(companyId, "installment", `${period}: $${(amount / 100).toFixed(2)}`);
  }
}

/** Makes the subscription's next charge equal to what is owed, arrears included. */
export async function pushAmount(companyId: string) {
  const p = positionOf(companyId);
  const m = p?.mandate;
  if (!p || m?.status !== "authorized") return;
  if (p.remainingCents === 0) {
    await rails[m.rail].endMandate(m);
    run("update mandates set status = 'completed' where id = ?", m.id);
    record(companyId, "repaid", "The debt is fully repaid and the subscription ended");
    return;
  }
  if (p.outstandingCents === 0 || p.outstandingCents === m.amount_cents) return;
  const fx = rate(m.currency);
  if (fx === null) throw new Error(`No ${m.currency} exchange rate to update the subscription.`);
  const minor = toMinor((p.outstandingCents / 100) * fx, m.currency);
  await rails[m.rail].setAmount(m, minor);
  run("update mandates set amount_cents = ?, amount_minor = ?, fx = ? where id = ?", p.outstandingCents, minor, fx, m.id);
}

export async function createMandate(companyId: string, railId: Mandate["rail"], email: string, returnUrl: string) {
  const p = positionOf(companyId)!;
  if (p.mandate?.status === "authorized") throw new Error("There is already an active subscription.");
  const rail = rails[railId];
  const fx = rate(rail.currency);
  if (fx === null) throw new Error(`No ${rail.currency} exchange rate yet.`);
  const amountCents = p.outstandingCents || Math.min(p.facility.minimum_cents, p.remainingCents);
  const amountMinor = toMinor((amountCents / 100) * fx, rail.currency);
  const m = await rail.createMandate({
    companyId, companyName: companies.get(companyId)!.company, email, amountMinor, currency: rail.currency, startsAt: nextBilling(), returnUrl,
    key: `mandate-${companyId}-${Date.now()}`,
  });
  run("insert into mandates (company_id, rail, external_id, subscription_id, status, url, currency, amount_cents, amount_minor, fx, created_at) values (?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?)",
    companyId, railId, m.externalId, m.subscriptionId, m.url, rail.currency, amountCents, amountMinor, fx, Date.now());
  return m.url;
}

// ------------------------------------------------------------ notifications

const findMandate = (rail: string, id: string) =>
  one<Mandate>("select * from mandates where rail = ? and (subscription_id = ? or external_id = ?)", rail, id, id);

export function applyMandate(m: Mandate, status: Mandate["status"], subscriptionId: string | null) {
  if (m.status === "completed") return;
  if (status === m.status && (subscriptionId ?? m.subscription_id) === m.subscription_id) return;
  atomic(() => {
    run("update mandates set status = ?, subscription_id = coalesce(?, subscription_id), was_authorized = max(was_authorized, ?) where id = ?",
      status, subscriptionId, status === "authorized" ? 1 : 0, m.id);
    if (status === "authorized") {
      run("update mandates set was_authorized = 0 where company_id = ? and id != ? and status = 'broken'", m.company_id, m.id); // cured
      if (m.status !== "authorized") record(m.company_id, "mandate", `${rails[m.rail].name} subscription active`);
    } else if (status === "broken" && m.was_authorized) {
      record(m.company_id, "breach", `The ${rails[m.rail].name} subscription was stopped. The debt is unchanged and still due`);
    }
  });
}

/** Records a charge once, however many times it is notified. */
export function recordCharge(m: Mandate, c: Charge, simulated = 0) {
  const fx = c.currency === m.currency ? m.fx : rate(c.currency);
  if (fx === null) throw new Error(`No ${c.currency} exchange rate.`);
  const r = run(`insert into collections (company_id, rail, external_id, at, currency, gross_minor, net_minor, usd_cents, simulated, updated_at)
    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) on conflict (rail, external_id) do nothing`,
    m.company_id, m.rail, c.externalId, c.at, c.currency, c.grossMinor, c.netMinor, usdCents(c.grossMinor, c.currency, fx), simulated, Date.now());
  if (r.changes) record(m.company_id, "charge", `${rails[m.rail].name} charged ${c.currency} ${fromMinor(c.grossMinor, c.currency).toFixed(2)}`);
}

export function apply(rail: Mandate["rail"], s: Signal) {
  if (s.kind === "disconnected") {
    const c = one<Connection>("select * from connections where rail = ? and account_id = ?", rail, s.accountId);
    if (c) disconnected(c);
  } else if (s.kind === "mandate") {
    const m = findMandate(rail, s.subscriptionId ?? s.externalId) ?? findMandate(rail, s.externalId);
    if (m) applyMandate(m, s.status, s.subscriptionId);
  } else if (s.kind === "charge") {
    const m = findMandate(rail, s.charge.subscriptionId);
    // Retried by the provider: the subscription may not be linked yet.
    if (!m) throw new Error("A charge arrived for a subscription we don't know.");
    recordCharge(m, s.charge);
  } else if (s.kind === "charge-failed") {
    const m = findMandate(rail, s.subscriptionId);
    if (m) record(m.company_id, "charge-failed", `${rails[rail].name} could not charge the company. It will retry`);
  }
}

/** Reads a company's subscription again, in case a notification was missed. */
export async function checkMandate(companyId: string) {
  const m = mandateOf(companyId);
  if (!m || m.status === "completed" || m.status === "broken" || !rails[m.rail].ready()) return;
  const s = await rails[m.rail].mandateStatus(m);
  applyMandate(m, s.status, s.subscriptionId);
}

export const collectionsOf = (companyId: string) => many<Collection>("select * from collections where company_id = ? order by at desc, id desc", companyId);
