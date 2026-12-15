// The rules of a company's debt, as pure functions. Money is integer US cents.
//
// The debt is Meridian's own record of the signed agreement (and, once the note
// is active, the vault's `cap - paid`). The subscription at Mercado Pago or
// Stripe is only how it is collected: losing the subscription never reduces it.

export const BILLING_DAY = 5; // sales of a month are charged on the 5th of the next one
export const GRACE_DAYS = 5;
const ZONE = process.env.BILLING_TIME_ZONE ?? "America/Argentina/Buenos_Aires";

const monthOf = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit" });
/** The calendar month of an instant, e.g. "2026-11". */
export const periodOf = (at: number) => monthOf.format(at).slice(0, 7);

export function addMonths(period: string, n: number) {
  const [y, m] = period.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** When the installment for a month's sales is charged (noon UTC on billing day). */
export function dueAt(period: string) {
  const [y, m] = addMonths(period, 1).split("-").map(Number);
  return Date.UTC(y, m - 1, BILLING_DAY, 12);
}

/** The next billing day strictly after `now`. */
export function nextBilling(now = Date.now()) {
  const this_ = dueAt(addMonths(periodOf(now), -1));
  return this_ > now ? this_ : dueAt(periodOf(now));
}

/** A month's installment: the agreed share of sales, at least the minimum, never more than what is left. */
export function installmentFor(p: { salesCents: number; shareBps: number; minimumCents: number; remainingCents: number }) {
  const share = Math.round((Math.max(0, p.salesCents) * p.shareBps) / 10_000);
  return Math.max(0, Math.min(p.remainingCents, Math.max(share, p.minimumCents)));
}

export type InstallmentState = "paid" | "partial" | "due" | "overdue";

/** Money collected covers the oldest installments first. */
export function allocate<T extends { amount_cents: number; due_at: number }>(installments: T[], collectedCents: number, now = Date.now()) {
  let left = collectedCents;
  return installments.map((i) => {
    const paid = Math.max(0, Math.min(left, i.amount_cents));
    left -= paid;
    const late = now > i.due_at + GRACE_DAYS * 86_400_000;
    const state: InstallmentState = paid >= i.amount_cents ? "paid" : late ? "overdue" : paid > 0 ? "partial" : "due";
    return { ...i, paid_cents: paid, state };
  });
}

/**
 * Can the business carry the debt? Coverage is the average monthly share of
 * the last three full months over the minimum payment.
 */
export function solvency(p: { recentSalesCents: number[]; shareBps: number; minimumCents: number; remainingCents: number; overdue: number }) {
  const months = p.recentSalesCents.slice(-3);
  const average = months.length ? months.reduce((a, b) => a + b, 0) / months.length : null;
  const share = average === null ? null : (average * p.shareBps) / 10_000;
  const coverage = share === null || p.minimumCents === 0 ? null : share / p.minimumCents;
  const pace = Math.max(share ?? 0, p.minimumCents);
  return {
    averageSalesCents: average === null ? null : Math.round(average),
    coverage,
    monthsLeft: p.remainingCents === 0 ? 0 : pace > 0 ? Math.ceil(p.remainingCents / pace) : null,
    level: p.overdue > 0 || (coverage !== null && coverage < 0.8) ? "at-risk" : coverage === null ? "unknown" : coverage < 1.1 ? "tight" : "healthy",
  } as const;
}

export type Standing = "setup" | "current" | "late" | "breach" | "repaid";

/** Where the company stands. Derived every time, so no request can set it. */
export function standing(p: {
  remainingCents: number; accepted: boolean; overdue: number;
  mandate: "none" | "pending" | "authorized" | "broken"; connection: "none" | "connected" | "revoked";
}): Standing {
  if (p.remainingCents <= 0) return "repaid";
  if (p.mandate === "broken" || p.connection === "revoked") return "breach";
  if (p.overdue > 0) return "late";
  return p.accepted && p.mandate === "authorized" && p.connection === "connected" ? "current" : "setup";
}
