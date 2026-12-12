import assert from "node:assert/strict";
import { test } from "node:test";
import { clearPending, readPending, submitOnce } from "../src/submission.ts";

const hash = "ab".repeat(32);
const bytes = "84a001a0f5f6";
class MemoryStorage {
  #items = new Map();
  getItem(key) { return this.#items.get(key) ?? null; }
  setItem(key, value) { this.#items.set(key, value); }
  removeItem(key) { this.#items.delete(key); }
}

function fixture(label = "Mint tUSDCx") {
  const states = [];
  const storage = new MemoryStorage();
  const session = new MemoryStorage();
  const args = {
    label, storage, session,
    built: { txHash: hash, signedTx: bytes, validity: { invalidHereafter: 100 }, async sign() {} },
    async beforeSubmit() {},
    async currentSlot() { return 99; },
    async submit(actual) {
      assert.equal(actual, bytes);
      return hash;
    },
    onState(state, txHash) {
      assert.equal(txHash, hash);
      states.push(state);
    },
  };
  return { states, storage, session, args };
}

for (const operation of ["Mint tUSDCx", "Buy", "Claim", "Create note", "Close funding", "Deposit revenue",
  "Refund", "Transfer units", "Pull reserve", "Release collateral", "Seize collateral"]) {
  test(`${operation}: one delivery followed by a durable unresolved record`, async () => {
    const { states, storage, session, args } = fixture(operation);
    await submitOnce(args);
    assert.deepEqual(states, ["awaiting wallet signature", "signed", "submitting", "submitted"]);
    assert.equal(readPending(storage, session).state, "submitted");
    await assert.rejects(submitOnce(args), /previous transaction remains unresolved/);
    clearPending(storage, session, hash);
    assert.equal(readPending(storage, session), undefined);
  });
}

for (const fault of ["HTTP 405", "HTTP 404", "network disconnected", "CORS preflight rejected"]) {
  test(`${fault}: preserve bytes and hash; do not retry`, async () => {
    const { states, storage, session, args } = fixture();
    let calls = 0;
    args.submit = async actual => { assert.equal(actual, bytes); calls++; throw new Error(fault); };
    await submitOnce(args);
    assert.equal(states.at(-1), "delivery unknown");
    assert.equal(readPending(storage, new MemoryStorage()).hash, hash);
    assert.equal(session.getItem(`meridian.preprod.pending-transaction:${hash}`), bytes);
    await assert.rejects(submitOnce(args), /previous transaction remains unresolved/);
    assert.equal(calls, 1);
  });
}

test("a rejected wallet signature never reaches submission", async () => {
  const { storage, session, args } = fixture();
  args.built.sign = async () => { throw new Error("User declined"); };
  args.submit = async () => assert.fail("Unexpected submission");
  await assert.rejects(submitOnce(args), /declined/);
  assert.equal(readPending(storage, session), undefined);
});

test("expired before handoff never reaches submission", async () => {
  const { states, storage, session, args } = fixture();
  args.currentSlot = async () => 100;
  args.submit = async () => assert.fail("Unexpected submission");
  await submitOnce(args);
  assert.equal(states.at(-1), "expired");
  assert.equal(readPending(storage, session), undefined);
});

test("storage failure blocks delivery", async () => {
  const { storage, args } = fixture();
  storage.setItem = () => { throw new Error("Storage quota"); };
  args.submit = async () => assert.fail("Unexpected submission");
  await assert.rejects(submitOnce(args), /storage quota/i);
});

test("reload during handoff keeps the original hash locked", async () => {
  const { storage, session, args } = fixture();
  args.submit = async () => {
    assert.equal(readPending(storage, new MemoryStorage()).state, "delivery unknown");
    return "cd".repeat(32);
  };
  await submitOnce(args);
  assert.equal(readPending(storage, session).state, "delivery unknown");
});
