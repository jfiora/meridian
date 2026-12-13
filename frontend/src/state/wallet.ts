export type Connection = "disconnected" | "connecting" | "connected" | "wrong-network" | "rejected" | "invalidated";
export type Eligibility = "not-checked" | "checking" | "authorized" | "unauthorized" | "unavailable";

export const walletState: { connection: Connection; eligibility: Eligibility; providerAvailable: boolean } = {
  connection: "disconnected",
  eligibility: "not-checked",
  providerAvailable: false,
};

/** The header button: the one thing the wallet needs next, or its address. */
export function renderWalletStatus(element: HTMLElement, address: string) {
  const text = walletState.connection === "connecting" ? "Connecting"
    : walletState.connection === "wrong-network" ? "Wrong network"
    : walletState.connection !== "connected" ? "Connect wallet"
    : walletState.eligibility === "unauthorized" ? "Verify wallet"
    : `${address.slice(0, 9)}…${address.slice(-4)}`;
  if (element.textContent !== text) element.textContent = text;
}
