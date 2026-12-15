// Meridian mobile API. Hono maps each URL to a small handler; the handlers
// read the database (db.ts) and the chain (chain.ts) and answer JSON.

import "./env.js";

import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";

import * as chain from "./chain.js";
import { HttpError } from "./chain.js";
import { startCompanyJobs } from "./company/jobs.js";
import { companyRoutes } from "./company/routes.js";
import { demoRoutes } from "./company/demo.js";
import { activity, companies, type CompanyRow, demoPayouts, fillProfiles, users } from "./db.js";

const app = new Hono();
app.route("/", companyRoutes); // before the open CORS below: it uses cookies
app.route("/", demoRoutes); // the demo control panel, only with DEMO_KEY
app.use("*", cors());

app.onError((e, c) => {
  if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
  console.error(e);
  return c.json({ error: "Something went wrong. Try again in a minute." }, 500);
});

const body = async <T>(c: { req: { json(): Promise<unknown> } }) => {
  try {
    return (await c.req.json()) as T;
  } catch {
    throw new HttpError(400, "Send a JSON body.");
  }
};

app.get("/health", (c) => c.json({ ok: true, chain: chain.chainReady, onboarding: chain.adminReady }));

// ------------------------------------------------------------------- users

// Onboarding runs one user at a time: every allow-list update spends the same UTxO.
function onboard(address: string, pkh: string) {
  if (!chain.adminReady) return;
  void chain.asAdmin(async () => {
    try {
      if (!users.get(address)?.funded) {
        await chain.fundWithAda(address);
        users.set(address, "funded", 1);
      }
      await chain.verifyInvestor(pkh);
      users.set(address, "kyc", "verified");
      console.log(`onboarded ${address}`);
    } catch (e) {
      users.set(address, "kyc", "failed");
      console.error(`onboarding ${address} failed:`, e);
    }
  });
}

app.post("/users", async (c) => {
  const { address, name } = await body<{ address?: string; name?: string }>(c);
  const pkh = chain.pkhOf(String(address ?? ""));
  if (!users.get(address!)) users.create({ address: address!, pkh, name: String(name ?? "").trim() || "Investor" });
  const u = users.get(address!)!;
  if (u.kyc !== "verified") onboard(u.address, u.pkh);
  return c.json(u);
});

// Test ADA for network fees, on request (the onboarding already sent some).
const lastAda = new Map<string, number>();
app.post("/faucet/ada", async (c) => {
  const { address } = await body<{ address?: string }>(c);
  chain.pkhOf(String(address ?? ""));
  if (!chain.adminReady) throw new HttpError(503, "The test faucet is not set up on this server.");
  if (!users.get(address!)) throw new HttpError(404, "Create your account first.");
  if ((await chain.balances(address!)).ada >= 20) throw new HttpError(409, "You already have enough test ADA for fees.");
  if (Date.now() - (lastAda.get(address!) ?? 0) < 10 * 60_000) throw new HttpError(409, "Test ADA is on its way. Try again in a few minutes.");
  lastAda.set(address!, Date.now());
  await chain.asAdmin(() => chain.fundWithAda(address!));
  return c.json({ ok: true, ada: 25 });
});

app.get("/users/:address", (c) => {
  const u = users.get(c.req.param("address"));
  if (!u) throw new HttpError(404, "No account for this wallet.");
  if (u.kyc === "failed") {
    users.set(u.address, "kyc", "pending");
    onboard(u.address, u.pkh);
  }
  return c.json(u);
});

// ------------------------------------------------------------------- notes


/** Adds a company row for every on-chain note that has none, from its metadata. */
let synced = 0;
async function syncNotes() {
  if (!chain.chainReady || Date.now() - synced < 60_000) return;
  synced = Date.now();
  for (const v of await chain.vaults()) {
    if (companies.byNote(v.datum.noteId)) continue;
    const p = await chain.company(v.datum.noteId);
    companies.addFromChain(v.datum.noteId, {
      company: p?.name || "Unnamed company",
      sector: p?.sector || "Small business",
      blurb: p?.description || "",
    });
    fillProfiles();
  }
}

/** A company as the app shows it: the profile from the database, live figures from the chain. */
async function noteOf(row: CompanyRow) {
  const base = {
    id: row.id,
    code: row.code,
    company: row.company,
    sector: row.sector,
    blurb: row.blurb,
    share: row.share,
    months: row.months,
    estYearly: row.est_yearly,
    expectedLoss: row.expected_loss,
    minPayment: row.min_payment,
    maturity: row.maturity,
    revenue: JSON.parse(row.revenue) as { month: string; value: number }[],
    investors: row.investors,
    noteId: row.note_id,
    profile: row.profile ? JSON.parse(row.profile) : null,
    // Shown by first name and initial only.
    recent: activity.recent(row.id).map((r) => {
      const [first, last] = r.name.split(" ");
      return { name: last ? `${first} ${last[0]}.` : first, amount: Math.abs(r.amount), at: r.at };
    }),
  };
  const sample = {
    ...base, open: false, cap: 1.1, reserve: 7.5, unitPrice: 100, raised: row.raised, goal: row.goal,
    closesInDays: row.closes_in_days, stage: row.stage,
  };
  if (!row.note_id || !chain.chainReady) return sample;
  const v = (await chain.vaults()).find((x) => x.datum.noteId === row.note_id);
  if (!v) return sample;
  const f = chain.noteFigures(v.datum);
  return { ...base, ...f, investors: activity.investors(row.id), open: f.status === "funding" };
}

app.get("/notes", async (c) => {
  await syncNotes().catch((e) => console.error("sync notes:", e));
  return c.json(await Promise.all(companies.all().map(noteOf)));
});

app.get("/notes/:id", async (c) => {
  const row = companies.get(c.req.param("id"));
  if (!row) throw new HttpError(404, "No such company.");
  return c.json(await noteOf(row));
});

// --------------------------------------------------------------- portfolio

app.get("/portfolio/:address", async (c) => {
  const address = c.req.param("address");
  const pkh = chain.pkhOf(address);
  const [bal, held] = await Promise.all([chain.balances(address), chain.holdings(pkh)]);
  const positions = held.flatMap((h) => {
    const row = companies.byNote(h.noteId);
    if (!row) return [];
    return [{
      noteId: row.id, invested: h.invested, pending: h.pending + demoPayouts.pending(address, row.id),
      received: activity.received(address, row.id),
    }];
  });
  return c.json({ balance: bal.usd, ada: bal.ada, positions });
});

app.get("/activity/:address", (c) =>
  c.json(
    activity.of(c.req.param("address")).map((a) => ({
      id: String(a.id), at: a.at, kind: a.kind, title: a.title, detail: a.detail, amount: a.amount, noteId: a.note_id, txHash: a.tx_hash,
    })),
  ),
);

// ---------------------------------------------------------------- tx flow

// What each built tx is, so the activity line can be written once it is sent.
const built = new Map<string, Omit<Parameters<typeof activity.add>[0], "tx_hash"> & { demo?: boolean }>();

const linked = (companyId: string) => {
  const row = companies.get(companyId);
  if (!row) throw new HttpError(404, "No such company.");
  if (!row.note_id) throw new HttpError(409, `${row.company} is not open for investment yet.`);
  return row as CompanyRow & { note_id: string };
};

type TxReq = { address?: string; noteId?: string; amount?: number; to?: string };

// confirmed: the tx is on-chain. settled: the wallet's balance already shows it
// (the address index can trail the tx by a few seconds).
app.get("/tx/:hash", async (c) => {
  const hash = c.req.param("hash");
  const address = c.req.query("address");
  const confirmed = await chain.isConfirmed(hash);
  const settled = confirmed && !!address && (await chain.inWallet(hash, address));
  return c.json({ confirmed, settled });
});

app.post("/tx/:kind", async (c) => {
  const kind = c.req.param("kind");
  if (kind === "submit") {
    const { tx, txHash, vkey, signature } = await body<{ tx?: string; txHash?: string; vkey?: string; signature?: string }>(c);
    if (!tx || !vkey || !signature) throw new HttpError(400, "Send tx, vkey and signature.");
    const hash = await chain.submit(tx, vkey, signature);
    const meta = built.get(txHash ?? hash);
    if (meta) {
      const { demo, ...row } = meta;
      activity.add({ ...row, tx_hash: hash });
      if (demo && row.note_id) demoPayouts.claim(row.address, row.note_id, hash);
      built.delete(txHash ?? hash);
    }
    return c.json({ txHash: hash });
  }

  const r = await body<TxReq>(c);
  const address = String(r.address ?? "");
  chain.pkhOf(address);
  const amount = Number(r.amount ?? 0);
  let out: chain.Unsigned & { amount: number };
  let meta: Omit<Parameters<typeof activity.add>[0], "tx_hash"> & { demo?: boolean };
  switch (kind) {
    case "buy": {
      const row = linked(String(r.noteId));
      out = await chain.buildBuy(address, row.note_id, amount);
      meta = { address, kind: "invest", title: `You invested in ${row.company}`, detail: "Raising", amount: -out.amount, note_id: row.id };
      break;
    }
    case "claim": {
      const row = linked(String(r.noteId));
      const demo = demoPayouts.pending(address, row.id);
      out = demo > 0 ? await chain.buildDemoClaim(address, demo) : await chain.buildClaim(address, row.note_id);
      meta = { address, kind: "claim", title: "You collected a payment", detail: `From ${row.company}`, amount: out.amount, note_id: row.id, demo: demo > 0 };
      break;
    }
    case "refund": {
      const row = linked(String(r.noteId));
      out = await chain.buildRefund(address, row.note_id);
      meta = { address, kind: "refund", title: `${row.company} returned your money`, detail: "The raise was never closed", amount: out.amount, note_id: row.id };
      break;
    }
    case "add-money":
      out = await chain.buildAddMoney(address, amount);
      meta = { address, kind: "deposit", title: "You added money", detail: "Test dollars", amount: out.amount, note_id: null };
      break;
    case "withdraw":
      out = await chain.buildWithdraw(address, String(r.to ?? ""), amount);
      meta = { address, kind: "withdraw", title: "You withdrew money", detail: `To ${String(r.to).slice(0, 12)}…`, amount: -out.amount, note_id: null };
      break;
    // Apple Wallet stands in for a card off-ramp: on preprod the dollars go
    // back to Meridian's test wallet.
    case "withdraw-wallet":
      out = await chain.buildWithdraw(address, await chain.adminAddress(), amount);
      meta = { address, kind: "withdraw", title: "You withdrew money", detail: "To Apple Wallet", amount: -out.amount, note_id: null };
      break;
    default:
      throw new HttpError(404, "Unknown action.");
  }
  built.set(out.txHash, meta);
  return c.json(out);
});

startCompanyJobs();

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port, hostname: "0.0.0.0" }, () => {
  console.log(`Meridian API on http://localhost:${port}  chain=${chain.chainReady} onboarding=${chain.adminReady}`);
});
