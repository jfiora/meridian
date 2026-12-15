// Tables for the company portal. `collections` is one real charge and the trip
// its money makes to the vault; what a company has paid is derived from it.
import { db } from "../db.js";

db.exec(`
  create table if not exists company_users (
    id integer primary key autoincrement, company_id text not null, email text not null unique,
    password text not null, created_at integer not null
  );
  create table if not exists company_invites (
    token_hash text primary key, company_id text not null, email text not null, expires_at integer not null
  );
  create table if not exists company_sessions (
    token_hash text primary key, user_id integer not null, expires_at integer not null
  );
  create table if not exists facilities (
    company_id text primary key, total_due_cents integer not null, share_bps integer not null,
    minimum_cents integer not null, starts_on text not null, sample integer not null default 0,
    chain_remaining_cents integer, -- the vault's cap - paid, once the note is active
    terms_version text, accepted_at integer, accepted_by text, accepted_ip text, closed_at integer
  );
  create table if not exists connections (
    company_id text not null, rail text not null, account_id text not null, access_token text not null,
    refresh_token text, expires_at integer, status text not null, synced_at integer,
    primary key (company_id, rail)
  );
  create unique index if not exists connection_account on connections (rail, account_id);
  create table if not exists oauth_states (
    state_hash text primary key, company_id text not null, rail text not null, verifier text not null, expires_at integer not null
  );
  create table if not exists mandates (
    id integer primary key autoincrement, company_id text not null, rail text not null, external_id text not null unique,
    subscription_id text unique, status text not null, -- pending | authorized | broken | completed
    was_authorized integer not null default 0, url text not null, currency text not null,
    amount_cents integer not null, amount_minor integer not null, fx real not null, created_at integer not null
  );
  create table if not exists customer_payments (
    rail text not null, external_id text not null, company_id text not null, at integer not null,
    status text not null, -- paid | pending | failed | refunded | disputed
    gross_minor integer not null, refunded_minor integer not null, currency text not null, description text not null,
    primary key (rail, external_id)
  );
  create index if not exists customer_payments_company on customer_payments (company_id, at);
  create table if not exists installments (
    id integer primary key autoincrement, company_id text not null, period text not null,
    sales_cents integer, amount_cents integer not null, due_at integer not null, unique (company_id, period)
  );
  create table if not exists collections (
    id integer primary key autoincrement, company_id text not null, rail text not null, external_id text not null,
    at integer not null, currency text not null, gross_minor integer not null, net_minor integer not null,
    usd_cents integer not null,               -- what the charge covers of the installments
    state text not null default 'collected',  -- collected | transferring | usdc | bridging | bridged | depositing | deposited | review
    payout_ref text, ramp_ref text unique, usdc_micro integer, evm_tx text, cardano_tx text, credit_micro integer,
    credited_cents integer not null default 0, -- what reached investors and reduced the debt
    simulated integer not null default 0, note text, updated_at integer not null,
    unique (rail, external_id)
  );
  create table if not exists rates (currency text primary key, per_usd real not null, at integer not null);
  create table if not exists company_events (
    id integer primary key autoincrement, company_id text not null, at integer not null, kind text not null, detail text not null
  );
`);

export type Rail = "stripe" | "mercadopago";
export type Facility = {
  company_id: string; total_due_cents: number; share_bps: number; minimum_cents: number; starts_on: string; sample: number; chain_remaining_cents: number | null;
  terms_version: string | null; accepted_at: number | null; accepted_by: string | null; accepted_ip: string | null; closed_at: number | null;
};
export type Connection = {
  company_id: string; rail: Rail; account_id: string; access_token: string; refresh_token: string | null;
  expires_at: number | null; status: "connected" | "revoked"; synced_at: number | null;
};
export type Mandate = {
  id: number; company_id: string; rail: Rail; external_id: string; subscription_id: string | null;
  status: "pending" | "authorized" | "broken" | "completed"; was_authorized: number; url: string; currency: string;
  amount_cents: number; amount_minor: number; fx: number; created_at: number;
};
export type CustomerPayment = {
  rail: Rail; external_id: string; company_id: string; at: number; status: "paid" | "pending" | "failed" | "refunded" | "disputed";
  gross_minor: number; refunded_minor: number; currency: string; description: string;
};
export type Installment = { id: number; company_id: string; period: string; sales_cents: number | null; amount_cents: number; due_at: number };
export type Collection = {
  id: number; company_id: string; rail: Rail; external_id: string; at: number; currency: string; gross_minor: number; net_minor: number;
  usd_cents: number; state: "collected" | "transferring" | "usdc" | "bridging" | "bridged" | "depositing" | "deposited" | "review";
  payout_ref: string | null; ramp_ref: string | null; usdc_micro: number | null; evm_tx: string | null; cardano_tx: string | null; credit_micro: number | null;
  credited_cents: number; simulated: number; note: string | null; updated_at: number;
};

type Value = string | number | null;
export const one = <T>(sql: string, ...args: Value[]) => db.prepare(sql).get(...args) as T | undefined;
export const many = <T>(sql: string, ...args: Value[]) => db.prepare(sql).all(...args) as T[];
export const run = (sql: string, ...args: Value[]) => db.prepare(sql).run(...args);

/** Runs `fn` atomically. */
export function atomic<T>(fn: () => T): T {
  db.exec("begin immediate");
  try {
    const out = fn();
    db.exec("commit");
    return out;
  } catch (e) {
    db.exec("rollback");
    throw e;
  }
}

export const record = (companyId: string, kind: string, detail: string) =>
  run("insert into company_events (company_id, at, kind, detail) values (?, ?, ?, ?)", companyId, Date.now(), kind, detail);

export const facilityOf = (companyId: string) => one<Facility>("select * from facilities where company_id = ?", companyId);
export const connectionsOf = (companyId: string) => many<Connection>("select * from connections where company_id = ?", companyId);
/** The mandate in force: an authorized one first, otherwise the latest. */
export const mandateOf = (companyId: string) =>
  one<Mandate>("select * from mandates where company_id = ? order by status = 'authorized' desc, id desc limit 1", companyId);
