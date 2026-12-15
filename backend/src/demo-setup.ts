// Sets up a demo company end to end: an active note on preprod whose units an
// investor already holds, the financing terms, and a portal login.
//   npm run demo-setup -- <id> "<name>" <email> <password> <investor address>
import "./env.js";
import { adminAda, adminReady, openActiveNote } from "./chain.js";
import { companies, db } from "./db.js";
import { acceptInvite, invite } from "./company/auth.js";
import { facilityOf, record, run } from "./company/db.js";
import { periodOf } from "./company/obligation.js";

const [id, name, email, password, investor] = process.argv.slice(2);
if (!id || !name || !email?.includes("@") || !(password?.length >= 12) || !investor?.startsWith("addr_test")) {
  console.error('Use: npm run demo-setup -- <id> "<name>" <email> <password of 12+> <investor address>');
  process.exit(1);
}
if (!adminReady) throw new Error("Set a chain provider and ADMIN_MNEMONIC in .env.local first.");

const GOAL = 1_000; // 10 units of $100; investors get back up to 1.10x
if (!companies.get(id))
  db.prepare(`insert into companies (id, code, company, sector, blurb, share, months, est_yearly, expected_loss, min_payment, maturity, revenue, stage)
    values (?, ?, ?, 'Retail', ?, 12, 12, 15, 3, '$10 a month', '12 months', '[]', 'Active')`)
    .run(id, `MRD-${id.slice(-3).toUpperCase()}`, name, `${name} sells through Mercado Pago and pays back 12% of its monthly sales.`);

let noteId = companies.get(id)!.note_id;
if (!noteId) {
  console.log(`Admin wallet: ${(await adminAda()).toFixed(1)} test ADA`);
  noteId = await openActiveNote({ company: name, sector: "Retail", blurb: `${name} pays back 12% of its monthly sales.`, goal: GOAL, months: 12 },
    investor, (n) => companies.link(id, n), (step, tx) => console.log(`  ${step}: https://preprod.cardanoscan.io/transaction/${tx}`));
}
console.log(`Note ${noteId} is active.`);

if (!facilityOf(id)) {
  run("insert into facilities (company_id, total_due_cents, share_bps, minimum_cents, starts_on) values (?, ?, 1200, 1000, ?)", id, GOAL * 110, periodOf(Date.now()));
  record(id, "account", `Financing opened: $${GOAL * 1.1} in total, 12% of sales, at least $10 a month`);
}
await acceptInvite(invite(id, email), password);
console.log(`Portal login: ${email}`);
