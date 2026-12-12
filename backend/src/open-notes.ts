// Opens on-chain notes for the companies that are raising but not linked yet,
// so investors can buy them. Run once: `npm run open-notes`.
import "./env.js";
import { adminAda, adminReady, openNote } from "./chain.js";
import { companies } from "./db.js";

if (!adminReady) {
  console.error("Set a chain provider and ADMIN_MNEMONIC in .env.local first.");
  process.exit(1);
}

const todo = companies.all().filter((c) => c.stage === "Funding" && !c.note_id);
console.log(`Admin wallet: ${(await adminAda()).toFixed(1)} test ADA. ${todo.length} companies to open.`);

for (const c of todo) {
  process.stdout.write(`• ${c.company}… `);
  try {
    const { noteId, txHash } = await openNote(c, (id) => companies.link(c.id, id));
    console.log(`open: note ${noteId.slice(0, 12)}… tx ${txHash}`);
  } catch (e) {
    companies.unlink(c.id);
    console.log(`failed: ${String((e as Error)?.message ?? e).slice(0, 300)}`);
  }
}
console.log(`Admin wallet now: ${(await adminAda()).toFixed(1)} test ADA.`);
