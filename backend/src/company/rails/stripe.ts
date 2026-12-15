// Stripe. Sales are read from the company's own account through Connect OAuth;
// the debt is a subscription on Meridian's account priced at one dollar, whose
// quantity is set, before each billing day, to the dollars due (rounded up; the
// excess counts towards the next installment).
import { createHmac, timingSafeEqual } from "node:crypto";

import type { Mandate } from "../db.js";
import { form, request } from "./http.js";
import type { PaymentRail, Signal } from "./types.js";

const VERSION = "2026-11-18.endive";
const env = (k: string) => process.env[k]?.trim() ?? "";

export function stripe<T = any>(method: "GET" | "POST" | "DELETE", path: string, body: Record<string, unknown> = {}, o: { account?: string; key?: string } = {}) {
  const data = form(body);
  return request<T>("Stripe", `https://api.stripe.com${path}${method === "GET" && data.size ? `?${data}` : ""}`, {
    method,
    headers: {
      Authorization: `Bearer ${env("STRIPE_SECRET_KEY")}`, "Stripe-Version": VERSION,
      ...(o.account ? { "Stripe-Account": o.account } : {}), ...(o.key ? { "Idempotency-Key": o.key } : {}),
    },
    ...(method === "GET" ? {} : { body: data }),
  });
}

const dollars = (minor: number) => Math.ceil(minor / 100);
const status = (s: string): Mandate["status"] =>
  s === "active" || s === "trialing" || s === "past_due" ? "authorized" : s === "incomplete" ? "pending" : "broken";
const idOf = (x: any): string | null => (typeof x === "string" ? x : x?.id ?? null);
const subscriptionOf = (invoice: any) => idOf(invoice?.parent?.subscription_details?.subscription ?? invoice?.subscription);

export const stripeRail: PaymentRail = {
  id: "stripe", name: "Stripe", currency: "USD",
  configured: () => !!env("STRIPE_SECRET_KEY"),
  ready: () => !!(env("STRIPE_SECRET_KEY") && env("STRIPE_CONNECT_CLIENT_ID") && env("STRIPE_WEBHOOK_SECRET") && env("STRIPE_CONNECT_WEBHOOK_SECRET")),

  authorizeUrl: ({ state, redirectUri }) =>
    `https://connect.stripe.com/oauth/authorize?${form({ response_type: "code", client_id: env("STRIPE_CONNECT_CLIENT_ID"), scope: "read_only", state, redirect_uri: redirectUri })}`,
  async exchange({ code }) {
    const r = await request<any>("Stripe", "https://connect.stripe.com/oauth/token", {
      method: "POST", body: form({ client_secret: env("STRIPE_SECRET_KEY"), grant_type: "authorization_code", code }),
    });
    // Calls use the platform key plus the account id, so the token is kept only as proof.
    return { accountId: r.stripe_user_id, accessToken: r.access_token ?? "-", refreshToken: null, expiresAt: null };
  },
  refresh: () => Promise.reject(new Error("Stripe connections do not expire.")),

  async payments({ account_id }, since) {
    const out = [];
    let after: string | undefined;
    for (;;) {
      const page: any = await stripe("GET", "/v1/charges", { limit: 100, created: { gte: Math.floor(since / 1000) }, starting_after: after }, { account: account_id });
      for (const c of page.data) out.push({
        rail: "stripe" as const, external_id: c.id as string, at: c.created * 1000,
        status: c.status === "failed" ? "failed" as const : c.status === "pending" ? "pending" as const
          : c.disputed ? "disputed" as const : c.refunded ? "refunded" as const : "paid" as const,
        gross_minor: c.amount_captured ?? c.amount, refunded_minor: c.amount_refunded ?? 0,
        currency: String(c.currency).toUpperCase(), description: String(c.description ?? "Payment").slice(0, 80),
      });
      if (!page.has_more || !page.data.length) return out;
      after = page.data.at(-1).id;
    }
  },

  async createMandate(p) {
    const customer = await stripe("POST", "/v1/customers", { email: p.email, name: p.companyName, metadata: { company_id: p.companyId } }, { key: `${p.key}-customer` });
    const session = await stripe("POST", "/v1/checkout/sessions", {
      mode: "subscription", customer: customer.id, success_url: p.returnUrl, cancel_url: p.returnUrl, client_reference_id: p.companyId,
      line_items: [{
        quantity: dollars(p.amountMinor),
        price_data: { currency: "usd", unit_amount: 100, recurring: { interval: "month" }, product_data: { name: "Meridian repayment, share of monthly sales" } },
      }],
      subscription_data: { billing_cycle_anchor: Math.floor(p.startsAt / 1000), proration_behavior: "none", metadata: { company_id: p.companyId } },
    }, { key: `${p.key}-checkout` });
    return { externalId: session.id, subscriptionId: null, url: session.url };
  },
  async setAmount(m, amountMinor) {
    const sub = await stripe("GET", `/v1/subscriptions/${m.subscription_id}`);
    await stripe("POST", `/v1/subscriptions/${m.subscription_id}`, { items: [{ id: sub.items.data[0].id, quantity: dollars(amountMinor) }], proration_behavior: "none" });
  },
  async endMandate(m) {
    if (m.subscription_id) await stripe("DELETE", `/v1/subscriptions/${m.subscription_id}`);
    else await stripe("POST", `/v1/checkout/sessions/${m.external_id}/expire`);
  },
  async mandateStatus(m) {
    if (m.subscription_id) return { status: status((await stripe("GET", `/v1/subscriptions/${m.subscription_id}`)).status), subscriptionId: m.subscription_id };
    const s = await stripe("GET", `/v1/checkout/sessions/${m.external_id}`, { expand: ["subscription"] });
    return { status: s.subscription ? status(s.subscription.status) : s.status === "expired" ? "broken" : "pending", subscriptionId: idOf(s.subscription) };
  },

  verify({ raw, headers }) {
    const parts = (headers.get("stripe-signature") ?? "").split(",").map((x) => x.split("=") as [string, string]);
    const t = parts.find(([k]) => k === "t")?.[1] ?? "";
    if (!/^\d+$/.test(t) || Math.abs(Date.now() / 1000 - Number(t)) > 300) return null;
    // Two endpoints: events of Meridian's account, and of connected accounts.
    const ok = [env("STRIPE_WEBHOOK_SECRET"), env("STRIPE_CONNECT_WEBHOOK_SECRET")].filter(Boolean).some((secret) => {
      const expected = createHmac("sha256", secret).update(`${t}.${raw}`).digest();
      return parts.some(([k, v]) => {
        const got = Buffer.from(k === "v1" ? v ?? "" : "", "hex");
        return got.length === expected.length && timingSafeEqual(got, expected);
      });
    });
    if (!ok) return null;
    return JSON.parse(raw);
  },
  async interpret(e): Promise<Signal> {
    if (e.type === "account.application.deauthorized") return { kind: "disconnected", accountId: e.account };
    if (e.account) return { kind: "ignore" }; // sales of connected accounts are read by the sync
    const o = e.data.object;
    if (e.type === "checkout.session.completed" && o.mode === "subscription")
      return { kind: "mandate", externalId: o.id, subscriptionId: idOf(o.subscription), status: "authorized" };
    if (e.type === "customer.subscription.updated" || e.type === "customer.subscription.deleted") {
      const now = await stripe("GET", `/v1/subscriptions/${o.id}`);
      return { kind: "mandate", externalId: o.id, subscriptionId: o.id, status: status(now.status) };
    }
    if (e.type === "invoice.payment_failed") {
      const subscriptionId = subscriptionOf(o);
      return subscriptionId ? { kind: "charge-failed", subscriptionId } : { kind: "ignore" };
    }
    if (e.type === "invoice.paid") {
      const invoice = await stripe("GET", `/v1/invoices/${o.id}`, { expand: ["payments"] });
      const subscriptionId = subscriptionOf(invoice);
      if (!subscriptionId || invoice.status !== "paid" || !(invoice.amount_paid > 0)) return { kind: "ignore" };
      const intent = idOf(invoice.payments?.data?.find((x: any) => x.status === "paid")?.payment?.payment_intent);
      if (!intent) throw new Error("The paid invoice has no payment to settle.");
      const pi = await stripe("GET", `/v1/payment_intents/${intent}`, { expand: ["latest_charge.balance_transaction"] });
      const net = pi.latest_charge?.balance_transaction?.net;
      if (!Number.isInteger(net)) throw new Error("Stripe has not settled this charge yet."); // the event is retried
      return { kind: "charge", charge: { externalId: invoice.id, subscriptionId, at: Date.now(), currency: "USD", grossMinor: invoice.amount_paid, netMinor: net } };
    }
    return { kind: "ignore" };
  },
};
