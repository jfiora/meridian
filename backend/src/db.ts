// SQLite storage: users, the company profiles shown in the app, and each
// user's activity. Everything on-chain (balances, positions, raise progress)
// is read live from the chain, never copied here.

import { DatabaseSync } from "node:sqlite";

import { profileFor } from "./profiles.js";
import { COMPANIES } from "./seed.js";

export const db = new DatabaseSync(process.env.DB_PATH ?? "meridian.db");

db.exec(`
  create table if not exists users (
    address    text primary key,
    pkh        text not null,
    name       text not null,
    created_at integer not null,
    -- onboarding: test ADA sent, then the key added to the investor allow-list
    funded     integer not null default 0,
    kyc        text not null default 'pending' -- pending | verified | failed
  );

  create table if not exists companies (
    id             text primary key,  -- the app's id, e.g. mrd-027
    note_id        text unique,       -- the on-chain note it is linked to; null = not open yet
    code           text not null,
    company        text not null,
    sector         text not null,
    blurb          text not null,
    share          real not null,     -- % of monthly sales shared
    months         real not null,     -- expected months to be paid back
    est_yearly     real not null,     -- estimated yearly return, %
    expected_loss  real not null,     -- %
    min_payment    text not null,
    maturity       text not null,
    revenue        text not null,     -- JSON [{ month, value }] in thousands of USD
    -- shown while the company is not linked to an on-chain note
    raised         real not null default 0,
    goal           real not null default 0,
    investors      integer not null default 0,
    closes_in_days integer not null default 0,
    stage          text not null default 'Funding'
  );

  create table if not exists activity (
    id       integer primary key autoincrement,
    address  text not null,
    at       integer not null,
    kind     text not null,  -- invest | claim | deposit | withdraw | refund
    title    text not null,
    detail   text not null,
    amount   real not null,
    note_id  text,           -- company id
    tx_hash  text
  );
`);

if ((db.prepare("select count(*) as n from companies").get() as { n: number }).n === 0) {
  const insert = db.prepare(`insert into companies
    (id, note_id, code, company, sector, blurb, share, months, est_yearly, expected_loss, min_payment, maturity, revenue,
     raised, goal, investors, closes_in_days, stage)
    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const c of COMPANIES)
    insert.run(c.id, c.noteId ?? null, c.code, c.company, c.sector, c.blurb, c.share, c.months, c.estYearly, c.expectedLoss,
      c.minPayment, c.maturity, JSON.stringify(c.revenue), c.raised, c.goal, c.investors, c.closesInDays, c.stage);
}

// Rich profiles (team, use of funds, risk, 12 months of sales), added to rows
// that don't have one yet, including companies imported from the chain.
const cols = db.prepare("pragma table_info(companies)").all() as { name: string }[];
if (!cols.some((c) => c.name === "profile")) db.exec("alter table companies add column profile text");

// Demo payouts: a month's payment written by hand (npm run demo-payout), for a
// company that is still raising on preprod and so can't pay through its note.
// Collected as freshly minted test dollars; claimed_tx is set once collected.
db.exec(`
  create table if not exists demo_payouts (
    id         integer primary key autoincrement,
    address    text not null,
    company_id text not null,
    amount     real not null,
    at         integer not null,
    claimed_tx text
  );
`);
export const demoPayouts = {
  add: (address: string, companyId: string, amount: number) =>
    db.prepare("insert into demo_payouts (address, company_id, amount, at) values (?, ?, ?, ?)").run(address, companyId, amount, Date.now()),
  pending: (address: string, companyId: string) =>
    (db.prepare("select coalesce(sum(amount), 0) as s from demo_payouts where address = ? and company_id = ? and claimed_tx is null")
      .get(address, companyId) as { s: number }).s,
  claim: (address: string, companyId: string, tx: string) =>
    db.prepare("update demo_payouts set claimed_tx = ? where address = ? and company_id = ? and claimed_tx is null").run(tx, address, companyId),
  /** In-app investors in a company and what each put in. */
  investors: (companyId: string) =>
    db.prepare("select address, -sum(amount) as invested from activity where note_id = ? and kind = 'invest' group by address")
      .all(companyId) as { address: string; invested: number }[],
};
export function fillProfiles() {
  const rows = db.prepare("select id, company from companies where profile is null").all() as { id: string; company: string }[];
  for (const r of rows) {
    const p = profileFor(r.company);
    if (p) db.prepare("update companies set profile = ?, revenue = ? where id = ?").run(JSON.stringify(p.profile), JSON.stringify(p.revenue), r.id);
  }
}
fillProfiles();

// ------------------------------------------------------------------ rows

export type User = { address: string; pkh: string; name: string; created_at: number; funded: number; kyc: string };

export type CompanyRow = {
  id: string; note_id: string | null; code: string; company: string; sector: string; blurb: string;
  share: number; months: number; est_yearly: number; expected_loss: number; min_payment: string; maturity: string;
  revenue: string; raised: number; goal: number; investors: number; closes_in_days: number; stage: string;
  profile: string | null;
};

export type ActivityRow = {
  id: number; address: string; at: number; kind: string; title: string; detail: string; amount: number;
  note_id: string | null; tx_hash: string | null;
};

export const users = {
  get: (address: string) => db.prepare("select * from users where address = ?").get(address) as User | undefined,
  create: (u: { address: string; pkh: string; name: string }) =>
    db.prepare("insert into users (address, pkh, name, created_at) values (?, ?, ?, ?)").run(u.address, u.pkh, u.name, Date.now()),
  set: (address: string, field: "funded" | "kyc", value: number | string) =>
    db.prepare(`update users set ${field} = ? where address = ?`).run(value, address),
};

export const companies = {
  all: () => db.prepare("select * from companies order by rowid").all() as CompanyRow[],
  get: (id: string) => db.prepare("select * from companies where id = ?").get(id) as CompanyRow | undefined,
  byNote: (noteId: string) => db.prepare("select * from companies where note_id = ?").get(noteId) as CompanyRow | undefined,
  unlink: (id: string) => db.prepare("update companies set note_id = null where id = ?").run(id),
  link: (id: string, noteId: string) => db.prepare("update companies set note_id = ? where id = ?").run(noteId, id),
  /** A note found on-chain that no company row points at yet. */
  addFromChain: (noteId: string, p: { company: string; sector: string; blurb: string }) =>
    db.prepare(`insert into companies (id, note_id, code, company, sector, blurb, share, months, est_yearly, expected_loss,
      min_payment, maturity, revenue) values (?, ?, ?, ?, ?, ?, 10, 12, 15, 3, 'Monthly', '18 months', '[]')`)
      .run(`n-${noteId.slice(0, 8)}`, noteId, `MRD-${noteId.slice(0, 4).toUpperCase()}`, p.company, p.sector, p.blurb),
};

export const activity = {
  of: (address: string) =>
    db.prepare("select * from activity where address = ? order by at desc").all(address) as ActivityRow[],
  add: (a: Omit<ActivityRow, "id" | "at">) =>
    db.prepare("insert into activity (address, at, kind, title, detail, amount, note_id, tx_hash) values (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(a.address, Date.now(), a.kind, a.title, a.detail, a.amount, a.note_id, a.tx_hash),
  /** What a user has collected from one company so far. */
  received: (address: string, companyId: string) =>
    (db.prepare("select coalesce(sum(amount), 0) as s from activity where address = ? and note_id = ? and kind = 'claim'")
      .get(address, companyId) as { s: number }).s,
  /** The latest investments in one company made in the app, with the investor's first name. */
  recent: (companyId: string, limit = 5) =>
    db.prepare(`select a.amount, a.at, u.name from activity a join users u on u.address = a.address
      where a.note_id = ? and a.kind = 'invest' order by a.at desc limit ?`).all(companyId, limit) as { amount: number; at: number; name: string }[],
  investors: (companyId: string) =>
    (db.prepare("select count(distinct address) as n from activity where note_id = ? and kind = 'invest'").get(companyId) as { n: number }).n,
};
