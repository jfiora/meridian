import { hasBundledBlueprintFor, meridianCompiledCode } from "./meridian.js";
import { loadEnv } from "./node.js";

// `npm start`: report whether the Meridian validator is bundled and whether the
// environment is ready to submit transactions (see .env.example).

function main(): void {
  if (!hasBundledBlueprintFor()) {
    console.log("No Meridian blueprint bundled. Build on-chain first: just -f ../on-chain/Justfile build");
    return;
  }
  console.log(`Bundled meridian validator: ${meridianCompiledCode().length} hex chars`);
  const env = loadEnv();
  if (env.ok) console.log(`Environment ready (${env.env.network}, ${env.env.provider.kind}).`);
  else {
    console.log("To submit transactions, set the following (see .env.example):");
    for (const key of env.missing) console.log(`  - ${key}`);
  }
}

main();
