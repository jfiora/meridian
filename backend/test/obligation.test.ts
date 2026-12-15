import assert from "node:assert/strict";
import { test } from "node:test";

import { addMonths, allocate, dueAt, installmentFor, nextBilling, periodOf, solvency, standing } from "../src/company/obligation.js";

const base = { shareBps: 1200, minimumCents: 1_100_000, remainingCents: 10_000_000 };

test("an installment is the share of sales, at least the minimum, at most what is left", () => {
  assert.equal(installmentFor({ ...base, salesCents: 20_000_000 }), 2_400_000);
  assert.equal(installmentFor({ ...base, salesCents: 0 }), 1_100_000);
  assert.equal(installmentFor({ ...base, salesCents: -500 }), 1_100_000);
  assert.equal(installmentFor({ ...base, salesCents: 20_000_000, remainingCents: 300 }), 300);
});

test("months follow the billing time zone", () => {
  assert.equal(periodOf(Date.parse("2027-01-01T02:00:00Z")), "2026-12"); // still December in Buenos Aires
  assert.equal(addMonths("2026-12", 1), "2027-01");
  assert.equal(addMonths("2027-01", -1), "2026-12");
  assert.equal(new Date(dueAt("2026-12")).toISOString(), "2027-01-05T12:00:00.000Z");
  assert.equal(nextBilling(Date.parse("2026-12-03T00:00:00Z")), Date.parse("2026-12-05T12:00:00Z"));
  assert.equal(nextBilling(Date.parse("2026-12-15T00:00:00Z")), Date.parse("2027-01-05T12:00:00Z"));
});

test("money covers the oldest installments first", () => {
  const now = Date.parse("2026-12-20T00:00:00Z");
  const out = allocate([
    { amount_cents: 100, due_at: Date.parse("2026-10-05") }, { amount_cents: 100, due_at: Date.parse("2026-11-05") }, { amount_cents: 100, due_at: Date.parse("2027-01-05") },
  ], 150, now);
  assert.deepEqual(out.map((x) => [x.paid_cents, x.state]), [[100, "paid"], [50, "overdue"], [0, "due"]]);
});

test("stopping the subscription or the connection is a breach, whatever else is fine", () => {
  const ok = { remainingCents: 1, accepted: true, overdue: 0, mandate: "authorized", connection: "connected" } as const;
  assert.equal(standing(ok), "current");
  assert.equal(standing({ ...ok, mandate: "broken" }), "breach");
  assert.equal(standing({ ...ok, connection: "revoked" }), "breach");
  assert.equal(standing({ ...ok, overdue: 1 }), "late");
  assert.equal(standing({ ...ok, mandate: "none" }), "setup");
  assert.equal(standing({ ...ok, remainingCents: 0, mandate: "broken" }), "repaid");
});

test("solvency compares the share of sales with the minimum payment", () => {
  const at = (sales: number[]) => solvency({ recentSalesCents: sales, shareBps: 1000, minimumCents: 1000, remainingCents: 12_000, overdue: 0 });
  assert.equal(at([20_000, 20_000, 20_000]).level, "healthy");
  assert.equal(at([20_000, 20_000, 20_000]).monthsLeft, 6);
  assert.equal(at([10_000, 10_000, 10_000]).level, "tight");
  assert.equal(at([5_000, 5_000, 5_000]).level, "at-risk");
  assert.equal(at([5_000, 5_000, 5_000]).monthsLeft, 12); // paced by the minimum
  assert.equal(at([]).level, "unknown");
});
