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

const set = (c: Collection, fields: Partial<Collection>) => {
  Object.assign(c, fields);
  const keys = Object.keys(fields);
  run(`update collections set ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? where id = ?`, ...keys.map((k) => fields[k as keyof Collection] ?? null), Date.now(), c.id);
};
const review = (c: Collection, note: string) => {
  set(c, { state: "review", note });
  record(c.company_id, "review", `Charge ${c.id}: ${note}`);
};
const STUCK = 60 * 60_000;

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
  } else if (c.state === "usdc") {
    set(c, { state: "bridging" });
    let signed = false;
    try {
      await w.bridge(c.usdc_micro!, (hash) => { signed = true; set(c, { evm_tx: hash }); });
    } catch (e) {
      if (!signed) set(c, { state: "usdc" }); // nothing was sent: try again later
      throw e;
    }
  } else if (c.state === "bridging") {
    const s = c.evm_tx ? await w.bridgeStatus(c.evm_tx) : "unknown";
    if (s === "confirmed") set(c, { state: "bridged" });
    else if (s === "failed") review(c, "The transfer to Cardano failed on Ethereum.");
    else if (Date.now() - c.updated_at > STUCK) review(c, "The transfer to Cardano can't be confirmed.");
  } else if (c.state === "bridged") {
    if (!row?.note_id) return;
    set(c, { state: "depositing", cardano_tx: null });
    let built = false;
    try {
      await w.deposit(row.note_id, c.usdc_micro!, !c.simulated, (d) => {
        built = true;
        set(c, { cardano_tx: d.hash, credit_micro: d.netMicro });
      });
    } catch (e) {
      if (!built) set(c, { state: "bridged" });
      throw e;
    }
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
  if (waiting) matchOrders(await w.rampOrders(waiting - 86_400_000));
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
export const pendingTransfers = () =>
  many<Collection>("select * from collections where state = 'transferring' and rail = 'mercadopago' order by at").map((c) => ({
    id: c.id, company: companies.get(c.company_id)?.company, currency: c.currency, amount: fromMinor(c.net_minor, c.currency).toFixed(2),
  }));
