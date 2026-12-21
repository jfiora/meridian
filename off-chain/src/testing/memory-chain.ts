// An in-memory Cardano ledger for tests: no devnet, no network.
//
// It holds a UTxO set and a clock (the mocked `Date.now()`), serves the reads
// a `TxBuilder` and a `MeshWallet` make, and on submit applies a transaction
// only if a ledger would: its inputs exist and are unspent, its validity
// interval contains the current slot, every key it requires has signed it,
// and every Plutus script it runs passes when evaluated against the compiled
// code (Scalus, Mesh's offline evaluator). A rejected transaction throws and
// changes nothing.
//
// This lets the differential tests push thousands of transactions built by
// the real off-chain code through the real scripts in seconds.

import {
  type AccountInfo,
  customNetwork,
  DEFAULT_PROTOCOL_PARAMETERS,
  DEFAULT_V1_COST_MODEL_LIST,
  DEFAULT_V2_COST_MODEL_LIST,
  DEFAULT_V3_COST_MODEL_LIST,
  type NetworkConfig,
  type Protocol,
  type UTxO,
} from "@meshsdk/common";
import { deserializeAddress } from "@meshsdk/core";
import {
  deserializeTx,
  fromTxUnspentOutput,
  OfflineEvaluatorScalus,
  resolveTxHash,
  Serialization,
} from "@meshsdk/core-cst";
import blake from "blakejs";

const SLOT_MS = 1_000;

export class LedgerError extends Error {}

const key = (txHash: string, index: number) => `${txHash}#${index}`;

function paymentKeyHash(address: string): string | undefined {
  try {
    return deserializeAddress(address).pubKeyHash || undefined;
  } catch {
    return undefined;
  }
}

export class MemoryChain {
  readonly network: NetworkConfig;
  private readonly utxos = new Map<string, UTxO>();
  private readonly evaluator: OfflineEvaluatorScalus;
  private genesisCounter = 0;
  /** Every transaction applied, in order (CBOR). */
  readonly history: string[] = [];

  constructor(readonly systemStart: number) {
    this.network = customNetwork({
      name: "memory",
      systemStart,
      slotLengthMs: SLOT_MS,
      epochLength: 432_000,
    }) as NetworkConfig;
    this.evaluator = new OfflineEvaluatorScalus(this as never, undefined, {
      zeroTime: systemStart,
      zeroSlot: 0,
      slotLength: SLOT_MS,
    } as never);
  }

  // ------------------------------------------------------------ test setup

  /** Credit `lovelace` (and optional assets) to `address` out of thin air. */
  fund(address: string, lovelace: bigint, assets: Record<string, bigint> = {}): UTxO {
    const txHash = (++this.genesisCounter).toString(16).padStart(64, "0");
    const utxo: UTxO = {
      input: { txHash, outputIndex: 0 },
      output: {
        address,
        amount: [
          { unit: "lovelace", quantity: lovelace.toString() },
          ...Object.entries(assets).map(([unit, q]) => ({ unit, quantity: q.toString() })),
        ],
      },
    };
    this.utxos.set(key(txHash, 0), utxo);
    return utxo;
  }

  /** All unspent outputs (a snapshot). */
  all(): UTxO[] {
    return [...this.utxos.values()];
  }

  // ----------------------------------------------------------------- reads

  async fetchAddressUTxOs(address: string, asset?: string): Promise<UTxO[]> {
    return this.all().filter(
      (u) => u.output.address === address && (!asset || u.output.amount.some((a) => a.unit === asset)),
    );
  }

  async fetchUTxOs(hash: string, index?: number): Promise<UTxO[]> {
    return this.all().filter(
      (u) => u.input.txHash === hash && (index === undefined || u.input.outputIndex === index),
    );
  }

  async fetchProtocolParameters(): Promise<Protocol> {
    return DEFAULT_PROTOCOL_PARAMETERS;
  }

  async fetchCostModels(): Promise<number[][]> {
    return [DEFAULT_V1_COST_MODEL_LIST, DEFAULT_V2_COST_MODEL_LIST, DEFAULT_V3_COST_MODEL_LIST];
  }

  async fetchAccountInfo(): Promise<AccountInfo> {
    return { active: true, balance: "0", rewards: "0", withdrawals: "0" } as unknown as AccountInfo;
  }

  async get(path: string): Promise<unknown> {
    if (path.startsWith("blocks/latest")) {
      const slot = this.slotAt(Date.now());
      return { slot, time: Math.floor((this.systemStart + slot * SLOT_MS) / 1000), height: this.history.length };
    }
    throw new Error(`MemoryChain: no endpoint ${path}`);
  }

  async fetchAddressTxs(): Promise<never[]> { return []; }
  async fetchAssetAddresses(): Promise<never[]> { return []; }
  async fetchAssetMetadata(): Promise<never> { throw new Error("MemoryChain: no asset metadata"); }
  async fetchBlockInfo(): Promise<never> { throw new Error("MemoryChain: no blocks"); }
  async fetchCollectionAssets(): Promise<{ assets: never[] }> { return { assets: [] }; }
  async fetchTxInfo(): Promise<never> { throw new Error("MemoryChain: no tx info"); }
  async fetchGovernanceProposal(): Promise<never> { throw new Error("MemoryChain: no governance"); }

  // ---------------------------------------------------------------- submit

  slotAt(ms: number): number {
    return Math.floor((ms - this.systemStart) / SLOT_MS);
  }

  /** Phase-1 and phase-2 checks a ledger makes, then apply; throws and changes nothing otherwise. */
  async submitTx(cbor: string): Promise<string> {
    const tx = deserializeTx(cbor);
    const body = tx.body();
    const hash = resolveTxHash(cbor);

    // Inputs exist and are unspent; reference inputs exist.
    const spent = body.inputs().values().map((i) => key(i.transactionId(), Number(i.index())));
    for (const k of spent) if (!this.utxos.has(k)) throw new LedgerError(`input ${k} is missing or already spent`);
    for (const r of body.referenceInputs()?.values() ?? []) {
      const k = key(r.transactionId(), Number(r.index()));
      if (!this.utxos.has(k)) throw new LedgerError(`reference input ${k} is missing`);
    }

    // The validity interval contains the current slot.
    const slot = this.slotAt(Date.now());
    const from = body.validityStartInterval();
    const until = body.ttl();
    if (from !== undefined && slot < Number(from)) throw new LedgerError(`not valid yet: slot ${slot} < ${from}`);
    if (until !== undefined && slot >= Number(until)) throw new LedgerError(`expired: slot ${slot} >= ${until}`);

    // Every required key signed: required signers and key-locked inputs.
    const signed = new Set(
      (tx.witnessSet().vkeys()?.values() ?? []).map((w) =>
        blake.blake2bHex(Buffer.from(w.vkey(), "hex"), undefined, 28),
      ),
    );
    const required = new Set<string>((body.requiredSigners()?.values() ?? []).map((k) => String(k.value())));
    for (const k of spent) {
      const pkh = paymentKeyHash(this.utxos.get(k)!.output.address);
      if (pkh) required.add(pkh);
    }
    for (const r of required) if (!signed.has(r)) throw new LedgerError(`missing signature of ${r}`);

    // Every script passes (ScriptEvaluationError otherwise).
    await this.evaluator.evaluateTx(cbor);

    // Apply.
    for (const k of spent) this.utxos.delete(k);
    body.outputs().forEach((out, i) => {
      const unspent = new Serialization.TransactionUnspentOutput(
        new Serialization.TransactionInput(hash as never, BigInt(i)),
        out,
      );
      this.utxos.set(key(hash, i), fromTxUnspentOutput(unspent as never));
    });
    this.history.push(cbor);
    return hash;
  }
}
