// App state, backed by the Meridian API (src/lib/api.ts) and the wallet on this
// phone (src/lib/wallet.ts). Every money action is: the server builds the
// transaction → Face ID unlocks the key → the phone signs → the server sends it.
//
// The chain takes ~20–60 s to show a sent transaction. Until it does, the
// action's effect is applied on top of what the server reports, so balances
// move the moment the investor confirms.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { api, type ActivityItem, type Note, type Portfolio, type Position, type TxKind, type User } from "@/lib/api";
import { Cancelled, createWallet, forgetWallet, savedAddress, sign } from "@/lib/wallet";

export type { Note, Position, User } from "@/lib/api";
export type Activity = ActivityItem & { group: string; date: string };

/** How a sent, not yet confirmed transaction changes the portfolio. */
type Pending = { txHash: string; at: number; seen?: number; apply: (p: Portfolio) => Portfolio };

type Store = {
  loaded: boolean;
  address: string | null;
  user: User | null;
  notes: Note[];
  note: (id: string) => Note | undefined;
  balance: number;
  ada: number;
  positions: Position[];
  activity: Activity[];
  error: string | null;
  claimable: (noteId?: string) => number;
  refresh: () => Promise<void>;
  signUp: (name: string) => Promise<void>;
  invest: (noteId: string, amount: number) => Promise<{ txHash: string; amount: number }>;
  claim: (noteId?: string) => Promise<number>;
  addMoney: (amount: number) => Promise<void>;
  /** Asks the server's test faucet for ADA to pay network fees. */
  getTestAda: () => Promise<void>;
  /** `to` is a Cardano address, or "wallet" for Apple Wallet. */
  withdraw: (to: string, amount: number) => Promise<void>;
  removeWallet: () => Promise<void>;
};

const Ctx = createContext<Store | null>(null);
const EMPTY: Portfolio = { balance: 0, ada: 0, positions: [] };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function dated(a: ActivityItem): Activity {
  const d = new Date(a.at);
  const days = (Date.now() - a.at) / 86_400_000;
  const group = new Date().toDateString() === d.toDateString() ? "Today"
    : days < 7 ? "This week"
      : d.toLocaleDateString("en-US", { month: "long" });
  return { ...a, group, date: `${MONTHS[d.getMonth()]} ${d.getDate()}` };
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [loaded, setLoaded] = useState(false);
  const [address, setAddress] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [chain, setChain] = useState<Portfolio>(EMPTY);
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [error, setError] = useState<string | null>(null);
  const pendingRef = useRef(pending);
  useEffect(() => {
    pendingRef.current = pending;
  }, [pending]);

  const refresh = useCallback(async () => {
    const me = address;
    try {
      const [n, p, a, u] = await Promise.all([
        api.notes(),
        me ? api.portfolio(me).catch(() => null) : null,
        me ? api.activity(me) : [],
        me ? api.user(me).catch(() => null) : null,
      ]);
      setNotes(n);
      setItems(a);
      if (u) setUser(u);
      setError(null);
      // Keep each tx's optimistic effect until the wallet's balance shows it,
      // so the balance never jumps back while the chain's index catches up.
      const now = Date.now();
      const checks = await Promise.all(pendingRef.current.map(async (x) => {
        const r = await api.confirmed(x.txHash, me ?? undefined).catch(() => null);
        const seen = x.seen ?? (r?.confirmed ? now : undefined);
        const done = !!r?.settled || (seen !== undefined && now - seen > 30_000) || now - x.at > 5 * 60_000;
        return { txHash: x.txHash, seen, done };
      }));
      const fresh = checks.some((x) => x.done) && me ? await api.portfolio(me).catch(() => null) : null;
      setPending((xs) => xs
        .map((x) => ({ ...x, seen: checks.find((c) => c.txHash === x.txHash)?.seen ?? x.seen }))
        .filter((x) => !checks.find((c) => c.txHash === x.txHash)?.done || (!fresh && !p)));
      // A failed read keeps the last known balance: never show $0 by mistake.
      if (fresh ?? p) setChain((fresh ?? p)!);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [address]);

  useEffect(() => {
    savedAddress().then((a) => {
      setAddress(a);
      setLoaded(true);
    }, () => setLoaded(true));
  }, []);

  // Refresh on start, then every 15 s (every 5 s while a tx is confirming).
  useEffect(() => {
    if (!loaded) return;
    const now = setTimeout(refresh, 0);
    const t = setInterval(refresh, pending.length ? 5_000 : 15_000);
    return () => {
      clearTimeout(now);
      clearInterval(t);
    };
  }, [loaded, refresh, pending.length]);

  const store = useMemo<Store>(() => {
    const view = pending.reduce((p, x) => x.apply(p), chain);
    const note = (id: string) => notes.find((n) => n.id === id);
    const claimable = (noteId?: string) =>
      view.positions.filter((p) => !noteId || p.noteId === noteId).reduce((s, p) => s + p.pending, 0);

    const me = () => {
      if (!address) throw new Error("Create your account first.");
      return address;
    };

    /** Build each tx on the server, sign them all with one Face ID, send them. */
    async function run(prompt: string, txs: { kind: TxKind; noteId?: string; amount?: number; to?: string }[]) {
      const from = me();
      const built = [];
      for (const t of txs) built.push(await api.build(t.kind, { address: from, ...t }));
      const sigs = await sign(built.map((b) => b.txHash), prompt);
      const sent = [];
      for (const [i, b] of built.entries()) sent.push({ ...(await api.submit({ tx: b.tx, txHash: b.txHash, ...sigs[i] })), amount: b.amount });
      return sent;
    }

    const optimistic = (txHash: string, apply: Pending["apply"]) =>
      setPending((xs) => [...xs, { txHash, at: Date.now(), apply }]);

    const after = () => setTimeout(refresh, 300);

    return {
      loaded,
      address,
      user,
      notes,
      note,
      balance: view.balance,
      ada: view.ada,
      positions: view.positions,
      activity: items.map(dated),
      error,
      claimable,
      refresh,

      async signUp(name) {
        const a = (await savedAddress()) ?? (await createWallet());
        setUser(await api.signUp(a, name));
        setAddress(a);
      },

      async invest(noteId, amount) {
        const n = note(noteId);
        const [tx] = await run(`Invest ${money(amount)} in ${n?.company ?? "this company"}`, [{ kind: "buy", noteId, amount }]);
        optimistic(tx.txHash, (p) => {
          const has = p.positions.find((x) => x.noteId === noteId);
          return {
            ...p,
            balance: p.balance - tx.amount,
            positions: has
              ? p.positions.map((x) => (x.noteId === noteId ? { ...x, invested: x.invested + tx.amount } : x))
              : [{ noteId, invested: tx.amount, received: 0, pending: 0 }, ...p.positions],
          };
        });
        after();
        return tx;
      },

      async claim(noteId) {
        const ids = view.positions.filter((p) => p.pending > 0 && (!noteId || p.noteId === noteId)).map((p) => p.noteId);
        if (!ids.length) return 0;
        const sent = await run(`Collect ${money(claimable(noteId), true)}`, ids.map((id) => ({ kind: "claim" as const, noteId: id })));
        sent.forEach((tx, i) =>
          optimistic(tx.txHash, (p) => ({
            ...p,
            balance: p.balance + tx.amount,
            positions: p.positions.map((x) =>
              x.noteId === ids[i] ? { ...x, pending: 0, received: x.received + tx.amount } : x),
          })));
        after();
        return sent.reduce((s, t) => s + t.amount, 0);
      },

      async getTestAda() {
        if (!address) throw new Error("Create your account first.");
        await api.testAda(address);
        await refresh();
      },

      async addMoney(amount) {
        const [tx] = await run(`Add ${money(amount)}`, [{ kind: "add-money", amount }]);
        optimistic(tx.txHash, (p) => ({ ...p, balance: p.balance + tx.amount }));
        after();
      },

      async withdraw(to, amount) {
        const [tx] = await run(
          to === "wallet" ? `Withdraw ${money(amount)} to Apple Wallet` : `Withdraw ${money(amount)}`,
          [to === "wallet" ? { kind: "withdraw-wallet", amount } : { kind: "withdraw", to, amount }],
        );
        optimistic(tx.txHash, (p) => ({ ...p, balance: p.balance - tx.amount }));
        after();
      },

      async removeWallet() {
        await forgetWallet();
        setAddress(null);
        setUser(null);
        setChain(EMPTY);
        setItems([]);
        setPending([]);
      },
    };
  }, [loaded, address, user, notes, chain, items, pending, error, refresh]);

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

/** Companies pay from monthly sales; investors collect whenever they like. */
export const PAYMENT_EVERY = "month";

/** A short, readable message for a failed action; null when Face ID was cancelled. */
export function problem(e: unknown) {
  if (e instanceof Cancelled) return null;
  return e instanceof Error ? e.message : String(e);
}
