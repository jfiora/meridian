// Moves each charge to the company's investors, one step at a time:
//   collected → transferring → usdc → bridging → bridged → depositing → deposited
// A step's transaction hash is saved before it is sent. If the server stops
// half way, the next run looks that hash up instead of paying twice; what can't
// be resolved goes to `review` for a person.
import { companies } from "../db.js";
import { rate, usdCents } from "./billing.js";
import { type Collection, many, record, run } from "./db.js";
import { fromMinor } from "./rails/http.js";
import { stripe } from "./rails/stripe.js";
import type { RampOrder } from "./ramps.js";

export type Deposit = { hash: string; netMicro: number };
/** The outside world, replaceable in tests. */
export type World = {
  simulated: boolean;
  rampOrders(since: number): Promise<RampOrder[]>;
  payoutUsd(c: Collection): Promise<string>;
  bridge(usdcMicro: number, onSigned: (hash: string) => void): Promise<void>;
  bridgeStatus(hash: string): Promise<"confirmed" | "failed" | "unknown">;
  /** Deposits into the note's vault. `real` uses bridged USDCx; otherwise test dollars are minted first. */
  deposit(noteId: string, usdcMicro: number, real: boolean, onBuilt: (d: Deposit) => void): Promise<void>;
  depositStatus(hash: string): Promise<boolean>;
};

/** Moves a charge on, only from the state it was read in: a second process can't repeat a step. */
const set = (c: Collection, fields: Partial<Collection>) => {
  const keys = Object.keys(fields);
  const r = run(`update collections set ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? where id = ? and state = ?`,
    ...keys.map((k) => fields[k as keyof Collection] ?? null), Date.now(), c.id, c.state);
  if (!r.changes) throw new Error(`Charge ${c.id} was moved by another process.`);
  Object.assign(c, fields);
};
const review = (c: Collection, note: string) => {
  set(c, { state: "review", note });
  record(c.company_id, "review", `Charge ${c.id}: ${note}`);
};
const HOUR = 60 * 60_000;
const STUCK = HOUR; // a sent transaction that can't be found
const WAITING = 24 * HOUR; // a step that keeps failing before anything is sent
const TRANSFER = 7 * 24 * HOUR; // pesos the treasury has to send to Ripio by hand

/** Links finished conversions to the charges they came from: same currency and exact amount, oldest first. */
export function matchOrders(orders: RampOrder[]) {
  for (const o of orders) {
    if (many("select 1 from collections where ramp_ref = ?", o.ref).length) continue;
    const [c] = many<Collection>("select * from collections where state = 'transferring' and simulated = 0 and currency = ? and net_minor = ? order by at, id limit 1", o.currency, o.grossMinor);
    if (c) set(c, { state: "usdc", ramp_ref: o.ref, usdc_micro: o.usdcMicro, note: null });
  }
}

async function step(c: Collection, w: World) {
  const row = companies.get(c.company_id);
  if (c.state === "collected") {
    if (w.simulated) {
      const fx = rate(c.currency);
      if (fx === null) return;
      set(c, { state: "bridged", usdc_micro: usdCents(c.net_minor, c.currency, fx) * 10_000, simulated: 1 });
    } else if (c.rail === "stripe") {
      set(c, { state: "transferring", payout_ref: await w.payoutUsd(c) });
    } else {
      // Mercado Pago to Ripio is a bank transfer made by the treasury (npm run company -- transfers).
      set(c, { state: "transferring" });
    }
  } else if (c.state === "transferring") {
    if (Date.now() - c.updated_at > TRANSFER) review(c, "No conversion matched this charge in 7 days. Check the transfer to Ripio or Bridge.");
  } else if (c.state === "usdc") {
    if (Date.now() - c.updated_at > WAITING) return review(c, "The transfer to Cardano has failed for a day before being sent.");
    // Stays in `usdc` until the transaction is signed; its hash is saved before it is sent.
    await w.bridge(c.usdc_micro!, (hash) => set(c, { state: "bridging", evm_tx: hash }));
  } else if (c.state === "bridging") {
    const s = c.evm_tx ? await w.bridgeStatus(c.evm_tx) : "unknown";
    if (s === "confirmed") set(c, { state: "bridged" });
    else if (s === "failed") review(c, "The transfer to Cardano failed on Ethereum.");
    else if (Date.now() - c.updated_at > STUCK) review(c, "The transfer to Cardano can't be confirmed.");
  } else if (c.state === "bridged") {
    if (!row?.note_id) return;
    if (Date.now() - c.updated_at > WAITING) return review(c, "The deposit into the vault has failed for a day before being sent.");
    // Stays in `bridged` until the deposit is built; its hash is saved before it is sent.
    await w.deposit(row.note_id, c.usdc_micro!, !c.simulated, (d) => set(c, { state: "depositing", cardano_tx: d.hash, credit_micro: d.netMicro }));
  } else if (c.state === "depositing") {
    if (c.cardano_tx && (await w.depositStatus(c.cardano_tx))) {
      const credited = Math.floor(c.credit_micro! / 10_000);
      set(c, { state: "deposited", credited_cents: credited });
      record(c.company_id, "deposit", `$${(credited / 100).toFixed(2)} reached investors`);
    } else if (Date.now() - c.updated_at > STUCK) review(c, "The deposit on Cardano can't be confirmed.");
  }
}

export async function settle(w: World) {
  const waiting = many<{ at: number }>("select min(at) as at from collections where state = 'transferring' and simulated = 0")[0]?.at;
  // A provider that is down must not hold back charges that are further along.
  if (waiting) {
    try {
      matchOrders(await w.rampOrders(waiting - 86_400_000));
    } catch (e) {
      console.error("conversions:", e instanceof Error ? e.message : e);
    }
  }
  for (const c of many<Collection>("select * from collections where state not in ('deposited', 'review') order by at, id")) {
    try {
      await step(c, w);
    } catch (e) {
      console.error(`settlement ${c.id} (${c.state}):`, e instanceof Error ? e.message : e);
    }
  }
}

/** Stripe pays out to the Bridge account, one payout per charge so amounts match. */
export const payoutUsd = async (c: Collection) =>
  (await stripe("POST", "/v1/payouts", {
    amount: c.net_minor, currency: "usd", destination: process.env.STRIPE_PAYOUT_DESTINATION, metadata: { collection: c.id },
  }, { key: `payout-${c.id}` })).id as string;

/** Pesos waiting for the treasury's transfer to Ripio. Each one must be sent on its own, with this exact amount. */
export const pendingTransfers = () => {
  const list = many<Collection>("select * from collections where state = 'transferring' and rail = 'mercadopago' order by at");
  // Conversions are matched by amount: two charges of the same amount must not be in flight together.
  const seen = new Set<string>();
  return list.map((c) => {
    const key = `${c.currency} ${c.net_minor}`;
    const wait = seen.has(key);
    seen.add(key);
    return {
      id: c.id, company: companies.get(c.company_id)?.company, currency: c.currency, amount: fromMinor(c.net_minor, c.currency).toFixed(2),
      send: wait ? "later: same amount as one above, send it after that one is matched" : "now",
    };
  });
};

/**
 * Puts a charge in review back to a step it can be retried from, after a person
 * checked that its last transaction never landed. Only `usdc` and `bridged`.
 */
export function retry(id: number, to: "usdc" | "bridged") {
  const c = many<Collection>("select * from collections where id = ?", id)[0];
  if (!c || c.state !== "review") throw new Error(`Charge ${id} is not in review.`);
  if (to === "usdc" && c.usdc_micro === null) throw new Error("This charge has no USDC yet.");
  set(c, to === "usdc" ? { state: "usdc", evm_tx: null, note: null } : { state: "bridged", cardano_tx: null, credit_micro: null, note: null });
  record(c.company_id, "retry", `Charge ${id} retried from ${to}`);
}
