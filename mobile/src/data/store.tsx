// In-memory app state so the prototype flows work end to end: investing moves
// USDCx into a new position, claiming moves payouts into the wallet. It resets
// when the app reloads; the chain replaces it later.

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

import { INITIAL_ACTIVITY, INITIAL_BALANCE, INITIAL_POSITIONS, noteById, type Activity, type Position } from "./mock";

type Store = {
  balance: number;
  positions: Position[];
  activity: Activity[];
  claimable: (noteId?: string) => number;
  invest: (noteId: string, amount: number) => void;
  claim: (noteId?: string) => number;
};

const Ctx = createContext<Store | null>(null);

const pending = (p: Position) => p.payouts.filter((x) => !x.claimed).reduce((s, x) => s + x.amount, 0);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [balance, setBalance] = useState(INITIAL_BALANCE);
  const [positions, setPositions] = useState(INITIAL_POSITIONS);
  const [activity, setActivity] = useState(INITIAL_ACTIVITY);

  const store = useMemo<Store>(() => {
    const claimable = (noteId?: string) =>
      positions.filter((p) => !noteId || p.noteId === noteId).reduce((s, p) => s + pending(p), 0);

    const log = (a: Omit<Activity, "id" | "group" | "date">) =>
      setActivity((xs) => [{ ...a, id: String(Date.now()), group: "Today", date: "Today" }, ...xs]);

    return {
      balance,
      positions,
      activity,
      claimable,
      invest(noteId, amount) {
        const note = noteById(noteId);
        setBalance((b) => b - amount);
        setPositions((ps) => [{ noteId, invested: amount, received: 0, payouts: [] }, ...ps.filter((p) => p.noteId !== noteId)]);
        log({ kind: "invest", title: `You invested in ${note?.company}`, detail: "Raising", amount: -amount });
      },
      claim(noteId) {
        const total = claimable(noteId);
        if (total <= 0) return 0;
        setPositions((ps) =>
          ps.map((p) =>
            !noteId || p.noteId === noteId
              ? { ...p, received: p.received + pending(p), payouts: p.payouts.map((x) => ({ ...x, claimed: true })) }
              : p,
          ),
        );
        setBalance((b) => b + total);
        const n = positions.filter((p) => (!noteId || p.noteId === noteId) && pending(p) > 0).length;
        const who = noteId ? `From ${noteById(noteId)?.company}` : `From ${n} ${n === 1 ? "company" : "companies"}`;
        log({ kind: "claim", title: "You collected payments", detail: who, amount: total });
        return total;
      },
    };
  }, [balance, positions, activity]);

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore outside StoreProvider");
  return s;
}

export const usd = (n: number, decimals = 2) =>
  "$" + n.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
export const num = (n: number, decimals = 2) =>
  n.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

// Money as investors read it: "$5,000" for round amounts, "$386.40" otherwise.
// USDCx is a digital dollar, so balances are shown in dollars everywhere.
export const money = (n: number, cents?: boolean) => {
  const withCents = cents ?? Math.round(n * 100) % 100 !== 0;
  return usd(n, withCents ? 2 : 0);
};
