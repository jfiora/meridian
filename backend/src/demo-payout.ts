// Writes one month's payment from a company to each of its in-app investors,
// for a demo: on preprod the companies are still raising, so their notes can't
// pay yet. Investors collect it in the app like any payment.
//   npm run demo-payout -- "Pampa Foods"
import "./env.js";
import { companies, demoPayouts } from "./db.js";

const name = process.argv[2] ?? "Pampa Foods";
const row = companies.all().find((c) => c.company.toLowerCase() === name.toLowerCase());
if (!row) throw new Error(`No company called ${name}.`);

const investors = demoPayouts.investors(row.id);
if (!investors.length) console.log(`Nobody has invested in ${row.company} in the app yet.`);
for (const { address, invested } of investors) {
  // A month at the stated pace: the 1.10x cap spread over the expected months.
  const amount = Math.round(((invested * 1.1) / row.months) * 100) / 100;
  demoPayouts.add(address, row.id, amount);
  console.log(`${row.company} pays ${address.slice(0, 16)}… $${amount.toFixed(2)} (on $${invested} invested)`);
}
