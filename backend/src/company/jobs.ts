// The recurring work: read sales, close months, update subscriptions, settle.
// Safe to run at any time and as often as needed.
import * as chain from "../chain.js";
import { companies } from "../db.js";
import { canSeal } from "./auth.js";
import { checkMandate, closeMonths, pushAmount, setRate, syncSales } from "./billing.js";
import { connectionsOf, type Facility, many, run } from "./db.js";
import { rails } from "./rails/index.js";
import { arsRate, rampOrders, ripioReady } from "./ramps.js";
import { payoutUsd, settle, type World } from "./settlement.js";
import { bridgeStatus, bridgeToCardano, evmReady, USDCX } from "./xreserve.js";

export const simulated = () => process.env.SETTLEMENT_MODE !== "live";

export const world = (): World => ({
  simulated: simulated(),
  rampOrders,
  payoutUsd,
  bridge: async (amount, onSigned) => {
    if (!evmReady()) throw new Error("Set TREASURY_EVM_KEY and SEPOLIA_RPC_URL.");
    await bridgeToCardano(amount, await chain.adminAddress(), onSigned);
  },
  bridgeStatus,
  deposit: (noteId, amount, real, onBuilt) => {
    if (!chain.adminReady) throw new Error("The settlement wallet is not set up.");
    return chain.depositRevenue(noteId, BigInt(amount), real ? { stable: USDCX } : { mintTest: true }, onBuilt);
  },
  depositStatus: chain.isConfirmed,
});

async function attempt(what: string, fn: () => unknown) {
  try {
    await fn();
  } catch (e) {
    console.error(`${what}:`, e instanceof Error ? e.message : e);
  }
}

let running: Promise<void> | null = null;
export const runCompanyJobs = () => (running ??= jobs().finally(() => { running = null; }));

async function jobs() {
  if (ripioReady()) await attempt("ARS rate", async () => setRate("ARS", await arsRate()));
  else if (Number(process.env.ARS_PER_USD) > 0) setRate("ARS", Number(process.env.ARS_PER_USD));

  for (const f of many<Facility>("select * from facilities where closed_at is null and sample = 0")) await company(f);
  await attempt("settlements", () => settle(world()));
}

async function company(f: Facility) {
  const id = f.company_id;
  const noteId = companies.get(id)?.note_id;
  if (noteId && chain.chainReady) await attempt(`${id} vault`, async () => run("update facilities set chain_remaining_cents = ? where company_id = ?", await chain.remainingCents(noteId), id));
  if (canSeal()) for (const c of connectionsOf(id)) if (c.status === "connected" && rails[c.rail].ready()) await attempt(`${id} ${c.rail} sales`, () => syncSales(c));
  await attempt(`${id} subscription`, () => checkMandate(id));
  if (f.accepted_at) await attempt(`${id} installments`, () => closeMonths(id));
  await attempt(`${id} amount`, () => pushAmount(id));
}

/** One company's part of the jobs, for its "Update now" button. Waits for a full run already going. */
export async function refreshCompany(id: string) {
  if (running) await running;
  const f = many<Facility>("select * from facilities where company_id = ? and closed_at is null and sample = 0", id)[0];
  if (f) await company(f);
}

export function startCompanyJobs() {
  void runCompanyJobs();
  setInterval(() => void runCompanyJobs(), 5 * 60_000).unref();
}
