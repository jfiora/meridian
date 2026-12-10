// `npx tsx src/company.ts <noteIdPrefix> [network]`: the company profile a note
// was published with (metadata of its CreateNote tx), read back from the chain.

import { readFileSync } from "node:fs";

import { fetchCompany, listVaults, parseDeployment } from "./meridian.js";
import { createProvider, loadEnv } from "./node.js";

async function main() {
  const env = loadEnv();
  if (!env.ok) throw new Error(`Missing: ${env.missing.join(", ")}`);
  const { dep } = parseDeployment(readFileSync(`deployment.${process.argv[3] ?? env.env.network}.json`, "utf-8"));
  const provider = createProvider(env.env.provider);
  const vault = (await listVaults(provider, dep)).find((v) => v.datum.noteId.startsWith(process.argv[2] ?? ""));
  if (!vault) throw new Error("note not found");
  console.log(vault.datum.noteId, await fetchCompany(provider as never, dep, vault.datum.noteId));
}

main().catch((e) => {
  console.error(`✗ ${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
