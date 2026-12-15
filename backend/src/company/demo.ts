// The demo control panel's API (frontend/demo.html), only when DEMO_KEY is set.
// It does what the real world would do over a month, for companies whose id
// starts with "demo-": a customer's purchase, and "a month later", the month's
// close and the subscription's charge. The charge is simulated; everything
// after it (the installment, the deposit into the vault on preprod) is the
// real code path.
import { Hono } from "hono";

import { companies } from "../db.js";
import { open } from "./auth.js";
import { collectionsOf, positionOf, pushAmount, rate, recordCharge, salesByMonth, syncSales } from "./billing.js";
import { mandateOf, many, one, record, run } from "./db.js";
import { refreshCompany, world } from "./jobs.js";
import { dueAt, installmentFor, periodOf } from "./obligation.js";
import { request, toMinor } from "./rails/http.js";
import { rails } from "./rails/index.js";
import { settle } from "./settlement.js";

const FEE = 0.04; // roughly what Mercado Pago keeps from a subscription charge
const progress = new Map<string, { running: boolean; step: string; error?: string }>();

const demoCompany = (id: string) => {
  const row = companies.get(id);
  if (!id.startsWith("demo-") || !row) throw new Error("No such demo company.");
  return row;
};

function status(id: string) {
  const row = demoCompany(id);
  const p = positionOf(id);
  const period = periodOf(Date.now());
  const month = salesByMonth(id, 1).find((m) => m.period === period);
  return {
    id, name: row.company, noteId: row.note_id,
    login: one<{ email: string }>("select email from company_users where company_id = ?", id)?.email ?? null,
    standing: p?.standing ?? null,
    accepted: !!p?.facility.accepted_at,
    connection: p?.connections.find((c) => c.rail === "mercadopago")?.status ?? "none",
    subscription: p?.mandate ? { status: p.mandate.status, amountMinor: p.mandate.amount_minor, currency: p.mandate.currency } : null,
    salesThisMonthCents: month?.knownCents ?? 0,
    sales: many<{ at: number; status: string; gross_minor: number; currency: string; description: string }>(
      "select at, status, gross_minor, currency, description from customer_payments where company_id = ? order by at desc limit 5", id),
    remainingCents: p?.remainingCents ?? null, totalCents: p?.facility.total_due_cents ?? null,
    installments: p?.installments.map((i) => ({ period: i.period, amountCents: i.amount_cents, salesCents: i.sales_cents, state: i.state })) ?? [],
    charges: collectionsOf(id).map((c) => ({ id: c.id, state: c.state, usdCents: c.usd_cents, creditedCents: c.credited_cents, cardanoTx: c.cardano_tx })),
    progress: progress.get(id) ?? null,
  };
}

type Item = { title: string; quantity: number; unit_price: number };

/** What each demo company sells in its shop (frontend/shop.html). Prices in pesos, only ever read from here. */
const SHOPS: Record<string, { tagline: string; products: { id: string; icon: string; name: string; price: number }[] }> = {
  "demo-hoy": { tagline: "Pan y facturas del día", products: [
    { id: "medialunas", icon: "🥐", name: "Media docena de medialunas", price: 3500 },
    { id: "pan", icon: "🍞", name: "Pan de campo", price: 2800 },
    { id: "baguette", icon: "🥖", name: "Baguette", price: 1500 },
    { id: "torta", icon: "🍰", name: "Porción de torta", price: 4200 },
    { id: "galletitas", icon: "🍪", name: "Galletitas caseras", price: 2200 },
    { id: "cafe", icon: "☕", name: "Café con leche", price: 2500 },
  ] },
  "demo-manana": { tagline: "Tu almacén de siempre", products: [
    { id: "queso", icon: "🧀", name: "Queso de campo", price: 4800 },
    { id: "huevos", icon: "🥚", name: "Docena de huevos", price: 3600 },
    { id: "leche", icon: "🥛", name: "Leche entera", price: 1600 },
    { id: "miel", icon: "🍯", name: "Miel pura", price: 4200 },
    { id: "manzanas", icon: "🍎", name: "Manzanas, 1 kg", price: 2400 },
    { id: "fideos", icon: "🍝", name: "Fideos frescos", price: 2900 },
  ] },
  "demo-ensayo": { tagline: "Abierto todo el día", products: [
    { id: "chocolate", icon: "🍫", name: "Chocolate", price: 2500 },
    { id: "jugo", icon: "🧃", name: "Jugo de naranja", price: 1500 },
    { id: "sandwich", icon: "🥪", name: "Sándwich de jamón y queso", price: 4500 },
    { id: "helado", icon: "🍦", name: "Helado", price: 2800 },
  ] },
};

/** The items of a cart, with the shop's own names and prices. */
function cart(id: string, quantities: unknown): Item[] {
  const asked = (quantities ?? {}) as Record<string, unknown>;
  const items = (SHOPS[id]?.products ?? []).flatMap((x) => {
    const quantity = Object.hasOwn(asked, x.id) ? Number(asked[x.id]) : 0;
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > 20) throw new Error("Revisá las cantidades del carrito.");
    return quantity ? [{ title: x.name, quantity, unit_price: x.price }] : [];
  });
  if (!items.length) throw new Error("El carrito está vacío.");
  return items;
}

/** A checkout link to the company's own Mercado Pago account: a customer's purchase. */
async function sale(id: string, bought: Item[]) {
  demoCompany(id);
  const conn = positionOf(id)?.connections.find((c) => c.rail === "mercadopago" && c.status === "connected");
  if (!conn) throw new Error("Connect the company's Mercado Pago account in the portal first.");
  // Mercado Pago refuses test buyers on a checkout made through OAuth by a real
  // account's app ("Invalid users involved"), so the test seller's own token makes it.
  const own = process.env.DEMO_SELLER_ACCESS_TOKEN?.trim() ?? "";
  if (own && !own.endsWith(`-${conn.account_id}`)) throw new Error(`Connect the company with the test seller ${own.split("-").at(-1)}: it is connected to ${conn.account_id}.`);
  const back = `${(process.env.APP_URL ?? "").replace(/\/$/, "")}/paid.html?shop=${id}`;
  const r = await request<{ init_point: string }>("Mercado Pago", "https://api.mercadopago.com/checkout/preferences", {
    method: "POST",
    headers: { Authorization: `Bearer ${own || open(conn.access_token)}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      items: bought.map((x) => ({ ...x, currency_id: "ARS" })),
      back_urls: { success: back, failure: back, pending: back }, auto_return: "approved", external_reference: `demo-sale-${id}`,
    }),
  });
  return r.init_point;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** "A month later": the month closes, the subscription charges it, and the money goes to the vault. */
async function month(id: string) {
  const set = (step: string) => progress.set(id, { running: true, step });
  const p = positionOf(id);
  if (!p?.facility.accepted_at) throw new Error("Accept the terms in the portal first.");
  const m = mandateOf(id);
  if (m?.status !== "authorized") throw new Error("Authorize the monthly payment in the portal first.");
  const period = periodOf(Date.now());
  const charged = `demo-${id}-${period}`;

  set("Reading this month's sales from Mercado Pago");
  for (const c of p.connections) if (c.status === "connected") await syncSales(c);

  if (!one("select 1 from installments where company_id = ? and period = ?", id, period)) {
    set("Closing the month");
    const sales = salesByMonth(id, 24).find((x) => x.period === period);
    const q = positionOf(id)!;
    const amount = installmentFor({ salesCents: sales?.knownCents ?? 0, shareBps: q.facility.share_bps, minimumCents: q.facility.minimum_cents,
      remainingCents: q.remainingCents - q.inTransitCents - q.outstandingCents });
    run("insert into installments (company_id, period, sales_cents, amount_cents, due_at) values (?, ?, ?, ?, ?)", id, period, sales?.knownCents ?? 0, amount, dueAt(period));
    record(id, "installment", `${period}: $${(amount / 100).toFixed(2)}`);
    set("Setting the subscription's next charge in Mercado Pago");
    try {
      await pushAmount(id);
    } catch (e) {
      console.error("demo amount:", e instanceof Error ? e.message : e);
    }
  }

  if (!one("select 1 from collections where external_id = ?", charged)) {
    set("Mercado Pago charges the subscription (simulated)");
    const owed = positionOf(id)!.outstandingCents;
    if (owed > 0) {
      const mandate = mandateOf(id)!;
      const fx = rate(mandate.currency) ?? mandate.fx;
      const gross = toMinor((owed / 100) * fx, mandate.currency);
      recordCharge(mandate, { externalId: charged, subscriptionId: mandate.subscription_id ?? mandate.external_id, at: dueAt(period),
        currency: mandate.currency, grossMinor: gross, netMinor: Math.round(gross * (1 - FEE)) }, 1);
    }
  }

  const c = one<{ id: number }>("select id from collections where external_id = ?", charged);
  for (let i = 0; c && i < 40; i++) {
    const state = one<{ state: string }>("select state from collections where id = ?", c.id)!.state;
    if (state === "deposited") break;
    if (state === "review") throw new Error("The deposit went to review. Check the server log.");
    set({ collected: "Converting to digital dollars", bridged: "Depositing into the investors' vault on Cardano", depositing: "Waiting for Cardano to confirm the deposit" }[state] ?? state);
    await settle(world());
    if (one<{ state: string }>("select state from collections where id = ?", c.id)!.state === state) await wait(8_000);
  }
  await refreshCompany(id).catch(() => undefined);
  progress.set(id, { running: false, step: "Done: investors can collect it in the app" });
}

/** Frees the company's Mercado Pago account for the next demo, and stops its subscription. */
async function release(id: string) {
  demoCompany(id);
  const m = mandateOf(id);
  if (m && (m.status === "authorized" || m.status === "pending")) {
    await rails[m.rail].endMandate(m).catch((e) => console.error("demo release:", e instanceof Error ? e.message : e));
    run("update mandates set status = 'completed' where id = ?", m.id);
  }
  run("delete from connections where company_id = ?", id);
  record(id, "account", "Demo finished: Mercado Pago account released");
}

/**
 * Back to how the company started, to run the demo again: terms not accepted,
 * nothing connected, no sales or charges. The note and what investors were
 * already paid stay on-chain; what was paid still counts against the debt.
 */
async function reset(id: string) {
  await release(id);
  if (progress.get(id)?.running) throw new Error("Wait for the month to finish.");
  run("delete from customer_payments where company_id = ?", id);
  run("delete from installments where company_id = ?", id);
  run("delete from collections where company_id = ? and state != 'deposited'", id);
  run("update facilities set terms_version = null, accepted_at = null, accepted_by = null, accepted_ip = null where company_id = ?", id);
  run("delete from company_events where company_id = ? and (kind not in ('account', 'deposit') or detail like 'Demo finished%')", id);
  progress.delete(id);
}

export const demoRoutes = new Hono();

// The shop is what a customer sees, so it needs no key. It only exists on a server with the panel.
demoRoutes.get("/demo-api/shop/:id", (c) => {
  const id = c.req.param("id");
  if (!process.env.DEMO_KEY?.trim() || !Object.hasOwn(SHOPS, id) || !companies.get(id)) return c.json({ error: "Esta tienda no existe." }, 404);
  const connected = !!positionOf(id)?.connections.some((x) => x.rail === "mercadopago" && x.status === "connected");
  return c.json({ name: demoCompany(id).company, ...SHOPS[id], open: connected });
});
demoRoutes.post("/demo-api/shop/:id/checkout", async (c) => {
  const id = c.req.param("id");
  if (!process.env.DEMO_KEY?.trim() || !Object.hasOwn(SHOPS, id)) return c.json({ error: "Esta tienda no existe." }, 404);
  const { items } = (await c.req.json().catch(() => ({}))) as { items?: unknown };
  return c.json({ url: await sale(id, cart(id, items)) });
});

demoRoutes.use("/demo-api/*", async (c, next) => {
  const key = process.env.DEMO_KEY?.trim();
  if (!key || c.req.header("x-demo-key") !== key) return c.json({ error: "Not found." }, 404);
  await next();
});
demoRoutes.onError((e, c) => c.json({ error: e instanceof Error ? e.message : String(e) }, 400));

demoRoutes.get("/demo-api/companies", (c) =>
  c.json(companies.all().filter((x) => x.id.startsWith("demo-")).map((x) => status(x.id))));
demoRoutes.post("/demo-api/:id/sync", async (c) => {
  const id = demoCompany(c.req.param("id")) && c.req.param("id");
  await refreshCompany(id);
  return c.json(status(id));
});
demoRoutes.post("/demo-api/:id/month", (c) => {
  const id = c.req.param("id");
  demoCompany(id);
  if (progress.get(id)?.running) return c.json({ ok: true });
  progress.set(id, { running: true, step: "Starting" });
  void month(id).catch((e) => progress.set(id, { running: false, step: "Stopped", error: e instanceof Error ? e.message : String(e) }));
  return c.json({ ok: true });
});
demoRoutes.post("/demo-api/:id/reset", async (c) => {
  await reset(c.req.param("id"));
  return c.json({ ok: true });
});
demoRoutes.post("/demo-api/:id/release", async (c) => {
  await release(c.req.param("id"));
  return c.json({ ok: true });
});
