import { BlockfrostProvider, KoiosProvider } from "../../../off-chain/src/browser.ts";

export const env = import.meta.env;
const hostedProvider = new BlockfrostProvider(`${location.origin}/api/blockfrost`);
const directProject = env.VITE_BLOCKFROST_PROJECT_ID?.trim();
const demeterKey = env.VITE_DEMETER_BLOCKFROST_KEY?.trim();
const koiosToken = env.VITE_KOIOS_TOKEN?.trim();
export const configured = directProject
  ? (directProject.startsWith("preprod") ? new BlockfrostProvider(directProject) : undefined)
  : demeterKey
    ? new BlockfrostProvider(`https://${demeterKey}.cardano-preprod.blockfrost-m1.demeter.run/api/v0`)
    : koiosToken
      ? new KoiosProvider("preprod", koiosToken)
      : env.PROD ? hostedProvider : undefined;

export const provider = configured ?? hostedProvider;

export function diagnostic(error: unknown) {
  let detail = error instanceof Error ? error.message : String(error);
  for (const secret of [directProject, demeterKey, koiosToken]) {
    if (secret) detail = detail.replaceAll(secret, "[redacted]");
  }
  return detail;
}
