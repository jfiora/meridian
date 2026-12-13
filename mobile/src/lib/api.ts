// The Meridian API (../../backend). In development the API runs on the same
// computer as Metro, so its address is taken from where the app was loaded;
// set EXPO_PUBLIC_API_URL to point elsewhere (an ngrok URL, a server).

import Constants from "expo-constants";
import { Platform } from "react-native";

// On the web the API is on the same machine as the page; on a phone, the same
// machine as Metro.
// A build run from Xcode has no Expo hostUri; there the JS bundle's URL gives
// the Mac's address.
const devServer = (): string | undefined => {
  try {
    // React Native's own helper; it ships without type declarations.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const getDevServer = require("react-native/Libraries/Core/Devtools/getDevServer").default as () => {
      url: string;
      bundleLoadedFromServer: boolean;
    };
    const { url, bundleLoadedFromServer } = getDevServer();
    return bundleLoadedFromServer ? url.match(/^https?:\/\/([^:/]+)/)?.[1] : undefined;
  } catch {
    return undefined;
  }
};
const host =
  Platform.OS === "web" ? globalThis.location?.hostname : (Constants.expoConfig?.hostUri?.split(":")[0] ?? devServer());
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? (host ? `http://${host}:8787` : "http://localhost:8787")).replace(/\/$/, "");

export type Profile = {
  founded: number;
  employees: number;
  city: string;
  customers: string;
  website: string;
  tint: string;
  image?: string; // a photo of the company
  useOfFunds: { label: string; pct: number }[];
  milestones: string[];
  risk: { grade: "A" | "B" | "C" | "D"; reasons: string[] };
  team: { name: string; role: string; bio: string }[];
  paid?: { months: number; late: number[] };
};

export type Stage = "Funding" | "Active" | "Repaid";

export type Note = {
  id: string;
  code: string;
  company: string;
  sector: string;
  blurb: string;
  share: number; // % of monthly sales shared
  cap: number; // repayment multiple
  reserve?: number; // % of the money raised kept for investors
  months: number; // expected months to be paid back
  estYearly: number; // estimated yearly return, %
  expectedLoss: number; // %
  minPayment: string;
  maturity: string;
  revenue: { month: string; value: number }[]; // thousands of USD
  raised: number;
  goal: number;
  investors: number;
  closesInDays: number;
  stage: Stage;
  unitPrice: number; // dollars per unit: the minimum, and the step
  open: boolean; // linked to an on-chain note that is raising
  profile: Profile | null;
  recent: { name: string; amount: number; at: number }[]; // latest investments made in the app
  noteId: string | null;
};

export type User = { address: string; name: string; funded: number; kyc: "pending" | "verified" | "failed" };
export type Position = { noteId: string; invested: number; received: number; pending: number };
export type Portfolio = { balance: number; ada: number; positions: Position[] };
export type ActivityItem = {
  id: string; at: number; kind: "invest" | "claim" | "deposit" | "withdraw" | "refund";
  title: string; detail: string; amount: number; noteId: string | null; txHash: string | null;
};
export type Unsigned = { tx: string; txHash: string; amount: number };
export type TxKind = "buy" | "claim" | "refund" | "add-money" | "withdraw" | "withdraw-wallet";

async function call<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API_URL + path, body === undefined ? undefined : {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Can’t reach Meridian. Check your connection.");
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json as { error?: string }).error ?? `Something went wrong (${res.status}).`);
  return json as T;
}

export const api = {
  signUp: (address: string, name: string) => call<User>("/users", { address, name }),
  testAda: (address: string) => call<{ ok: true; ada: number }>("/faucet/ada", { address }),
  user: (address: string) => call<User>(`/users/${address}`),
  notes: () => call<Note[]>("/notes"),
  portfolio: (address: string) => call<Portfolio>(`/portfolio/${address}`),
  activity: (address: string) => call<ActivityItem[]>(`/activity/${address}`),
  build: (kind: TxKind, body: { address: string; noteId?: string; amount?: number; to?: string }) =>
    call<Unsigned>(`/tx/${kind}`, body),
  confirmed: (txHash: string, address?: string) =>
    call<{ confirmed: boolean; settled: boolean }>(`/tx/${txHash}${address ? `?address=${address}` : ""}`),
  submit: (b: { tx: string; txHash: string; vkey: string; signature: string }) => call<{ txHash: string }>("/tx/submit", b),
};
