// Fiat to USDC on Ethereum. Both providers give Meridian a permanent bank
// account that converts whatever arrives and sends USDC to its Ethereum wallet:
//   ARS  Ripio B2B, a CVU (on-ramp session)
//   USD  Bridge, a US account number (virtual account)
// Orders are read by polling and matched to a charge by the exact fiat amount.
import { request, toMinor } from "./rails/http.js";

const env = (k: string) => process.env[k]?.trim() ?? "";
export type RampOrder = { ref: string; currency: string; grossMinor: number; usdcMicro: number };

const micro = (s: string) => {
  const [whole, part = ""] = s.split(".");
  return Number(BigInt(whole) * 1_000_000n + BigInt(part.padEnd(6, "0").slice(0, 6)));
};

const RIPIO = () => env("RIPIO_BASE_URL") || "https://skala-sandbox.ripio.com";
export const ripioReady = () => !!(env("RIPIO_CLIENT_ID") && env("RIPIO_CLIENT_SECRET") && env("RIPIO_CUSTOMER_ID"));
let ripioToken: { value: string; until: number } | null = null;
async function ripio<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (!ripioToken || ripioToken.until < Date.now()) {
    const t = await request<{ access_token: string; expires_in: number }>("Ripio", `${RIPIO()}/oauth2/token/`, {
      method: "POST", body: new URLSearchParams({ grant_type: "client_credentials" }),
      headers: { Authorization: `Basic ${Buffer.from(`${env("RIPIO_CLIENT_ID")}:${env("RIPIO_CLIENT_SECRET")}`).toString("base64")}` },
    });
    ripioToken = { value: t.access_token, until: Date.now() + Math.max(0, t.expires_in - 60) * 1000 };
  }
  return request<T>("Ripio", RIPIO() + path, {
    method, headers: { Authorization: `Bearer ${ripioToken.value}`, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

/** ARS per dollar, fees included, for an amount typical of an installment. */
export async function arsRate() {
  const amount = 1_000_000;
  const q = await ripio<{ finalToAmount: string }>("POST", "/api/v1/quotes/", {
    customerId: env("RIPIO_CUSTOMER_ID"), fromCurrency: "ARS", toCurrency: env("RIPIO_ASSET") || "USDC", fromAmount: String(amount),
    chain: env("RIPIO_CHAIN") || "ETHEREUM_SEPOLIA", paymentMethodType: "bank_transfer",
  });
  return amount / Number(q.finalToAmount);
}

/** Opens (or updates) the CVU that turns pesos into USDC at `address`. */
export const openArsAccount = (address: string) =>
  ripio<{ fiatPaymentInstructions: { cvu?: string; alias?: string; status?: string } }>("POST", "/api/v1/onrampSession/", {
    customerId: env("RIPIO_CUSTOMER_ID"), paymentMethodType: "bank_transfer", chain: env("RIPIO_CHAIN") || "ETHEREUM_SEPOLIA",
    currency: env("RIPIO_ASSET") || "USDC", depositAddress: address,
  });

async function ripioOrders(since: number): Promise<RampOrder[]> {
  const out: RampOrder[] = [];
  for (let offset = 0; ; ) {
    const page = await ripio<{ count: number; transactions: any[] }>("GET",
      `/api/v1/onramp/?${new URLSearchParams({ startDate: new Date(since).toISOString(), limit: "100", offset: String(offset) })}`);
    for (const t of page.transactions)
      if (t.status === "COMPLETED" && t.customerId === env("RIPIO_CUSTOMER_ID") && t.grossAmount)
        out.push({ ref: `ripio:${t.transactionId}`, currency: t.fromCurrency, grossMinor: toMinor(Number(t.grossAmount), t.fromCurrency), usdcMicro: micro(t.amount) });
    offset += page.transactions.length;
    if (!page.transactions.length || offset >= page.count) return out;
  }
}

export const bridgeReady = () => !!(env("BRIDGE_API_KEY") && env("BRIDGE_CUSTOMER_ID") && env("BRIDGE_VIRTUAL_ACCOUNT_ID"));
async function bridgeOrders(since: number): Promise<RampOrder[]> {
  const base = env("BRIDGE_BASE_URL") || "https://api.sandbox.bridge.xyz/v0";
  const received = new Map<string, number>();
  const out: RampOrder[] = [];
  const events: any[] = [];
  for (let after = ""; ; ) {
    const page = await request<{ data: any[] }>("Bridge",
      `${base}/customers/${env("BRIDGE_CUSTOMER_ID")}/virtual_accounts/${env("BRIDGE_VIRTUAL_ACCOUNT_ID")}/history?limit=100${after ? `&starting_after=${after}` : ""}`,
      { headers: { "Api-Key": env("BRIDGE_API_KEY") } });
    events.push(...page.data);
    const last = page.data.at(-1);
    if (page.data.length < 100 || Date.parse(last.created_at) < since) break;
    after = last.id;
  }
  for (const e of events) if (e.type === "funds_received") received.set(e.deposit_id, toMinor(Number(e.amount), "USD"));
  for (const e of events) {
    const gross = received.get(e.deposit_id);
    if (e.type === "payment_processed" && gross !== undefined)
      out.push({ ref: `bridge:${e.deposit_id}`, currency: "USD", grossMinor: gross, usdcMicro: micro(e.receipt?.final_amount ?? e.amount) });
  }
  return out;
}

/** Fiat deposits that finished converting since `since`. */
export async function rampOrders(since: number): Promise<RampOrder[]> {
  return [...(ripioReady() ? await ripioOrders(since) : []), ...(bridgeReady() ? await bridgeOrders(since) : [])];
}
