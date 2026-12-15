// Every test file gets its own empty database and fake credentials.
process.env.DB_PATH = ":memory:";
process.env.APP_URL = "http://localhost:5173";
process.env.COMPANY_SECRET_KEY = "ab".repeat(32);
process.env.STRIPE_SECRET_KEY = "sk_test_x";
process.env.STRIPE_CONNECT_CLIENT_ID = "ca_x";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_a";
process.env.STRIPE_CONNECT_WEBHOOK_SECRET = "whsec_b";
process.env.MERCADOPAGO_ACCESS_TOKEN = "TEST-x";
process.env.MERCADOPAGO_CLIENT_ID = "123";
process.env.MERCADOPAGO_CLIENT_SECRET = "s";
process.env.MERCADOPAGO_WEBHOOK_SECRET = "mpsecret";
for (const k of ["BLOCKFROST_PROJECT_ID", "BLOCKFROST_URL", "DEMETER_BLOCKFROST_KEY", "ADMIN_MNEMONIC", "SETTLEMENT_MODE", "ARS_PER_USD"]) delete process.env[k];

type Call = { method: string; url: string; body: string };
/** Replaces the network: the first handler whose key is in "METHOD url" answers. */
export function network(handlers: Record<string, (c: Call) => unknown>) {
  const calls: Call[] = [];
  globalThis.fetch = (async (url: string | URL, init: RequestInit = {}) => {
    const call = { method: init.method ?? "GET", url: String(url), body: init.body ? String(init.body) : "" };
    calls.push(call);
    const key = Object.keys(handlers).find((k) => `${call.method} ${call.url}`.includes(k));
    if (!key) throw new Error(`Unexpected request: ${call.method} ${call.url}`);
    const out = handlers[key](call);
    return out instanceof Response ? out : Response.json(out);
  }) as typeof fetch;
  return calls;
}
