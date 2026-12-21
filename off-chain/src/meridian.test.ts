import { describe, expect, it } from "vitest";

import {
  admitInvestor,
  BPS,
  decodeMeridianDatum,
  MAX_INVESTORS,
  maxDeposit,
  noteIdOf,
  pendingPayout,
  PINNED_INVESTORS,
  positionToData,
  type ProtocolSettings,
  SCALE,
  splitDeposit,
  type VaultDatum,
  vaultToData,
} from "./meridian.js";
import { serializeData } from "@meshsdk/core";

const settings: ProtocolSettings = { treasuryPolicy: "d1".repeat(28), treasuryName: "", issueFeeBps: 150n, payoutFeeBps: 50n, allowlistPolicy: "a1".repeat(28), allowlistName: "" };
const vault: VaultDatum = {
  noteId: "44".repeat(28),
  terms: {
    issuer: "11".repeat(28), stablePolicy: "b1".repeat(28), stableName: "55534443", unitPrice: 1000n,
    maxUnits: 100n, capBps: 11000n, reserveBps: 1000n, maturity: 1_000_000, recovery: 2_000_000, fundingDeadline: 600_000,
  },
  sold: 10n,
  stage: { kind: "active", acc: 199n * SCALE, paid: 1990n, raised: 10000n },
  pledges: 0n,
};

describe("meridian bindings", () => {
  it("round-trips vault and position datums", () => {
    const v = decodeMeridianDatum(serializeData(vaultToData(vault), "Mesh"));
    expect(v).toEqual({ kind: "vault", datum: vault });
    const position = { noteId: vault.noteId, owner: "22".repeat(28), units: 4n, snapshot: 0n };
    expect(decodeMeridianDatum(serializeData(positionToData(position), "Mesh"))).toEqual({ kind: "position", datum: position });
  });

  it("computes pro-rata payouts with the accumulator", () => {
    expect(pendingPayout({ noteId: vault.noteId, owner: "", units: 4n, snapshot: 0n }, vault)).toBe(796n);
  });

  it("splits deposits and never exceeds the cap", () => {
    expect(splitDeposit(2000n, settings)).toEqual({ fee: 10n, net: 1990n });
    const max = maxDeposit(vault, settings);
    const room = (10000n * 11000n) / BPS - 1990n;
    expect(splitDeposit(max, settings).net).toBeLessThanOrEqual(room);
    expect(splitDeposit(max + 1n, settings).net).toBeGreaterThan(room);
  });

  it("admits investors without ever locking the allow-list", () => {
    const full = Array.from({ length: MAX_INVESTORS }, (_, i) => `k${i}`);
    expect(admitInvestor(["a"], "b")).toEqual(["a", "b"]);
    expect(admitInvestor(full, "k3")).toBe(full);
    const next = admitInvestor(full, "new");
    expect(next).toHaveLength(MAX_INVESTORS);
    expect(next.at(-1)).toBe("new");
    expect(next.slice(0, PINNED_INVESTORS)).toEqual(full.slice(0, PINNED_INVESTORS));
    expect(next).not.toContain(`k${PINNED_INVESTORS}`);
  });

  it("derives a 28-byte note id from the seed", () => {
    expect(noteIdOf({ txHash: "ab".repeat(32), outputIndex: 3 })).toMatch(/^[0-9a-f]{56}$/);
  });
});
