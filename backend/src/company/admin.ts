// Treasury and onboarding commands: npm run company -- <command>
import "../env.js";
import { companies } from "../db.js";
import { invite } from "./auth.js";
import { setRate } from "./billing.js";
import { atomic, facilityOf, many, record, run } from "./db.js";
import { addMonths, dueAt, installmentFor, periodOf } from "./obligation.js";
import { openArsAccount } from "./ramps.js";
import { pendingTransfers, retry } from "./settlement.js";
import { evmAddress } from "./xreserve.js";

const [command, ...args] = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? undefined : args[i + 1];
};
const usd = (name: string) => {
  const n = Number(flag(name));
  if (!(n > 0)) throw new Error(`--${name} <dollars> is required.`);
  return Math.round(n * 100);
};
const link = (companyId: string, email: string) =>
  `${(process.env.APP_URL?.trim() || "http://localhost:5173").replace(/\/$/, "")}/#/company?invite=${invite(companyId, email)}`;
const company = (id = "") => {
  const c = companies.get(id);
  if (!c) throw new Error(`No company "${id}". Known: ${companies.all().map((x) => x.id).join(", ")}`);
  return c;
};

switch (command) {
  // Sets the debt's terms, which the portal can never change.
  case "open": {
    const c = company(args[0]);
    if (facilityOf(c.id)) throw new Error("This company already has a financing.");
    const share = Number(flag("share") ?? c.share);
    const starts = flag("starts") ?? periodOf(Date.now());
    if (!(share > 0 && share <= 100) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(starts)) throw new Error("--share is a percentage and --starts a month like 2027-01.");
    run("insert into facilities (company_id, total_due_cents, share_bps, minimum_cents, starts_on) values (?, ?, ?, ?, ?)", c.id, usd("total"), Math.round(share * 100), usd("minimum"), starts);
    record(c.id, "account", `Financing opened: $${flag("total")} in total, ${share}% of sales, at least $${flag("minimum")} a month`);
    console.log(`${c.company} is ready. Invite someone with: npm run company -- invite ${c.id} <email>`);
    break;
  }
  case "invite": {
    const c = company(args[0]);
    if (!args[1]?.includes("@")) throw new Error("Use: invite <company id> <email>");
    console.log(`Send this link to ${args[1]}. It works once, for 7 days:\n${link(c.id, args[1])}`);
    break;
  }
  case "transfers": {
    const list = pendingTransfers();
    if (!list.length) console.log("No transfers pending.");
    else {
      console.log("Send each one separately from Meridian's Mercado Pago account to its Ripio CVU, with the exact amount:");
      console.table(list);
    }
    break;
  }
  case "ars-account":
    console.log((await openArsAccount(evmAddress())).fiatPaymentInstructions);
    break;
  case "review":
    console.table(many("select id, company_id, state, note, evm_tx, cardano_tx, net_minor, currency from collections where state = 'review'"));
    break;
  case "retry": {
    // Only after checking on Etherscan or Cardanoscan that the last transaction never landed.
    const [id, to] = args;
    if (!id || (to !== "usdc" && to !== "bridged")) throw new Error("retry <charge id> usdc|bridged");
    retry(Number(id), to);
    console.log(`Charge ${id} will be retried from ${to} on the next run.`);
    break;
  }
  case "sample":
    sample();
    break;
  default:
    console.log(`npm run company -- <command>
  open <company id> --total 275000 --minimum 11000 [--share 12] [--starts 2027-01]
  invite <company id> <email>     a one-time link to set a password (also resets it)
  transfers                       pesos to send from Mercado Pago to Ripio
  ars-account                     opens Ripio's CVU for the treasury wallet
  review                          settlements a person has to look at
  retry <charge id> usdc|bridged  retries one after checking its last transaction never landed
  sample                          fills Sur Logistics with sample data to try the portal`);
}

/** Six months of made-up sales and payments for one sample company. */
function sample() {
  const c = company("mrd-014");
  if (facilityOf(c.id)) throw new Error("The sample already exists.");
  const now = Date.now(), DAY = 86_400_000, ars = 1450;
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const trend = [118_000, 125_000, 131_000, 84_000, 128_000, 136_000];
  const total = 27_500_000, minimum = 1_100_000, share = 1200;
  const start = addMonths(periodOf(now), -6);
  setRate("ARS", ars);
  atomic(() => {
    run("insert into facilities (company_id, total_due_cents, share_bps, minimum_cents, starts_on, sample, terms_version, accepted_at, accepted_by) values (?, ?, ?, ?, ?, 1, '2026-12-15', ?, 'sample@meridian.example')",
      c.id, total, share, minimum, start, now - 180 * DAY);
    for (const rail of ["mercadopago", "stripe"])
      run("insert into connections (company_id, rail, account_id, access_token, status, synced_at) values (?, ?, ?, '-', 'connected', ?)", c.id, rail, `sample-${rail}`, now);
    run("insert into mandates (company_id, rail, external_id, subscription_id, status, was_authorized, url, currency, amount_cents, amount_minor, fx, created_at) values (?, 'mercadopago', 'sample-mandate', 'sample-mandate', 'authorized', 1, '', 'ARS', ?, ?, ?, ?)",
      c.id, 1_632_000, 1_632_000 * ars, ars, now - 180 * DAY);
    let credited = 0;
    for (let m = 0; m <= 6; m++) {
      const period = addMonths(start, m);
      const first = Date.parse(`${period}-01T15:00:00Z`);
      const days = m < 6 ? 27 : Math.max(0, Math.floor((now - first) / DAY));
      const target = trend[m] ?? 140_000;
      let sales = 0;
      for (let d = 0; d <= days; d++) for (let k = 0; k < 4; k++) {
        const at = first + d * DAY + k * 90 * 60_000;
        if (at > now) continue;
        const cents = Math.round((target / 112) * (0.6 + random() * 0.8) * 100);
        const r = random();
        const status = r < 0.03 ? "failed" : r < 0.045 ? "refunded" : r < 0.05 ? "disputed" : now - at < 2 * DAY && r > 0.8 ? "pending" : "paid";
        const isArs = k < 3;
        const minor = isArs ? cents * ars : cents;
        run("insert into customer_payments (rail, external_id, company_id, at, status, gross_minor, refunded_minor, currency, description) values (?, ?, ?, ?, ?, ?, ?, ?, ?)",
          isArs ? "mercadopago" : "stripe", `sample-${m}-${d}-${k}`, c.id, at, status, minor, status === "refunded" ? minor : 0, isArs ? "ARS" : "USD", `Delivery order ${4000 + m * 120 + d * 4 + k}`);
        if (status === "paid") sales += cents;
      }
      if (m === 6) break;
      const amount = installmentFor({ salesCents: sales, shareBps: share, minimumCents: minimum, remainingCents: total - credited });
      run("insert into installments (company_id, period, sales_cents, amount_cents, due_at) values (?, ?, ?, ?, ?)", c.id, period, sales, amount, dueAt(period));
      if (dueAt(period) > now) continue;
      const credit = Math.round(amount * 0.955);
      credited += credit;
      run(`insert into collections (company_id, rail, external_id, at, currency, gross_minor, net_minor, usd_cents, state, credited_cents, simulated, updated_at)
        values (?, 'mercadopago', ?, ?, 'ARS', ?, ?, ?, 'deposited', ?, 1, ?)`, c.id, `sample-charge-${m}`, dueAt(period), amount * ars, Math.round(amount * ars * 0.96), amount, credit, now);
    }
    record(c.id, "account", "Sample data loaded");
  });
  console.log(`Sample data loaded for ${c.company}. Set a password at:\n${link(c.id, "demo@surlogistics.example")}`);
}
