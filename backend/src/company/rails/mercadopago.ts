// Mercado Pago. Sales are read from the company's account through OAuth with
// PKCE; the debt is a `preapproval` (subscription) to Meridian's account whose
// amount is updated before each billing day.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import type { Mandate } from "../db.js";
import { BILLING_DAY } from "../obligation.js";
import { fromMinor, request, toMinor } from "./http.js";
import type { PaymentRail, Signal, Tokens } from "./types.js";

const API = "https://api.mercadopago.com";
const env = (k: string) => process.env[k]?.trim() ?? "";
const mp = <T = any>(method: string, path: string, o: { token?: string; body?: unknown; key?: string } = {}) =>
  request<T>("Mercado Pago", API + path, {
    method,
    headers: {
      Authorization: `Bearer ${o.token ?? env("MERCADOPAGO_ACCESS_TOKEN")}`, "Content-Type": "application/json",
      ...(o.key ? { "X-Idempotency-Key": o.key } : {}),
    },
    ...(o.body ? { body: JSON.stringify(o.body) } : {}),
  });

async function tokenRequest(body: Record<string, string>): Promise<Tokens> {
  const r = await request<any>("Mercado Pago", `${API}/oauth/token`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: env("MERCADOPAGO_CLIENT_ID"), client_secret: env("MERCADOPAGO_CLIENT_SECRET"), ...body }),
  });
  return {
    accountId: String(r.user_id), accessToken: r.access_token, refreshToken: r.refresh_token ?? null,
    expiresAt: r.expires_in ? Date.now() + r.expires_in * 1000 : null,
  };
}

const STATUS: Record<string, "paid" | "pending" | "failed" | "refunded" | "disputed"> = {
  approved: "paid", pending: "pending", in_process: "pending", authorized: "pending", in_mediation: "disputed",
  rejected: "failed", cancelled: "failed", refunded: "refunded", charged_back: "disputed",
};
const mandateStatus = (s: string): Mandate["status"] => (s === "authorized" ? "authorized" : s === "pending" ? "pending" : "broken");

export const mercadoPagoRail: PaymentRail = {
  id: "mercadopago", name: "Mercado Pago", currency: "ARS",
  configured: () => !!env("MERCADOPAGO_ACCESS_TOKEN"),
  ready: () => ["MERCADOPAGO_ACCESS_TOKEN", "MERCADOPAGO_CLIENT_ID", "MERCADOPAGO_CLIENT_SECRET", "MERCADOPAGO_WEBHOOK_SECRET"].every((k) => env(k)),

  authorizeUrl: ({ state, verifier, redirectUri }) => `https://auth.mercadopago.com/authorization?${new URLSearchParams({
    client_id: env("MERCADOPAGO_CLIENT_ID"), response_type: "code", platform_id: "mp", state, redirect_uri: redirectUri,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
  })}`,
  exchange: ({ code, verifier, redirectUri }) => tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: verifier }),
  refresh: (refreshToken) => tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken }),

  accountEmail: async (token) => (await mp<{ email?: string }>("GET", "/users/me", { token })).email || null,

  async payments({ account_id, token }, since) {
    const out = [];
    for (let offset = 0; ; ) {
      const page: any = await mp("GET", `/v1/payments/search?${new URLSearchParams({
        sort: "date_created", criteria: "asc", range: "date_created", begin_date: new Date(since).toISOString(), end_date: "NOW",
        "collector.id": account_id, limit: "100", offset: String(offset),
      })}`, { token });
      for (const p of page.results) {
        if (String(p.collector_id ?? p.collector?.id ?? account_id) !== account_id) continue; // a purchase, not a sale
        out.push({
          rail: "mercadopago" as const, external_id: String(p.id), at: Date.parse(p.date_created), status: STATUS[p.status] ?? "pending",
          gross_minor: toMinor(p.transaction_amount, p.currency_id), refunded_minor: toMinor(p.transaction_amount_refunded ?? 0, p.currency_id),
          currency: p.currency_id, description: String(p.description ?? "Payment").slice(0, 80),
        });
      }
      offset += page.results.length;
      if (!page.results.length || offset >= page.paging.total) return out;
    }
  },

  async createMandate(p) {
    const r = await mp("POST", "/preapproval", {
      key: p.key,
      body: {
        reason: "Meridian: pago mensual según ventas", external_reference: p.companyId, payer_email: p.email, back_url: p.returnUrl, status: "pending",
        auto_recurring: {
          frequency: 1, frequency_type: "months", billing_day: BILLING_DAY, billing_day_proportional: false,
          start_date: new Date(p.startsAt).toISOString(), transaction_amount: fromMinor(p.amountMinor, p.currency), currency_id: p.currency,
        },
      },
    });
    return { externalId: r.id, subscriptionId: r.id, url: r.init_point };
  },
  async setAmount(m, amountMinor) {
    await mp("PUT", `/preapproval/${m.external_id}`, { body: { auto_recurring: { transaction_amount: fromMinor(amountMinor, m.currency), currency_id: m.currency } } });
  },
  async endMandate(m) { await mp("PUT", `/preapproval/${m.external_id}`, { body: { status: "cancelled" } }); },
  async mandateStatus(m) { return { status: mandateStatus((await mp("GET", `/preapproval/${m.external_id}`)).status), subscriptionId: m.external_id }; },

  verify({ raw, headers, url }) {
    const parts = Object.fromEntries((headers.get("x-signature") ?? "").split(",").map((x) => x.trim().split("=", 2)));
    const dataId = url.searchParams.get("data.id"), requestId = headers.get("x-request-id");
    const secret = env("MERCADOPAGO_WEBHOOK_SECRET");
    if (!secret || !/^\d+$/.test(parts.ts ?? "") || !dataId) return null;
    const ms = Number(parts.ts) * (parts.ts.length > 11 ? 1 : 1000);
    if (Math.abs(Date.now() - ms) > 300_000) return null;
    const expected = createHmac("sha256", secret).update(`id:${dataId.toLowerCase()};${requestId ? `request-id:${requestId};` : ""}ts:${parts.ts};`).digest();
    const got = Buffer.from(parts.v1 ?? "", "hex");
    if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null;
    const body = JSON.parse(raw);
    // Only data.id is signed, so nothing else in the body is trusted.
    return { type: body.type ?? url.searchParams.get("type"), data: { id: dataId } };
  },
  async interpret(e): Promise<Signal> {
    const id = encodeURIComponent(e.data.id);
    if (e.type === "subscription_preapproval") {
      const p = await mp("GET", `/preapproval/${id}`);
      return { kind: "mandate", externalId: p.id, subscriptionId: p.id, status: mandateStatus(p.status) };
    }
    if (e.type === "subscription_authorized_payment") {
      const a = await mp("GET", `/authorized_payments/${id}`);
      if (a.payment?.status === "rejected") return { kind: "charge-failed", subscriptionId: a.preapproval_id };
      if (a.payment?.status !== "approved") return { kind: "ignore" };
      const p = await mp("GET", `/v1/payments/${encodeURIComponent(a.payment.id)}`);
      const net = p.transaction_details?.net_received_amount;
      if (p.status !== "approved" || typeof net !== "number") throw new Error("Mercado Pago has not settled this charge yet.");
      return {
        kind: "charge",
        charge: {
          externalId: String(p.id), subscriptionId: a.preapproval_id, at: Date.parse(p.date_approved), currency: p.currency_id,
          grossMinor: toMinor(p.transaction_amount, p.currency_id), netMinor: toMinor(net, p.currency_id),
        },
      };
    }
    // mp-connect bodies are not signed: the sync finds out with the account's own token.
    return { kind: "ignore" };
  },
};
