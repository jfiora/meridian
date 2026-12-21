import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { makeWorld } from "./testing/harness.js";

describe("MemoryChain", () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2026, 11, 1) });
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  it("deploys the whole protocol in memory", async () => {
    const w = await makeWorld();
    expect(w.chain.history.length).toBeGreaterThan(5);
    expect(await w.stableOf(w.investors[0].address)).toBe(10_000_000n);
  }, 120_000);
});
