import { network } from "./setup.js";

import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { beforeEach, test } from "node:test";

const { invite, open, seal } = await import("../src/company/auth.js");
const billing = await import("../src/company/billing.js");
const { many, one, run } = await import("../src/company/db.js");
const { companyRoutes } = await import("../src/company/routes.js");
const { settle } = await import("../src/company/settlement.js");
const { TERMS_VERSION } = await import("../src/company/terms.js");
const { addMonths, dueAt, periodOf } = await import("../src/company/obligation.js");
type World = import("../src/company/settlement.js").World;

const ID = "mrd-014", OTHER = "mrd-021";
const ORIGIN = { origin: "http://localhost:5173", "content-type": "application/json" };
const post = (path: string, body: unknown = {}, headers: Record<string, string> = {}) =>
  companyRoutes.request(path, { method: "POST", body: JSON.stringify(body), headers: { ...ORIGIN, ...headers } });

beforeEach(() => {
  for (const t of ["facilities", "connections", "mandates", "customer_payments", "installments", "collections", "rates", "company_events", "company_users", "company_invites", "company_sessions", "oauth_states"]) run(`delete from ${t}`);
  for (const id of [ID, OTHER]) run("insert into facilities (company_id, total_due_cents, share_bps, minimum_cents, starts_on) values (?, 27500000, 1200, 1100000, ?)", id, addMonths(periodOf(Date.now()), -1));
  billing.setRate("ARS", 1000);
  network({});
});

async function signedIn(id = ID, email = "ana@sur.example") {
  const r = await post("/company/accept-invite", { token: invite(id, email), password: "correct horse battery" });
  assert.equal(r.status, 200);
  return { cookie: r.headers.get("set-cookie")!.split(";")[0] };
}
const dashboard = async (h: Record<string, string>) => (await companyRoutes.request("/company/dashboard", { headers: h })).json() as Promise<any>;

function mandate(status = "authorized", rail = "mercadopago") {
  run(`insert into mandates (company_id, rail, external_id, subscription_id, status, was_authorized, url, currency, amount_cents, amount_minor, fx, created_at)
    values (?, ?, 'sub1', 'sub1', ?, 1, '', ?, 1100000, 1100000000, ?, 1)`, ID, rail, status, rail === "stripe" ? "USD" : "ARS", rail === "stripe" ? 1 : 1000);
}
function connect() {
  run("update facilities set accepted_at = 1 where company_id = ?", ID);
  run("insert into connections (company_id, rail, account_id, access_token, status, synced_at) values (?, 'mercadopago', '77', ?, 'connected', ?)", ID, seal("token"), Date.now());
}

// ---------------------------------------------------------------- sign-in

test("sign-in: invitations work once, sessions end, and wrong passwords are refused", async () => {
  const raw = invite(ID, "Ana@Sur.example");
  assert.equal((await post("/company/accept-invite", { token: raw, password: "short" })).status, 400);
  assert.equal((await post("/company/accept-invite", { token: raw, password: "correct horse battery" })).status, 200);
  assert.equal((await post("/company/accept-invite", { token: raw, password: "another password!" })).status, 400);
  assert.equal((await post("/company/login", { email: "ana@sur.example", password: "nope" })).status, 401);
  const r = await post("/company/login", { email: "ana@sur.example", password: "correct horse battery" });
  assert.match(r.headers.get("set-cookie")!, /HttpOnly/);
  const h = { cookie: r.headers.get("set-cookie")!.split(";")[0] };
  assert.equal((await companyRoutes.request("/company/dashboard", { headers: h })).status, 200);
  await post("/company/logout", {}, h);
  assert.equal((await companyRoutes.request("/company/dashboard", { headers: h })).status, 401);
});

test("sign-in: guessing is limited", async () => {
  let last = 0;
  for (let i = 0; i < 9; i++) last = (await post("/company/login", { email: "guess@x.example", password: "x" })).status;
  assert.equal(last, 429);
});

test("sign-in: guessing from elsewhere can't lock a company out", async () => {
  await signedIn();
  process.env.TRUST_PROXY = "1";
  try {
    const from = (ip: string, password: string) => post("/company/login", { email: "ana@sur.example", password }, { "x-forwarded-for": `9.9.9.9, ${ip}` });
    for (let i = 0; i < 9; i++) await from("6.6.6.6", "wrong");
    assert.equal((await from("6.6.6.6", "correct horse battery")).status, 429);
    assert.equal((await from("1.2.3.4", "correct horse battery")).status, 200); // the company's own address
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await post("/company/login", { email: `x${i}@spray.example`, password: "x" }, { "x-forwarded-for": "7.7.7.7" })).status;
    assert.equal(last, 429); // many emails from one address
  } finally {
    delete process.env.TRUST_PROXY;
  }
});

test("sign-in: a new invitation cancels older ones, and never moves someone to another company", async () => {
  const old = invite(ID, "ana@sur.example");
  const fresh = invite(ID, "ana@sur.example");
  assert.equal((await post("/company/accept-invite", { token: old, password: "correct horse battery" })).status, 400);
  assert.equal((await post("/company/accept-invite", { token: fresh, password: "correct horse battery" })).status, 200);
  assert.throws(() => invite(OTHER, "ana@sur.example"), /another company/);
});

test("Update now reads only this company's accounts, at most once a minute", async () => {
  const h = await signedIn();
  connect();
  let reads = 0;
  network({ "GET https://api.mercadopago.com/v1/payments/search": () => { reads++; return { results: [], paging: { total: 0 } }; } });
  assert.equal((await post("/company/refresh", {}, h)).status, 200);
  assert.deepEqual(await (await post("/company/refresh", {}, h)).json(), { ok: true, wait: true });
  assert.equal(reads, 1);
});

test("requests are limited in size", async () => {
  const r = await companyRoutes.request("/webhooks/mercadopago", { method: "POST", body: "x".repeat(70_000), headers: { "content-type": "application/json" } });
  assert.equal(r.status, 413);
});

test("writes from another site are refused, and companies only see their own data", async () => {
  const h = await signedIn();
  assert.equal((await post("/company/terms", { version: TERMS_VERSION }, { ...h, origin: "https://evil.example" })).status, 403);
  run("insert into customer_payments values ('stripe', 'x', ?, ?, 'paid', 100, 0, 'USD', 'secret')", OTHER, Date.now());
  assert.ok(!JSON.stringify(await dashboard(h)).includes("secret"));
});

test("provider tokens are stored encrypted", () => {
  assert.notEqual(seal("abc"), seal("abc"));
  assert.equal(open(seal("abc")), "abc");
  const bad = Buffer.from(seal("abc"), "base64");
  bad[bad.length - 1] ^= 1;
  assert.throws(() => open(bad.toString("base64")));
});

// ------------------------------------------------------ the debt can't be cancelled

test("no route cancels the subscription, and closing the account needs the debt repaid", async () => {
  const h = await signedIn();
  connect();
  mandate();
  for (const [method, path] of [["DELETE", "/company/subscription/mercadopago"], ["POST", "/company/subscription/cancel"], ["POST", "/company/subscription/pause"], ["PUT", "/company/subscription/mercadopago"], ["DELETE", "/company/connect/mercadopago"]])
    assert.notEqual((await companyRoutes.request(path, { method, headers: { ...ORIGIN, ...h } })).status, 200, `${method} ${path}`);
  const r = await post("/company/close", {}, h);
  assert.equal(r.status, 409);
  assert.match(((await r.json()) as any).error, /275000\.00/);
  assert.equal(one<any>("select status from mandates").status, "authorized");
});

test("cancelling at the provider leaves the debt whole, in breach until a new subscription is active", async () => {
  const h = await signedIn();
  connect();
  mandate();
  billing.apply("mercadopago", { kind: "mandate", externalId: "sub1", subscriptionId: "sub1", status: "broken" });
  let d = await dashboard(h);
  assert.equal(d.standing, "breach");
  assert.equal(d.loan.remainingCents, 27_500_000);
  network({ "POST https://api.mercadopago.com/preapproval": () => ({ id: "sub2", init_point: "https://mp/2" }) });
  assert.deepEqual(await (await post("/company/subscription/mercadopago", {}, h)).json(), { url: "https://mp/2" });
  assert.equal((await dashboard(h)).standing, "breach"); // a link is not a subscription
  billing.apply("mercadopago", { kind: "mandate", externalId: "sub2", subscriptionId: "sub2", status: "authorized" });
  d = await dashboard(h);
  assert.equal(d.standing, "current");
  network({});
  assert.equal((await post("/company/subscription/mercadopago", {}, h)).status, 409); // never two at once
});

test("losing access to the sales account is a breach, and the minimum is still due", async () => {
  connect();
  mandate();
  network({ "GET https://api.mercadopago.com/v1/payments/search": () => Response.json({ message: "invalid token" }, { status: 401 }) });
  await billing.syncSales(billing.positionOf(ID)!.connections[0]);
  billing.closeMonths(ID);
  const p = billing.positionOf(ID)!;
  assert.equal(p.standing, "breach");
  assert.equal(p.installments[0].amount_cents, 1_100_000);
});

// ------------------------------------------------------------------ billing

test("a month is closed once, from net sales, and the subscription charges it with arrears", async () => {
  connect();
  mandate();
  const last = addMonths(periodOf(Date.now()), -1);
  const at = Date.parse(`${last}-15T12:00:00Z`);
  const add = (id: string, status: string, gross: number, refunded = 0) => run("insert into customer_payments values ('mercadopago', ?, ?, ?, ?, ?, ?, 'ARS', '')", id, ID, at, status, gross, refunded);
  add("a", "paid", 20_000_000_000); // ARS 200M = $200,000
  add("b", "paid", 5_000_000_000, 5_000_000_000);
  add("c", "disputed", 9_000_000_000);
  add("d", "failed", 9_000_000_000);
  billing.closeMonths(ID);
  billing.closeMonths(ID);
  assert.deepEqual(many<any>("select period, sales_cents, amount_cents from installments").map((x) => ({ ...x })), [{ period: last, sales_cents: 20_000_000, amount_cents: 2_400_000 }]);
  run("insert into installments (company_id, period, amount_cents, due_at) values (?, '2020-01', 100000, 0)", ID);
  const calls = network({ "PUT https://api.mercadopago.com/preapproval/sub1": () => ({}) });
  await billing.pushAmount(ID);
  await billing.pushAmount(ID);
  assert.equal(calls.length, 1);
  assert.equal(JSON.parse(calls[0].body).auto_recurring.transaction_amount, 25_000_000); // $25,000 at 1000
});

// The 1st and the 4th of this month, in Buenos Aires: before and after closing day (the 3rd).
const thisMonth = () => periodOf(Date.now());
const onDay = (day: number) => Date.parse(`${thisMonth()}-0${day}T15:00:00Z`);

test("a month waits for its sales and rates until the 3rd, then the minimum is due", () => {
  connect();
  mandate();
  const last = addMonths(thisMonth(), -1);
  run("update connections set synced_at = ?", Date.parse(`${last}-20T12:00:00Z`)); // not read to the end
  billing.closeMonths(ID, onDay(1));
  assert.equal(many("select * from installments").length, 0);
  billing.closeMonths(ID, onDay(4));
  const i = one<any>("select * from installments");
  assert.equal(i.amount_cents, 1_100_000);
  assert.equal(i.sales_cents, null);
  assert.match(one<any>("select detail from company_events where kind = 'installment'").detail, /could not be read/);
});

test("sales in a currency without a rate never block the month, and never lower it below the minimum", () => {
  connect();
  mandate();
  run("update connections set synced_at = ?", Date.now());
  const at = Date.parse(`${addMonths(thisMonth(), -1)}-15T12:00:00Z`);
  run("insert into customer_payments values ('mercadopago', 'a', ?, ?, 'paid', 20000000000, 0, 'ARS', '')", ID, at); // $200,000
  run("insert into customer_payments values ('stripe', 'b', ?, ?, 'paid', 100000, 0, 'EUR', '')", ID, at);
  billing.closeMonths(ID, onDay(1));
  assert.equal(many("select * from installments").length, 0);
  billing.closeMonths(ID, onDay(4));
  assert.equal(one<any>("select amount_cents from installments").amount_cents, 2_400_000); // 12% of what could be counted
  assert.match(one<any>("select detail from company_events where kind = 'installment'").detail, /EUR/);
});

test("a month closed after billing day is due on the next one, not late", () => {
  connect();
  mandate();
  const p = addMonths(thisMonth(), -2);
  const now = Date.parse(`${addMonths(p, 1)}-10T15:00:00Z`);
  run("update facilities set starts_on = ? where company_id = ?", p, ID);
  run("update connections set synced_at = ?", now);
  billing.closeMonths(ID, now);
  const i = one<any>("select due_at from installments where period = ?", p);
  assert.equal(new Date(i.due_at).getUTCDate(), 5);
  assert.ok(i.due_at > now);
});

test("the subscription follows the exchange rate, and a charge counts at the day's rate", async () => {
  connect();
  mandate(); // $11,000 at 1000 ARS
  run("insert into installments (company_id, period, amount_cents, due_at) values (?, ?, 1100000, ?)", ID, addMonths(thisMonth(), -1), Date.now() + 86_400_000);
  const calls = network({ "PUT https://api.mercadopago.com/preapproval/sub1": () => ({}) });
  await billing.pushAmount(ID);
  assert.equal(calls.length, 0); // same debt, same rate
  billing.setRate("ARS", 1005);
  await billing.pushAmount(ID);
  assert.equal(calls.length, 0); // moved less than 1%
  billing.setRate("ARS", 1500);
  await billing.pushAmount(ID);
  assert.equal(JSON.parse(calls[0].body).auto_recurring.transaction_amount, 16_500_000);
  billing.recordCharge(one<any>("select * from mandates where id = (select max(id) from mandates)") ?? one<any>("select * from mandates"),
    { externalId: "p1", subscriptionId: "sub1", at: Date.now(), currency: "ARS", grossMinor: 1_100_000_000, netMinor: 1_050_000_000 });
  assert.equal(one<any>("select usd_cents from collections").usd_cents, 733_333); // ARS 11M is $7,333 now, not $11,000
});

test("once everything owed is collected, the subscription stops charging", async () => {
  const h = await signedIn();
  connect();
  mandate();
  run("update facilities set total_due_cents = 1100000 where company_id = ?", ID);
  run("insert into installments (company_id, period, amount_cents, due_at) values (?, ?, 1100000, 1)", ID, addMonths(thisMonth(), -1));
  billing.recordCharge(one<any>("select * from mandates"), { externalId: "last", subscriptionId: "sub1", at: Date.now(), currency: "ARS", grossMinor: 1_100_000_000, netMinor: 1_050_000_000 });
  const calls = network({ "PUT https://api.mercadopago.com/preapproval/sub1": () => ({}) });
  await billing.pushAmount(ID);
  assert.equal(JSON.parse(calls[0].body).status, "cancelled");
  assert.equal(one<any>("select status from mandates").status, "completed");
  const d = await dashboard(h);
  assert.equal(d.standing, "current"); // collected, on its way to investors
  assert.equal((await post("/company/close", {}, h)).status, 409); // not repaid until it arrives
});

// ------------------------------------------------------------ notifications

const mpHook = (id: string, type: string, secret = "mpsecret", ts = Math.floor(Date.now() / 1000)) => {
  // Mercado Pago signs alphanumeric ids in lower case.
  const v1 = createHmac("sha256", secret).update(`id:${id.toLowerCase()};request-id:req1;ts:${ts};`).digest("hex");
  return companyRoutes.request(`/webhooks/mercadopago?data.id=${id}&type=${type}`, {
    method: "POST", body: JSON.stringify({ type, data: { id } }), headers: { "x-signature": `ts=${ts},v1=${v1}`, "x-request-id": "req1" },
  });
};

test("Mercado Pago: a charge notified twice is recorded once, and forged or old notices are refused", async () => {
  mandate();
  network({
    "/authorized_payments/9": () => ({ preapproval_id: "sub1", payment: { id: 500, status: "approved" } }),
    "/v1/payments/500": () => ({ id: 500, status: "approved", date_approved: "2026-12-05T12:00:00Z", currency_id: "ARS", transaction_amount: 11_000_000, transaction_details: { net_received_amount: 10_500_000 } }),
  });
  assert.equal((await mpHook("9", "subscription_authorized_payment", "wrong")).status, 401);
  assert.equal((await mpHook("9", "subscription_authorized_payment", "mpsecret", Math.floor(Date.now() / 1000) - 3600)).status, 401);
  assert.equal((await mpHook("9", "subscription_authorized_payment")).status, 200);
  assert.equal((await mpHook("9", "subscription_authorized_payment")).status, 200);
  const rows = many<any>("select * from collections");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].usd_cents, 1_100_000);
  assert.equal(rows[0].net_minor, 1_050_000_000);
});

test("Mercado Pago: notices with upper-case ids pass the signature check", async () => {
  network({ "/preapproval/AB9": () => ({ id: "AB9", status: "authorized" }) });
  assert.equal((await mpHook("AB9", "subscription_preapproval")).status, 200);
});

const stripeHook = (event: unknown, secret = "whsec_a") => {
  const raw = JSON.stringify(event), t = Math.floor(Date.now() / 1000);
  return companyRoutes.request("/webhooks/stripe", { method: "POST", body: raw, headers: { "stripe-signature": `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex")}` } });
};

test("Stripe: a paid invoice is recorded with what is left after fees; a cancelled subscription is a breach", async () => {
  connect();
  mandate("authorized", "stripe");
  network({
    "/v1/invoices/in_1": () => ({ id: "in_1", status: "paid", amount_paid: 1_100_000, parent: { subscription_details: { subscription: "sub1" } }, payments: { data: [{ status: "paid", payment: { payment_intent: "pi_1" } }] } }),
    "/v1/payment_intents/pi_1": () => ({ latest_charge: { balance_transaction: { net: 1_068_000 } } }),
    "/v1/subscriptions/sub1": () => ({ status: "canceled" }),
  });
  const paid = { type: "invoice.paid", data: { object: { id: "in_1" } } };
  assert.equal((await stripeHook(paid, "bad")).status, 401);
  assert.equal((await stripeHook(paid)).status, 200);
  assert.equal(one<any>("select net_minor from collections").net_minor, 1_068_000);
  await stripeHook({ type: "customer.subscription.deleted", data: { object: { id: "sub1" } } });
  assert.equal(billing.positionOf(ID)!.standing, "breach");
  // An event of a connected account can't pass for one of Meridian's.
  await stripeHook({ ...paid, account: "acct_x", data: { object: { id: "in_2" } } }, "whsec_b");
  assert.equal(many("select * from collections").length, 1);
});

test("OAuth: the state is bound to the company and used once", async () => {
  const h = await signedIn();
  const other = await signedIn(OTHER, "eva@andina.example");
  connect();
  run("delete from connections");
  const { url } = (await (await post("/company/connect/mercadopago", {}, h)).json()) as any;
  const u = new URL(url);
  assert.equal(u.searchParams.get("code_challenge_method"), "S256");
  const back = (headers: Record<string, string>) => companyRoutes.request(`/company/connect/mercadopago/callback?code=c&state=${u.searchParams.get("state")}`, { headers });
  network({ "POST https://api.mercadopago.com/oauth/token": () => ({ user_id: 77, access_token: "t", refresh_token: "r", expires_in: 100 }), "GET https://api.mercadopago.com": () => ({ results: [], paging: { total: 0 } }) });
  assert.match((await back(other)).headers.get("location")!, /failed/);
  assert.equal(many("select * from connections").length, 0);
});

// --------------------------------------------------------------- settlement

const charge = (net = 1_000_000_000, externalId = "p1") => billing.recordCharge(one<any>("select * from mandates"), { externalId, subscriptionId: "sub1", at: Date.now(), currency: "ARS", grossMinor: 1_100_000_000, netMinor: net });
const state = () => one<any>("select * from collections");
const fake = (o: Partial<World> = {}): World => ({
  simulated: false, rampOrders: async () => [], payoutUsd: async () => "po_1",
  bridge: async (_a, signed) => signed("0xabc"), bridgeStatus: async () => "confirmed",
  deposit: async (_n, a, _r, built) => built({ hash: "cafe", netMicro: Math.round(a * 0.995) }), depositStatus: async () => true, ...o,
});

test("a charge travels to the vault, and the debt drops only by what arrives", async () => {
  connect();
  mandate();
  run("update companies set note_id = 'note1' where id = ?", ID);
  charge();
  const w = fake({ rampOrders: async () => [
    { ref: "ripio:other", currency: "ARS", grossMinor: 999_999_999, usdcMicro: 1 }, // another amount: not ours
    { ref: "ripio:1", currency: "ARS", grossMinor: 1_000_000_000, usdcMicro: 9_900_000_000 },
  ] });
  await settle(w);
  assert.equal(state().state, "transferring");
  assert.equal(billing.positionOf(ID)!.remainingCents, 27_500_000);
  for (let i = 0; i < 5; i++) await settle(w);
  assert.equal(state().state, "deposited");
  assert.equal(state().credited_cents, 985_050); // $9,900 less the 0.5% payout fee
  assert.equal(billing.positionOf(ID)!.remainingCents, 27_500_000 - 985_050);
});

test("an interrupted transfer is never sent twice", async () => {
  mandate();
  charge();
  run("update collections set state = 'usdc', usdc_micro = 5");
  let sent = 0;
  const w = fake({ bridge: async (_a, signed) => { sent++; signed("0xabc"); throw new Error("connection lost"); }, bridgeStatus: async () => "unknown" });
  await settle(w);
  await settle(w);
  assert.equal(sent, 1);
  assert.equal(state().state, "bridging");
  run("update collections set updated_at = 1");
  await settle(w);
  assert.equal(state().state, "review");
  await settle(w);
  assert.equal(sent, 1);
});

test("a transfer that failed before it was signed is tried again", async () => {
  mandate();
  charge();
  run("update collections set state = 'usdc', usdc_micro = 5");
  await settle(fake({ bridge: async () => { throw new Error("no USDC yet"); } }));
  assert.equal(state().state, "usdc");
});

test("two processes can't send the same charge twice", async () => {
  mandate();
  charge();
  run("update collections set state = 'usdc', usdc_micro = 5");
  let sent = 0;
  // While this run signs, another server already moved the charge on and sent its own transaction.
  await settle(fake({ bridge: async (_a, signed) => {
    run("update collections set state = 'bridging', evm_tx = '0xother'");
    signed("0xmine"); // refused: the charge is no longer where this run read it
    sent++;
  } }));
  assert.equal(sent, 0);
  assert.equal(state().evm_tx, "0xother");
});

test("a conversion provider that is down doesn't hold back charges further along", async () => {
  mandate();
  charge();
  charge(999_000_000, "p2");
  run("update collections set state = 'transferring' where external_id = 'p1'");
  run("update collections set state = 'usdc', usdc_micro = 5 where external_id = 'p2'");
  await settle(fake({ rampOrders: async () => { throw new Error("Ripio is down"); } }));
  assert.equal(one<any>("select state from collections where external_id = 'p2'").state, "bridging");
});

test("charges that stop moving go to review, and a person can retry them", async () => {
  mandate();
  charge();
  run("update collections set state = 'bridged', usdc_micro = 5, updated_at = ?", Date.now() - 1000);
  const failing = fake({ deposit: async () => { throw new Error("vault busy"); } });
  await settle(failing);
  assert.equal(state().state, "bridged");
  run("update collections set updated_at = ?", Date.now() - 25 * 3_600_000);
  await settle(failing);
  assert.equal(state().state, "review");
  const { retry } = await import("../src/company/settlement.js");
  retry(state().id, "bridged");
  await settle(fake());
  await settle(fake());
  assert.equal(state().state, "deposited");
  run("update collections set state = 'transferring', updated_at = ?", Date.now() - 8 * 86_400_000);
  await settle(fake());
  assert.equal(state().state, "review");
});

test("once repaid, the subscription ends and the account can be closed", async () => {
  const h = await signedIn();
  connect();
  mandate();
  run("update facilities set chain_remaining_cents = 0 where company_id = ?", ID);
  const calls = network({ "PUT https://api.mercadopago.com/preapproval/sub1": () => ({}) });
  await billing.pushAmount(ID);
  assert.equal(JSON.parse(calls[0].body).status, "cancelled");
  assert.equal((await post("/company/close", {}, h)).status, 200);
  assert.equal((await companyRoutes.request("/company/dashboard", { headers: h })).status, 401);
});

test("xReserve: Cardano addresses are encoded as Circle's tutorial does", async () => {
  const { cardanoRecipient } = await import("../src/company/xreserve.js");
  const { bech32 } = await import("@scure/base");
  const pay = new Uint8Array(28).fill(0xaa), stake = new Uint8Array(28).fill(0xbb);
  const address = (header: number, ...parts: Uint8Array[]) => bech32.encode("addr_test", bech32.toWords(new Uint8Array([header, ...parts.flatMap((p) => [...p])])), 1000);
  assert.deepEqual(cardanoRecipient(address(0x60, pay)), { remoteRecipient: `0x00000001${"aa".repeat(28)}`, hookData: "0x" });
  assert.deepEqual(cardanoRecipient(address(0x30, pay, stake)), { remoteRecipient: `0x00000002${"aa".repeat(28)}`, hookData: `0x${"00".repeat(66)}02${"bb".repeat(28)}` });
  assert.throws(() => cardanoRecipient("addr1qxyz"));
});

test("billing day is the 5th of the next month, at noon UTC", () => assert.equal(dueAt("2026-11"), Date.UTC(2026, 11, 5, 12)));
