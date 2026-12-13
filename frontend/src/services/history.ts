// What happened to a note, read from its transactions. Every step of a note
// spends and recreates its vault, so comparing one vault with the next says
// what each transaction did. Confirmed transactions never change: cache them.
import { decodeMeridianDatum, meridianAddress, nftName, reserveAddress, type Deployment, type VaultDatum } from "../../../off-chain/src/browser.ts";

export type HistoryEvent = {
  noteId: string;
  hash: string;
  time: number;
  kind: "created" | "invested" | "refunded" | "closed" | "paid" | "reserve" | "collected" | "updated";
  amount?: bigint;
};

type Output = { address: string; amount: { unit: string; quantity: string }[]; inline_datum?: string | null };
type Input = Output & { reference?: boolean; collateral?: boolean };
type Getter = { get(path: string): Promise<unknown> };

const utxosOf = new Map<string, Promise<{ inputs: Input[]; outputs: Output[] }>>();

function readUtxos(api: Getter, hash: string) {
  const known = utxosOf.get(hash);
  if (known) return known;
  const next = api.get(`txs/${hash}/utxos`) as Promise<{ inputs: Input[]; outputs: Output[] }>;
  utxosOf.set(hash, next);
  next.catch(() => utxosOf.delete(hash));
  return next;
}

export async function loadHistory(api: Getter, dep: Deployment, noteId: string): Promise<HistoryEvent[]> {
  const vaultAddress = meridianAddress(dep);
  const reserve = reserveAddress(dep, noteId);
  const nft = (output: Output) => output.amount.some(asset => asset.unit.endsWith(nftName(noteId)) && asset.quantity === "1");
  const vaultUtxos = await api.get(`addresses/${vaultAddress}/utxos`) as Output[];
  const unit = vaultUtxos.find(nft)?.amount.find(asset => asset.unit.endsWith(nftName(noteId)))?.unit;
  if (!unit) return [];
  const transactions = await api.get(`assets/${unit}/transactions?order=asc&count=100`) as { tx_hash: string; block_time: number }[];
  const details = await Promise.all(transactions.map(tx => readUtxos(api, tx.tx_hash)));

  const events: HistoryEvent[] = [];
  let before: { datum: VaultDatum; stable: bigint } | undefined;
  transactions.forEach((tx, index) => {
    const { inputs, outputs } = details[index];
    const output = outputs.find(candidate => candidate.address === vaultAddress && nft(candidate));
    if (!output?.inline_datum) return;
    const decoded = decodeMeridianDatum(output.inline_datum);
    if (decoded.kind !== "vault") return;
    const { datum } = decoded;
    const stableUnit = datum.terms.stablePolicy + datum.terms.stableName;
    const stable = output.amount.filter(asset => asset.unit === stableUnit).reduce((sum, asset) => sum + BigInt(asset.quantity), 0n);
    const event = (kind: HistoryEvent["kind"], amount?: bigint) =>
      events.push({ noteId, hash: tx.tx_hash, time: tx.block_time * 1000, kind, amount });
    if (!before) event("created");
    else if (before.datum.stage.kind === "funding" && datum.stage.kind === "active") event("closed", datum.stage.raised);
    else if (datum.stage.kind === "funding") {
      const change = (datum.sold - before.datum.sold) * datum.terms.unitPrice;
      event(change > 0n ? "invested" : change < 0n ? "refunded" : "updated", change < 0n ? -change : change || undefined);
    } else if (before.datum.stage.kind === "active" && datum.stage.paid > before.datum.stage.paid) {
      const fromReserve = inputs.some(input => !input.reference && !input.collateral && input.address === reserve);
      event(fromReserve ? "reserve" : "paid", datum.stage.paid - before.datum.stage.paid);
    } else event(stable < before.stable ? "collected" : "updated", stable < before.stable ? before.stable - stable : undefined);
    before = { datum, stable };
  });
  return events.reverse();
}
