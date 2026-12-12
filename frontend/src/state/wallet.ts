export type Connection = "disconnected" | "connecting" | "connected" | "wrong-network" | "rejected" | "invalidated";
export type Eligibility = "not-checked" | "checking" | "authorized" | "unauthorized" | "unavailable";

export const walletState: { connection: Connection; eligibility: Eligibility; providerAvailable: boolean } = {
  connection: "disconnected",
  eligibility: "not-checked",
  providerAvailable: false,
};

const connectionLabels: Record<Connection, string> = {
  disconnected: "Wallet disconnected",
  connecting: "Connecting wallet",
  connected: "Wallet connected",
  "wrong-network": "Wrong network",
  rejected: "Connection rejected",
  invalidated: "Wallet session invalidated",
};

const eligibilityLabels: Record<Eligibility, string> = {
  "not-checked": "Eligibility not checked",
  checking: "Checking eligibility",
  authorized: "Authorized investor",
  unauthorized: "Authorization required",
  unavailable: "Unable to verify authorization",
};

export function renderWalletStatus(element: HTMLElement, provider: string | undefined, address: string) {
  const shortened = address ? `${address.slice(0, 14)}…${address.slice(-6)}` : "";
  const connection = connectionLabels[walletState.connection];
  const network = walletState.providerAvailable ? "Preprod" : "Provider unavailable";
  const eligibility = walletState.connection === "connected" ? eligibilityLabels[walletState.eligibility] : "";
  const text = [connection, provider, shortened, network, eligibility].filter(Boolean).join(" · ");
  if (element.textContent !== text) element.textContent = text;
}
