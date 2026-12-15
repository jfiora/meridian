// Demo branch only. The test seller's Mercado Pago account keeps every old sale:
// a demo company only counts the ones made since it was last reset.
import { one, run } from "./db.js";
import { db } from "../db.js";

db.exec("create table if not exists demo_since (company_id text primary key, at integer not null)");

export const salesSince = (companyId: string) => one<{ at: number }>("select at from demo_since where company_id = ?", companyId)?.at ?? 0;
export const countSalesFromNow = (companyId: string) =>
  run("insert into demo_since (company_id, at) values (?, ?) on conflict (company_id) do update set at = excluded.at", companyId, Date.now());
