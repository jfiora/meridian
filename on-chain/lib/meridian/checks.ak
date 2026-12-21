//// Shared predicates for the Meridian validator. See spec/meridian.md.

use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{ScriptHash, VerificationKeyHash}
use aiken/interval.{Finite}
use cardano/address.{Address, Inline, Script, VerificationKey}
use cardano/assets.{AssetName, Assets, PolicyId, lovelace_of, quantity_of}
use cardano/transaction.{InlineDatum, Input, Output, Transaction}
use contracts_library/settings/types.{SettingsDatum} as settings_types
use meridian/types.{
  Allowlist, MeridianDatum, NoteTerms, ProtocolSettings, nft_name, unit_name,
}

/// The tx is only valid before `deadline` (its validity upper bound is at or
/// before it), so whatever it does happened before the deadline.
pub fn valid_before(tx: Transaction, deadline: Int) -> Bool {
  when tx.validity_range.upper_bound.bound_type is {
    Finite(t) -> t <= deadline
    _ -> False
  }
}

/// The finite lower bound of the validity range: the on-chain "now".
pub fn now(tx: Transaction) -> Int {
  when tx.validity_range.lower_bound.bound_type is {
    Finite(t) -> t
    _ -> fail @"a finite validity lower bound is required"
  }
}

pub fn signed(tx: Transaction, key: VerificationKeyHash) -> Bool {
  list.has(tx.extra_signatories, key)
}

/// Number of inputs locked by the given script.
pub fn script_inputs(tx: Transaction, hash: ScriptHash) -> Int {
  list.count(
    tx.inputs,
    fn(i) { i.output.address.payment_credential == Script(hash) },
  )
}

/// The `meridian` tokens minted (or burned) by this transaction.
pub fn own_mint(tx: Transaction, own: PolicyId) -> Pairs<AssetName, Int> {
  assets.tokens(tx.mint, own) |> dict.to_pairs()
}

pub fn stable_of(value: Assets, terms: NoteTerms) -> Int {
  quantity_of(value, terms.stable_policy, terms.stable_name)
}

/// Only ADA, the given own-policy token and the note's stablecoin.
fn only_allowed_policies(value: Assets, own: PolicyId, stable: PolicyId) -> Bool {
  list.all(
    assets.policies(value),
    fn(p) { p == assets.ada_policy_id || p == own || p == stable },
  )
}

/// A vault value: exactly the NFT, exactly `stable` of the note's stablecoin
/// and nothing else but ADA (no junk tokens).
pub fn vault_value_ok(
  value: Assets,
  own: PolicyId,
  note_id: ByteArray,
  terms: NoteTerms,
  stable: Int,
) -> Bool {
  and {
    own_tokens_are(value, own, nft_name(note_id), 1),
    stable_of(value, terms) == stable,
    dict.size(assets.tokens(value, terms.stable_policy)) <= 1,
    only_allowed_policies(value, own, terms.stable_policy),
  }
}

pub fn own_tokens_are(
  value: Assets,
  own: PolicyId,
  name: AssetName,
  qty: Int,
) -> Bool {
  ( assets.tokens(value, own) |> dict.to_pairs() ) == [Pair(name, qty)]
}

/// The output at `idx` continues `input` at the same address, with an inline
/// datum, no reference script and at least as much ADA.
pub fn continuing(
  tx: Transaction,
  idx: Int,
  input: Input,
) -> (Output, MeridianDatum) {
  expect Some(out) = list.at(tx.outputs, idx)
  expect out.address == input.output.address
  expect out.reference_script == None
  expect lovelace_of(out.value) >= lovelace_of(input.output.value)
  expect InlineDatum(raw) = out.datum
  expect datum: MeridianDatum = raw
  (out, datum)
}

/// Read the protocol settings from the ContractsLibrary Settings UTxO,
/// provided as a reference input.
pub fn read_settings(
  tx: Transaction,
  settings_policy: PolicyId,
  settings_name: AssetName,
) -> ProtocolSettings {
  expect Some(input) = list.find(
    tx.reference_inputs,
    fn(i) { quantity_of(i.output.value, settings_policy, settings_name) == 1 },
  )
  expect InlineDatum(raw) = input.output.datum
  expect settings: SettingsDatum = raw
  expect current: ProtocolSettings = settings.current
  current
}

/// The owner is on the investor allow-list (a ContractsLibrary Settings UTxO
/// named in the protocol settings, provided as a reference input).
pub fn allowlisted(
  tx: Transaction,
  settings: ProtocolSettings,
  investor: VerificationKeyHash,
) -> Bool {
  expect Some(input) = list.find(
    tx.reference_inputs,
    fn(i) {
      quantity_of(
        i.output.value,
        settings.allowlist_policy,
        settings.allowlist_name,
      ) == 1
    },
  )
  expect InlineDatum(raw) = input.output.datum
  expect wrapper: SettingsDatum = raw
  expect allowlist: Allowlist = wrapper.current
  list.has(allowlist.investors, investor)
}

/// The treasury Smart wallet (identified by its NFT) gains at least `fee` of
/// the note's stablecoin in this transaction.
pub fn treasury_receives(
  tx: Transaction,
  settings: ProtocolSettings,
  terms: NoteTerms,
  fee: Int,
) -> Bool {
  if fee <= 0 {
    True
  } else {
    let holds_nft = fn(v) {
      quantity_of(v, settings.treasury_policy, settings.treasury_name) == 1
    }
    expect Some(before) = list.find(
      tx.inputs,
      fn(i) { holds_nft(i.output.value) },
    )
    expect Some(after) = list.find(tx.outputs, fn(o) { holds_nft(o.value) })
    and {
      after.address == before.output.address,
      stable_of(after.value, terms) - stable_of(before.output.value, terms) >= fee,
    }
  }
}

/// The note units (CIP-113 policy) minted or burned by this transaction.
pub fn units_mint(
  tx: Transaction,
  settings: ProtocolSettings,
) -> Pairs<AssetName, Int> {
  assets.tokens(tx.mint, settings.units_policy) |> dict.to_pairs()
}

/// Inputs holding any note units (they can only sit at the PLB).
pub fn unit_inputs(tx: Transaction, settings: ProtocolSettings) -> List<Input> {
  list.filter(
    tx.inputs,
    fn(i) {
      dict.size(assets.tokens(i.output.value, settings.units_policy)) > 0
    },
  )
}

/// A PLB holding of exactly `units` of the note, owned (CIP-113 stake
/// credential) by `owner`'s key, holding nothing else but ADA.
pub fn holding_ok(
  output: Output,
  settings: ProtocolSettings,
  note_id: ByteArray,
  owner: VerificationKeyHash,
  units: Int,
) -> Bool {
  and {
    output.address.payment_credential == Script(settings.plb_hash),
    output.address.stake_credential == Some(Inline(VerificationKey(owner))),
    output.reference_script == None,
    ( assets.tokens(output.value, settings.units_policy) |> dict.to_pairs() ) == [
      Pair(unit_name(note_id), units),
    ],
    list.all(
      assets.policies(output.value),
      fn(p) { p == assets.ada_policy_id || p == settings.units_policy },
    ),
  }
}

/// Some output pays at least `amount` of the stablecoin to `owner`'s key.
pub fn pays_owner(
  tx: Transaction,
  owner: VerificationKeyHash,
  terms: NoteTerms,
  amount: Int,
) -> Bool {
  list.any(
    tx.outputs,
    fn(o) {
      o.address.payment_credential == VerificationKey(owner) && stable_of(
        o.value,
        terms,
      ) >= amount
    },
  )
}

/// The trustee (the treasury Smart wallet, an M-of-N ContractsLibrary wallet)
/// receives at least `pledged` on top of what it held: every asset, ADA included.
pub fn trustee_receives(
  tx: Transaction,
  settings: ProtocolSettings,
  pledged: List<(PolicyId, AssetName, Int)>,
) -> Bool {
  let holds_nft = fn(v) {
    quantity_of(v, settings.treasury_policy, settings.treasury_name) == 1
  }
  expect Some(before) = list.find(
    tx.inputs,
    fn(i) { holds_nft(i.output.value) },
  )
  expect Some(after) = list.find(tx.outputs, fn(o) { holds_nft(o.value) })
  and {
    after.address == before.output.address,
    list.all(
      pledged,
      fn(asset) {
        let (p, n, q) = asset
        quantity_of(after.value, p, n) - quantity_of(before.output.value, p, n) >= q
      },
    ),
  }
}

/// The assets of a pledge other than Meridian's own tokens (its pledge token
/// is burned when the pledge is settled).
pub fn collateral_of(
  value: Assets,
  own: PolicyId,
) -> List<(PolicyId, AssetName, Int)> {
  list.filter(
    assets.flatten(value),
    fn(asset) {
      let (p, _, _) = asset
      p != own
    },
  )
}

/// Some output at exactly `to` (payment and stake credential) holds at least
/// every asset of `items`, ADA included.
pub fn returned_to(
  tx: Transaction,
  to: Address,
  items: List<(PolicyId, AssetName, Int)>,
) -> Bool {
  list.any(
    tx.outputs,
    fn(o) {
      o.address == to && list.all(
        items,
        fn(asset) {
          let (p, n, q) = asset
          quantity_of(o.value, p, n) >= q
        },
      )
    },
  )
}
