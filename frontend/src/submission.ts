export type TransactionState = "building" | "awaiting wallet signature" | "signed" | "submitting" |
  "delivery unknown" | "submitted" | "confirmed" | "rejected" | "failed" | "expired";

type PendingState = Extract<TransactionState, "signed" | "submitting" | "delivery unknown" | "submitted">;
export type PendingTransaction = {
  label: string;
  hash: string;
  amount?: string;
  invalidHereafter?: number;
  state: PendingState;
};
const pendingKey = "meridian.preprod.pending-transaction";
const legacyKey = "meridian.preprod.pending-purchase";
const hashPattern = /^[a-f0-9]{64}$/i;
const pendingStates: readonly PendingState[] = ["signed", "submitting", "delivery unknown", "submitted"];

export function readPending(storage: Storage, session: Storage): PendingTransaction | undefined {
  const raw = storage.getItem(pendingKey);
  if (raw) {
    const value = JSON.parse(raw) as PendingTransaction;
    if (!hashPattern.test(value.hash) || typeof value.label !== "string" || !pendingStates.includes(value.state)) {
      throw new Error("The saved submission record is invalid. Reconcile it before sending another transaction.");
    }
    return value.state === "submitting" ? { ...value, state: "delivery unknown" } : value;
  }
  const hash = session.getItem(legacyKey);
  if (hash && hashPattern.test(hash)) return { label: "Buy", hash, state: "delivery unknown" };
}

export function savePending(storage: Storage, transaction: PendingTransaction) {
  storage.setItem(pendingKey, JSON.stringify(transaction));
}

export function clearPending(storage: Storage, session: Storage, hash: string) {
  if (readPending(storage, session)?.hash !== hash) return;
  session.removeItem(`${pendingKey}:${hash}`);
  session.removeItem(legacyKey);
  storage.removeItem(pendingKey);
}

type Signable = {
  txHash: string;
  signedTx?: string;
  validity?: { invalidHereafter?: number };
  sign(): Promise<unknown>;
};

export async function submitOnce(options: {
  built: Signable;
  label: string;
  amount?: string;
  storage: Storage;
  session: Storage;
  beforeSubmit(): Promise<void>;
  currentSlot(): Promise<number>;
  submit(bytes: string): Promise<string>;
  onState(state: TransactionState, hash: string): void;
}) {
  const { built, label, amount, storage, session, onState } = options;
  if (readPending(storage, session)) throw new Error("A previous transaction remains unresolved.");
  if (!hashPattern.test(built.txHash)) throw new Error("Invalid transaction hash.");
  onState("awaiting wallet signature", built.txHash);
  await built.sign();
  const bytes = built.signedTx;
  if (!bytes || !/^(?:[a-f0-9]{2})+$/i.test(bytes)) throw new Error("The wallet did not return a complete signed transaction.");
  const pending: PendingTransaction = { label, amount, hash: built.txHash, invalidHereafter: built.validity?.invalidHereafter, state: "signed" };
  // Signed CBOR can authorize a broadcast. Keep it in the originating tab, never logs or shared storage.
  session.setItem(`${pendingKey}:${pending.hash}`, bytes);
  savePending(storage, pending);
  onState("signed", pending.hash);
  await options.beforeSubmit();
  if (pending.invalidHereafter !== undefined && await options.currentSlot() >= pending.invalidHereafter) {
    clearPending(storage, session, pending.hash);
    onState("expired", pending.hash);
    return;
  }
  pending.state = "submitting";
  savePending(storage, pending);
  onState("submitting", pending.hash);

  try {
    const hash = await options.submit(bytes);
    pending.state = hash.toLowerCase() === pending.hash.toLowerCase() ? "submitted" : "delivery unknown";
  } catch {
    // After handoff, even a transport failure may mean the transaction reached the chain.
    pending.state = "delivery unknown";
  }
  // The durable pre-handoff record survives if persisting the outcome fails.
  savePending(storage, pending);
  onState(pending.state, pending.hash);
}
