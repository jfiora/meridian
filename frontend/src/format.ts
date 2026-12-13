// How the app writes money, dates and terms. One place, so every screen agrees.

const whole = new Intl.NumberFormat("en-US");
const DAY = 86_400_000;

/** Stablecoin base units (6 decimals) as dollars: $1,000 or $29,850.07. */
export function money(value: bigint): string {
  if (value > 0n && value < 10_000n) return "<$0.01";
  const cents = value / 10_000n;
  const rest = cents % 100n;
  return `$${whole.format(cents / 100n)}${rest ? `.${String(rest).padStart(2, "0")}` : ""}`;
}

/** $250K, for progress lines where the exact cents don't matter. */
export function compact(value: bigint): string {
  const dollars = value / 1_000_000n;
  return dollars >= 1_000n && dollars % 1_000n === 0n ? `$${whole.format(dollars / 1_000n)}K` : money(value);
}

const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
export const date = (ms: number) => day.format(ms);

export function timeLeft(deadline: number, now = Date.now()): string {
  const left = deadline - now;
  if (left <= 0) return "Closed";
  const days = Math.ceil(left / DAY);
  if (days > 1) return `${days} days left`;
  const hours = Math.ceil(left / 3_600_000);
  return hours > 1 ? `${hours} hours left` : "Less than an hour left";
}

export const multiple = (capBps: bigint) => `${(Number(capBps) / 10_000).toFixed(2)}x`;
export const percentOf = (bps: bigint) => `${Number(bps) / 100}%`;

export function progressOf(value: bigint, total: bigint): number {
  return total > 0n ? Math.min(100, Math.max(0, Number((value * 1000n) / total) / 10)) : 0;
}

/**
 * Yearly return of a note that pays equal monthly amounts until `cap` (1.10)
 * is reached after `months`, once `loss` percent is written off. Yearly
 * compounding of the monthly rate, so anyone can check it against the terms.
 */
export function yearlyReturn(cap: number, months: number, loss: number): number {
  const total = cap * (1 - loss / 100);
  const payments = Array.from({ length: Math.ceil(months) }, (_, i) => (Math.min(1, months - i) * total) / months);
  let low = -0.5;
  let high = 1;
  for (let i = 0; i < 60; i++) {
    const rate = (low + high) / 2;
    const value = payments.reduce((sum, payment, month) => sum + payment / (1 + rate) ** (month + 1), 0);
    if (value > 1) low = rate;
    else high = rate;
  }
  return ((1 + low) ** 12 - 1) * 100;
}

export const shortId = (id: string) => `${id.slice(0, 8)}…${id.slice(-6)}`;

const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (value: string) => value.replace(/[&<>"']/g, c => entities[c]);
