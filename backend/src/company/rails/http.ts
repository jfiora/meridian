// One JSON request with a timeout. Errors carry the status and the provider's
// message, never the request (it holds credentials).
export class ProviderError extends Error {
  constructor(public provider: string, public status: number, message: string) { super(`${provider} ${status}: ${message}`); }
}

export async function request<T>(provider: string, url: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
  const text = await r.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!r.ok) {
    const m = json?.error?.message ?? json?.message ?? json?.detail?.message ?? json?.error_description ?? json?.error ?? "request failed";
    throw new ProviderError(provider, r.status, String(typeof m === "string" ? m : JSON.stringify(m)).slice(0, 200));
  }
  return json as T;
}

/** {a: {b: [1]}} → a[b][0]=1, the form encoding Stripe uses. */
export function form(value: Record<string, unknown>, out = new URLSearchParams(), prefix = ""): URLSearchParams {
  for (const [k, v] of Object.entries(value)) {
    if (v === undefined || v === null) continue;
    const name = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") form(v as Record<string, unknown>, out, name);
    else out.set(name, String(v));
  }
  return out;
}

// Amounts in minor units, for currencies without cents too.
const NO_CENTS = new Set(["BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF"]);
export const decimals = (currency: string) => (NO_CENTS.has(currency.toUpperCase()) ? 0 : 2);
export const toMinor = (amount: number, currency: string) => Math.round(amount * 10 ** decimals(currency));
export const fromMinor = (minor: number, currency: string) => minor / 10 ** decimals(currency);
