//// Meridian: tokenised revenue-share notes. One multi-validator:
////   mint     — note NFT (CreateNote) and note units (Units)
////   spend    — vault and position UTxOs
////   withdraw — authorizes the reserve's ContractsLibrary vesting claim
////   publish  — lets anyone register the script's stake credential
//// See spec/meridian.md (source of truth).

use aiken/cbor
use aiken/fuzz
use aiken/interval
use aiken/collection/list
use aiken/crypto.{ScriptHash, blake2b_224}
use cardano/address.{Credential, Script, VerificationKey}
use cardano/address
use cardano/assets.{AssetName, PolicyId, quantity_of}
use cardano/transaction
use cardano/certificate.{Certificate, RegisterCredential}
use cardano/transaction.{
  InlineDatum, Input, OutputReference, Spend, Transaction, find_input,
}
use contracts_library/settings/types as settings_types
use contracts_library/vesting/types.{VestedAsset, VestingDatum} as vesting_types
use meridian/checks.{
  allowlisted, continuing, now, own_mint, pays_owner, position_value_ok,
  read_settings, script_inputs, signed, stable_of, treasury_receives,
  valid_before, vault_value_ok,
}
use meridian/types.{
  Active, Buy, Claim, CloseFunding, ClosePosition, CreateNote, Deposit, Funding,
  MeridianDatum, MintAction, NoteTerms, Position, PullReserve, Refund,
  SpendAction, Stage, Transfer,
  Units, Vault, bps, cap_of, max_start_skew, nft_name, reserve_address, scale,
  unit_name,
}

validator meridian(
  settings_policy: PolicyId,
  settings_name: AssetName,
  vesting_hash: ScriptHash,
) {
  mint(redeemer: MintAction, policy_id: PolicyId, tx: Transaction) {
    when redeemer is {
      CreateNote { seed, vault_out } -> validate_create(policy_id, seed, vault_out, tx)
      // Unit mints/burns are fully checked by the vault (Buy) or position
      // (ClosePosition) spend that must accompany them.
      Units -> script_inputs(tx, policy_id) > 0
    }
  }

  spend(
    datum: Option<MeridianDatum>,
    redeemer: SpendAction,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(datum) = datum
    expect Some(own_input) = find_input(tx.inputs, own_ref)
    expect Script(own) = own_input.output.address.payment_credential
    when datum is {
      Vault { note_id, terms, sold, stage } ->
        validate_vault(
          settings_policy,
          settings_name,
          vesting_hash,
          own,
          own_input,
          note_id,
          terms,
          sold,
          stage,
          redeemer,
          tx,
        )
      Position { note_id, owner, units, snapshot } ->
        validate_position(
          settings_policy,
          settings_name,
          own,
          own_input,
          note_id,
          owner,
          units,
          snapshot,
          redeemer,
          tx,
        )
    }
  }

  // Authorizes a ContractsLibrary vesting `Claim` whose beneficiary is this
  // script, but only alongside a vault `PullReserve` (spec §5).
  withdraw(_redeemer: Data, credential: Credential, tx: Transaction) {
    expect Script(own) = credential
    list.any(
      tx.redeemers,
      fn(Pair(purpose, raw)) {
        when purpose is {
          Spend(ref) ->
            when find_input(tx.inputs, ref) is {
              Some(input) ->
                if input.output.address.payment_credential == Script(own) {
                  expect action: SpendAction = raw
                  when action is {
                    PullReserve { .. } -> True
                    _ -> False
                  }
                } else {
                  False
                }
              None -> False
            }
          _ -> False
        }
      },
    )
  }

  // Anyone may register the stake credential (needed once for withdraw-0).
  // Deregistration is never allowed.
  publish(_redeemer: Data, certificate: Certificate, _tx: Transaction) {
    when certificate is {
      RegisterCredential { .. } -> True
      _ -> False
    }
  }

  else(_) {
    fail
  }
}

// ----------------------------------------------------------------- CreateNote

fn validate_create(
  own: PolicyId,
  seed: OutputReference,
  vault_out: Int,
  tx: Transaction,
) -> Bool {
  let note_id = blake2b_224(cbor.serialise(seed))
  expect Some(_) = find_input(tx.inputs, seed)
  expect Some(out) = list.at(tx.outputs, vault_out)
  expect InlineDatum(raw) = out.datum
  expect Vault { note_id: id, terms, sold, stage }: MeridianDatum = raw
  let t = now(tx)
  and {
    own_mint(tx, own) == [Pair(nft_name(note_id), 1)],
    out.address.payment_credential == Script(own),
    out.reference_script == None,
    id == note_id,
    sold == 0,
    stage == Funding,
    terms_valid(terms, t),
    signed(tx, terms.issuer),
    vault_value_ok(out.value, own, note_id, terms, 0),
  }
}

fn terms_valid(terms: NoteTerms, t: Int) -> Bool {
  and {
    terms.stable_policy != assets.ada_policy_id,
    terms.unit_price > 0,
    terms.max_units > 0,
    terms.cap_bps >= bps,
    terms.reserve_bps >= 0,
    terms.reserve_bps < bps,
    terms.funding_deadline > t,
    terms.funding_deadline <= terms.maturity,
    terms.maturity > t,
    terms.recovery > terms.maturity,
  }
}

// ---------------------------------------------------------------------- Vault

fn validate_vault(
  settings_policy: PolicyId,
  settings_name: AssetName,
  vesting_hash: ScriptHash,
  own: PolicyId,
  own_input: Input,
  note_id: ByteArray,
  terms: NoteTerms,
  sold: Int,
  stage: Stage,
  redeemer: SpendAction,
  tx: Transaction,
) -> Bool {
  let in_stable = stable_of(own_input.output.value, terms)
  when redeemer is {
    Buy { units, vault_out, position_out } -> {
      expect Funding = stage
      let (vout, vdatum) = continuing(tx, vault_out, own_input)
      expect Some(pout) = list.at(tx.outputs, position_out)
      expect InlineDatum(praw) = pout.datum
      expect Position { note_id: pid, owner, units: punits, snapshot }: MeridianDatum =
        praw
      let settings = read_settings(tx, settings_policy, settings_name)
      and {
        script_inputs(tx, own) == 1,
        // Compliance: only allow-listed (KYC'd) investors can buy.
        allowlisted(tx, settings, owner),
        valid_before(tx, terms.funding_deadline),
        units > 0,
        sold + units <= terms.max_units,
        vdatum == Vault { note_id, terms, sold: sold + units, stage: Funding },
        vault_value_ok(
          vout.value,
          own,
          note_id,
          terms,
          in_stable + units * terms.unit_price,
        ),
        own_mint(tx, own) == [Pair(unit_name(note_id), units)],
        pout.address.payment_credential == Script(own),
        pout.reference_script == None,
        pid == note_id,
        punits == units,
        snapshot == 0,
        position_value_ok(pout.value, own, note_id, units),
        signed(tx, owner),
      }
    }

    CloseFunding { vault_out, reserve_out } -> {
      expect Funding = stage
      let settings = read_settings(tx, settings_policy, settings_name)
      let raised = sold * terms.unit_price
      let reserve = raised * terms.reserve_bps / bps
      let fee = raised * settings.issue_fee_bps / ( 2 * bps )
      let t = now(tx)
      let (vout, vdatum) = continuing(tx, vault_out, own_input)
      and {
        script_inputs(tx, own) == 1,
        signed(tx, terms.issuer),
        valid_before(tx, terms.funding_deadline),
        sold > 0,
        in_stable == raised,
        vdatum == Vault {
          note_id,
          terms,
          sold,
          stage: Active { acc: 0, paid: 0, raised },
        },
        vault_value_ok(vout.value, own, note_id, terms, 0),
        own_mint(tx, own) == [],
        reserve == 0 || reserve_locked(
          tx,
          reserve_out,
          vesting_hash,
          own,
          note_id,
          terms,
          reserve,
          t,
        ),
        treasury_receives(tx, settings, terms, fee),
      }
    }

    Deposit { amount, vault_out } -> {
      expect Active { acc, paid, raised } = stage
      let settings = read_settings(tx, settings_policy, settings_name)
      let cap = cap_of(terms, raised)
      let fee = amount * settings.payout_fee_bps / bps
      let net = amount - fee
      let new_paid = paid + net
      let issue_total = raised * settings.issue_fee_bps / bps
      let tail_fee =
        if new_paid == cap {
          issue_total - issue_total / 2
        } else {
          0
        }
      let (vout, vdatum) = continuing(tx, vault_out, own_input)
      and {
        script_inputs(tx, own) == 1,
        amount > 0,
        net > 0,
        new_paid <= cap,
        vdatum == Vault {
          note_id,
          terms,
          sold,
          stage: Active { acc: acc + net * scale / sold, paid: new_paid, raised },
        },
        vault_value_ok(vout.value, own, note_id, terms, in_stable + net),
        own_mint(tx, own) == [],
        treasury_receives(tx, settings, terms, fee + tail_fee),
      }
    }

    PullReserve { vault_out } -> {
      expect Active { acc, paid, raised } = stage
      // The reserve is bound to this note by its tagged address.
      let reserve_at = reserve_address(vesting_hash, note_id)
      expect Some(vesting_in) =
        list.find(tx.inputs, fn(i) { i.output.address == reserve_at })
      let left =
        list.foldl(
          tx.outputs,
          0,
          fn(o, acc_left) {
            if o.address == reserve_at {
              acc_left + stable_of(o.value, terms)
            } else {
              acc_left
            }
          },
        )
      let pulled = stable_of(vesting_in.output.value, terms) - left
      let (vout, vdatum) = continuing(tx, vault_out, own_input)
      and {
        script_inputs(tx, own) == 1,
        // Exactly one vesting UTxO: no other note's reserve can ride along.
        script_inputs(tx, vesting_hash) == 1,
        pulled > 0,
        paid + pulled <= cap_of(terms, raised),
        vdatum == Vault {
          note_id,
          terms,
          sold,
          stage: Active {
            acc: acc + pulled * scale / sold,
            paid: paid + pulled,
            raised,
          },
        },
        vault_value_ok(vout.value, own, note_id, terms, in_stable + pulled),
        own_mint(tx, own) == [],
      }
    }

    Claim { vault_out, position_out } -> {
      expect Active { acc, .. } = stage
      expect Some(pin) =
        list.find(
          tx.inputs,
          fn(i) {
            i.output_reference != own_input.output_reference && i.output.address.payment_credential == Script(
              own,
            )
          },
        )
      expect InlineDatum(praw) = pin.output.datum
      expect Position { note_id: pid, owner, units, snapshot }: MeridianDatum =
        praw
      let payout = units * ( acc - snapshot ) / scale
      let (vout, vdatum) = continuing(tx, vault_out, own_input)
      let (pout, pdatum) = continuing(tx, position_out, pin)
      and {
        script_inputs(tx, own) == 2,
        pid == note_id,
        snapshot <= acc,
        position_value_ok(pin.output.value, own, note_id, units),
        vdatum == Vault { note_id, terms, sold, stage },
        vault_value_ok(vout.value, own, note_id, terms, in_stable - payout),
        pdatum == Position { note_id, owner, units, snapshot: acc },
        position_value_ok(pout.value, own, note_id, units),
        own_mint(tx, own) == [],
        signed(tx, owner),
        payout == 0 || pays_owner(tx, owner, terms, payout),
      }
    }

    // A note never closed by its deadline: each investor takes back what
    // they paid, burning their units (spec §5, Refund).
    Refund { vault_out, position_out } -> {
      expect Funding = stage
      expect Some(pin) =
        list.find(
          tx.inputs,
          fn(i) {
            i.output_reference != own_input.output_reference && i.output.address.payment_credential == Script(
              own,
            )
          },
        )
      expect InlineDatum(praw) = pin.output.datum
      expect Position { note_id: pid, owner, units, .. }: MeridianDatum = praw
      let refund = units * terms.unit_price
      let (vout, vdatum) = continuing(tx, vault_out, own_input)
      and {
        script_inputs(tx, own) == 2,
        now(tx) >= terms.funding_deadline,
        pid == note_id,
        position_value_ok(pin.output.value, own, note_id, units),
        vdatum == Vault { note_id, terms, sold: sold - units, stage: Funding },
        vault_value_ok(vout.value, own, note_id, terms, in_stable - refund),
        own_mint(tx, own) == [Pair(unit_name(note_id), -units)],
        signed(tx, owner),
        pays_owner(tx, owner, terms, refund),
        // The position is consumed for good: no continuation.
        position_out == -1,
      }
    }

    ClosePosition -> False
    Transfer { .. } -> False
  }
}

/// The reserve is locked in ContractsLibrary linear vesting with this script
/// as beneficiary and the issuer as locker (spec §5, CloseFunding).
fn reserve_locked(
  tx: Transaction,
  idx: Int,
  vesting_hash: ScriptHash,
  own: PolicyId,
  note_id: ByteArray,
  terms: NoteTerms,
  reserve: Int,
  t: Int,
) -> Bool {
  expect Some(out) = list.at(tx.outputs, idx)
  expect InlineDatum(raw) = out.datum
  expect vd: VestingDatum = raw
  and {
    out.address == reserve_address(vesting_hash, note_id),
    out.reference_script == None,
    stable_of(out.value, terms) == reserve,
    vd.beneficiary == Script(own),
    vd.locker == VerificationKey(terms.issuer),
    vd.vesting == [
      VestedAsset {
        policy: terms.stable_policy,
        name: terms.stable_name,
        total: reserve,
      },
    ],
    vd.start_time >= t,
    vd.start_time <= t + max_start_skew,
    vd.end_time == terms.maturity,
    vd.recovery_time == terms.recovery,
    vd.start_time < vd.end_time,
  }
}

// ------------------------------------------------------------------- Position

fn validate_position(
  settings_policy: PolicyId,
  settings_name: AssetName,
  own: PolicyId,
  own_input: Input,
  note_id: ByteArray,
  owner: ByteArray,
  units: Int,
  snapshot: Int,
  redeemer: SpendAction,
  tx: Transaction,
) -> Bool {
  let is_vault =
    fn(value) { quantity_of(value, own, nft_name(note_id)) == 1 }
  when redeemer is {
    // The vault's Claim branch checks the payout and the continuation.
    Claim { .. } | Refund { .. } -> and {
        signed(tx, owner),
        list.any(tx.inputs, fn(i) { is_vault(i.output.value) }),
      }
    // Compliant secondary market: units only move to allow-listed investors.
    // The accumulator snapshot travels with the units, so unclaimed revenue
    // moves with them (like accrued interest on a bond).
    Transfer { units: moved, to, new_out, keep_out } -> {
      let settings = read_settings(tx, settings_policy, settings_name)
      expect Some(nout) = list.at(tx.outputs, new_out)
      let kept = units - moved
      let keep_ok =
        when keep_out is {
          Some(i) -> {
            expect Some(kout) = list.at(tx.outputs, i)
            and {
              kept > 0,
              i != new_out,
              kout.address == own_input.output.address,
              kout.reference_script == None,
              kout.datum == InlineDatum(
                Position { note_id, owner, units: kept, snapshot },
              ),
              position_value_ok(kout.value, own, note_id, kept),
            }
          }
          None -> kept == 0
        }
      and {
        script_inputs(tx, own) == 1,
        own_mint(tx, own) == [],
        signed(tx, owner),
        moved > 0,
        moved <= units,
        allowlisted(tx, settings, to),
        nout.address == own_input.output.address,
        nout.reference_script == None,
        nout.datum == InlineDatum(
          Position { note_id, owner: to, units: moved, snapshot },
        ),
        position_value_ok(nout.value, own, note_id, moved),
        keep_ok,
      }
    }
    ClosePosition -> {
      expect Some(vref) =
        list.find(tx.reference_inputs, fn(i) { is_vault(i.output.value) })
      expect InlineDatum(vraw) = vref.output.datum
      expect Vault { terms, stage, .. }: MeridianDatum = vraw
      expect Active { acc, paid, raised } = stage
      and {
        vref.output.address.payment_credential == Script(own),
        script_inputs(tx, own) == 1,
        signed(tx, owner),
        own_mint(tx, own) == [Pair(unit_name(note_id), -units)],
        snapshot == acc,
        paid == cap_of(terms, raised),
      }
    }
    _ -> False
  }
}

// ====================================================================== TESTS
// Happy paths for every action plus the adversarial cases of spec §7.

const t_own = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const t_settings_pol = #"c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1"

const t_settings_nm = "settings"

const t_vest = #"e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1"

const t_stable = #"b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1b1"

const t_stable_nm = "USDCx"

const t_treasury = #"d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1"

const t_treasury_nm = "treasury"

const t_issuer = #"11111111111111111111111111111111111111111111111111111111"

const t_alice = #"22222222222222222222222222222222222222222222222222222222"

const t_bob = #"33333333333333333333333333333333333333333333333333333333"

const t_nid = #"44444444444444444444444444444444444444444444444444444444"

const t_txid =
  #"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"

const t_now = 100

fn t_terms() -> NoteTerms {
  NoteTerms {
    issuer: t_issuer,
    stable_policy: t_stable,
    stable_name: t_stable_nm,
    unit_price: 1000,
    max_units: 100,
    cap_bps: 11000,
    reserve_bps: 1000,
    maturity: 1000000,
    recovery: 2000000,
    funding_deadline: 600,
  }
}

const t_allow = #"a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1"

/// The investor allow-list (a ContractsLibrary Settings UTxO), under `policy`.
fn t_allowlist_input(policy: ByteArray, investors: List<ByteArray>) -> Input {
  let current: Data = types.Allowlist { investors }
  let datum: Data =
    settings_types.SettingsDatum { current, next: None, next_apply: None }
  t_in(
    t_ref(51),
    t_out(
      address.from_script(policy),
      t_ada(2000000) |> assets.merge(assets.from_asset(policy, t_settings_nm, 1)),
      InlineDatum(datum),
    ),
  )
}

fn t_ref(i: Int) -> OutputReference {
  OutputReference {
    transaction_id: #"0000000000000000000000000000000000000000000000000000000000000000",
    output_index: i,
  }
}

fn t_out(
  address: address.Address,
  value: assets.Assets,
  datum: transaction.Datum,
) -> transaction.Output {
  transaction.Output { address, value, datum, reference_script: None }
}

fn t_in(r: OutputReference, o: transaction.Output) -> Input {
  Input { output_reference: r, output: o }
}

fn t_script() -> address.Address {
  address.from_script(t_own)
}

fn t_key(k: ByteArray) -> address.Address {
  address.from_verification_key(k)
}

fn t_stable_v(n: Int) -> assets.Assets {
  if n == 0 {
    assets.zero
  } else {
    assets.from_asset(t_stable, t_stable_nm, n)
  }
}

fn t_ada(n: Int) -> assets.Assets {
  assets.from_lovelace(n)
}

fn t_vault_value(stable: Int) -> assets.Assets {
  t_ada(2000000)
    |> assets.merge(assets.from_asset(t_own, nft_name(t_nid), 1))
    |> assets.merge(t_stable_v(stable))
}

fn t_position_value(units: Int) -> assets.Assets {
  t_ada(2000000) |> assets.merge(assets.from_asset(t_own, unit_name(t_nid), units))
}

fn t_vault(sold: Int, stage: Stage) -> MeridianDatum {
  Vault { note_id: t_nid, terms: t_terms(), sold, stage }
}

fn t_vault_out(sold: Int, stage: Stage, stable: Int) -> transaction.Output {
  t_out(t_script(), t_vault_value(stable), InlineDatum(t_vault(sold, stage)))
}

fn t_position(owner: ByteArray, units: Int, snapshot: Int) -> transaction.Output {
  t_out(
    t_script(),
    t_position_value(units),
    InlineDatum(Position { note_id: t_nid, owner, units, snapshot }),
  )
}

fn t_settings_input() -> Input {
  let current: Data =
    types.ProtocolSettings {
      treasury_policy: t_treasury,
      treasury_name: t_treasury_nm,
      issue_fee_bps: 150,
      payout_fee_bps: 50,
      allowlist_policy: t_allow,
      allowlist_name: t_settings_nm,
    }
  let datum: Data =
    settings_types.SettingsDatum { current, next: None, next_apply: None }
  t_in(
    t_ref(50),
    t_out(
      address.from_script(t_settings_pol),
      t_ada(2000000) |> assets.merge(assets.from_asset(t_settings_pol, t_settings_nm, 1)),
      InlineDatum(datum),
    ),
  )
}

fn t_treasury_value(stable: Int) -> assets.Assets {
  t_ada(2000000)
    |> assets.merge(assets.from_asset(t_treasury, t_treasury_nm, 1))
    |> assets.merge(t_stable_v(stable))
}

fn t_treasury_in(stable: Int) -> Input {
  t_in(
    t_ref(60),
    t_out(address.from_script(t_treasury), t_treasury_value(stable), transaction.NoDatum),
  )
}

fn t_treasury_out(stable: Int) -> transaction.Output {
  t_out(address.from_script(t_treasury), t_treasury_value(stable), transaction.NoDatum)
}

fn t_tx(
  inputs: List<Input>,
  outputs: List<transaction.Output>,
  mint: assets.Assets,
  signers: List<ByteArray>,
) -> Transaction {
  Transaction {
    ..transaction.placeholder,
    id: t_txid,
    inputs,
    reference_inputs: [t_settings_input(), t_allowlist_input(t_allow, [t_alice])],
    outputs,
    mint,
    extra_signatories: signers,
    validity_range: interval.between(t_now, 500),
  }
}

fn t_spend(
  datum: MeridianDatum,
  redeemer: SpendAction,
  r: OutputReference,
  tx: Transaction,
) -> Bool {
  meridian.spend(t_settings_pol, t_settings_nm, t_vest, Some(datum), redeemer, r, tx)
}

fn t_mint(redeemer: MintAction, tx: Transaction) -> Bool {
  meridian.mint(t_settings_pol, t_settings_nm, t_vest, redeemer, t_own, tx)
}

// ----------------------------------------------------------------- CreateNote

fn t_create_tx(minted: Int, signers: List<ByteArray>, with_seed: Bool) -> (Transaction, OutputReference) {
  let seed = t_ref(7)
  let nid = blake2b_224(cbor.serialise(seed))
  let vault =
    t_out(
      t_script(),
      t_ada(2000000) |> assets.merge(assets.from_asset(t_own, nft_name(nid), 1)),
      InlineDatum(Vault { note_id: nid, terms: t_terms(), sold: 0, stage: Funding }),
    )
  let inputs =
    if with_seed {
      [t_in(seed, t_out(t_key(t_issuer), t_ada(10000000), transaction.NoDatum))]
    } else {
      [t_in(t_ref(8), t_out(t_key(t_issuer), t_ada(10000000), transaction.NoDatum))]
    }
  (
    t_tx(inputs, [vault], assets.from_asset(t_own, nft_name(nid), minted), signers),
    seed,
  )
}

test create_note_ok() {
  let (tx, seed) = t_create_tx(1, [t_issuer], True)
  t_mint(CreateNote { seed, vault_out: 0 }, tx)
}

test create_note_fails_without_seed() fail {
  let (tx, seed) = t_create_tx(1, [t_issuer], False)
  t_mint(CreateNote { seed, vault_out: 0 }, tx)
}

test create_note_fails_minting_two_nfts() {
  let (tx, seed) = t_create_tx(2, [t_issuer], True)
  !t_mint(CreateNote { seed, vault_out: 0 }, tx)
}

test create_note_fails_without_issuer_signature() {
  let (tx, seed) = t_create_tx(1, [t_alice], True)
  !t_mint(CreateNote { seed, vault_out: 0 }, tx)
}

// ------------------------------------------------------------------------ Buy

fn t_buy_tx(units: Int, paid: Int, minted: Int, unit_nm: ByteArray) -> Transaction {
  t_tx(
    [
      t_in(t_ref(0), t_vault_out(0, Funding, 0)),
      t_in(t_ref(9), t_out(t_key(t_alice), t_ada(10000000) |> assets.merge(t_stable_v(paid)), transaction.NoDatum)),
    ],
    [
      t_vault_out(units, Funding, paid),
      t_out(
        t_script(),
        t_ada(2000000) |> assets.merge(assets.from_asset(t_own, unit_nm, minted)),
        InlineDatum(Position { note_id: t_nid, owner: t_alice, units, snapshot: 0 }),
      ),
    ],
    assets.from_asset(t_own, unit_nm, minted),
    [t_alice],
  )
}

test buy_ok() {
  let tx = t_buy_tx(10, 10000, 10, unit_name(t_nid))
  and {
    t_spend(t_vault(0, Funding), Buy { units: 10, vault_out: 0, position_out: 1 }, t_ref(0), tx),
    t_mint(Units, tx),
  }
}

test buy_fails_underpaid() {
  let tx = t_buy_tx(10, 9999, 10, unit_name(t_nid))
  !t_spend(t_vault(0, Funding), Buy { units: 10, vault_out: 0, position_out: 1 }, t_ref(0), tx)
}

test buy_fails_minting_more_units_than_bought() {
  let tx = t_buy_tx(10, 10000, 11, unit_name(t_nid))
  !t_spend(t_vault(0, Funding), Buy { units: 10, vault_out: 0, position_out: 1 }, t_ref(0), tx)
}

test buy_fails_minting_wrong_token_name() {
  // AST-002: right policy, wrong token (a second "note NFT" as units).
  let tx = t_buy_tx(10, 10000, 10, nft_name(t_nid))
  !t_spend(t_vault(0, Funding), Buy { units: 10, vault_out: 0, position_out: 1 }, t_ref(0), tx)
}

test buy_fails_over_max_units() {
  let tx = t_buy_tx(101, 101000, 101, unit_name(t_nid))
  !t_spend(t_vault(0, Funding), Buy { units: 101, vault_out: 0, position_out: 1 }, t_ref(0), tx)
}

test buy_fails_when_not_allowlisted() {
  // Bob passed no KYC: he is not on the allow-list.
  let tx = t_buy_tx(10, 10000, 10, unit_name(t_nid))
  let tx =
    Transaction {
      ..tx,
      reference_inputs: [t_settings_input(), t_allowlist_input(t_allow, [t_bob])],
    }
  !t_spend(t_vault(0, Funding), Buy { units: 10, vault_out: 0, position_out: 1 }, t_ref(0), tx)
}

test buy_fails_with_a_forged_allowlist() fail {
  // Same datum, but the "allow-list" NFT is not the one named in Settings.
  let tx = t_buy_tx(10, 10000, 10, unit_name(t_nid))
  let tx =
    Transaction {
      ..tx,
      reference_inputs: [t_settings_input(), t_allowlist_input(t_bob, [t_alice])],
    }
  t_spend(t_vault(0, Funding), Buy { units: 10, vault_out: 0, position_out: 1 }, t_ref(0), tx)
}

test buy_fails_after_the_funding_deadline() {
  let tx = t_buy_tx(10, 10000, 10, unit_name(t_nid))
  let tx = Transaction { ..tx, validity_range: interval.between(t_now, 601) }
  !t_spend(t_vault(0, Funding), Buy { units: 10, vault_out: 0, position_out: 1 }, t_ref(0), tx)
}

test buy_fails_without_upper_validity_bound() {
  let tx = t_buy_tx(10, 10000, 10, unit_name(t_nid))
  let tx = Transaction { ..tx, validity_range: interval.after(t_now) }
  !t_spend(t_vault(0, Funding), Buy { units: 10, vault_out: 0, position_out: 1 }, t_ref(0), tx)
}

test mint_units_fails_without_script_input() {
  let tx =
    t_tx([], [], assets.from_asset(t_own, unit_name(t_nid), 10), [t_alice])
  !t_mint(Units, tx)
}

// --------------------------------------------------------------- CloseFunding

fn t_vesting_datum(total: Int, beneficiary: Credential) -> Data {
  let d: Data =
    VestingDatum {
      beneficiary,
      locker: VerificationKey(t_issuer),
      vesting: [VestedAsset { policy: t_stable, name: t_stable_nm, total }],
      start_time: t_now,
      end_time: 1000000,
      recovery_time: 2000000,
    }
  d
}

fn t_close_tx(beneficiary: Credential, treasury_fee: Int) -> Transaction {
  t_tx(
    [t_in(t_ref(0), t_vault_out(10, Funding, 10000)), t_treasury_in(0)],
    [
      t_vault_out(
        10,
        Active { acc: 0, paid: 0, raised: 10000 },
        0,
      ),
      t_out(
        reserve_address(t_vest, t_nid),
        t_ada(2000000) |> assets.merge(t_stable_v(1000)),
        InlineDatum(t_vesting_datum(1000, beneficiary)),
      ),
      t_treasury_out(treasury_fee),
      t_out(t_key(t_issuer), t_ada(2000000) |> assets.merge(t_stable_v(9000 - treasury_fee)), transaction.NoDatum),
    ],
    assets.zero,
    [t_issuer],
  )
}

test close_funding_ok() {
  // raised 10000, reserve 10% = 1000, half of 1.5% issue fee = 75.
  t_spend(t_vault(10, Funding), CloseFunding { vault_out: 0, reserve_out: 1 }, t_ref(0), t_close_tx(Script(t_own), 75))
}

test close_funding_fails_reserve_to_other_beneficiary() {
  !t_spend(t_vault(10, Funding), CloseFunding { vault_out: 0, reserve_out: 1 }, t_ref(0), t_close_tx(VerificationKey(t_issuer), 75))
}

test close_funding_fails_after_the_deadline() {
  let tx = Transaction { ..t_close_tx(Script(t_own), 75), validity_range: interval.between(t_now, 700) }
  !t_spend(t_vault(10, Funding), CloseFunding { vault_out: 0, reserve_out: 1 }, t_ref(0), tx)
}

test close_funding_fails_without_fee() {
  !t_spend(t_vault(10, Funding), CloseFunding { vault_out: 0, reserve_out: 1 }, t_ref(0), t_close_tx(Script(t_own), 74))
}

// -------------------------------------------------------------------- Deposit

fn t_active(acc: Int, paid: Int) -> Stage {
  Active { acc, paid, raised: 10000 }
}

fn t_deposit_tx(in_paid: Int, amount: Int, vault_gain: Int, fee_paid: Int, new_acc: Int, junk: Bool) -> Transaction {
  let net = amount - amount * 50 / 10000
  let vault_out = t_vault_out(10, t_active(new_acc, in_paid + net), vault_gain)
  let vault_out =
    if junk {
      transaction.Output { ..vault_out, value: assets.merge(vault_out.value, assets.from_asset(t_bob, "junk", 1)) }
    } else {
      vault_out
    }
  t_tx(
    [t_in(t_ref(0), t_vault_out(10, t_active(0, in_paid), 0)), t_treasury_in(0)],
    [vault_out, t_treasury_out(fee_paid)],
    assets.zero,
    [],
  )
}

test deposit_ok() {
  // 2000 in, 0.5% fee = 10, 1990 to holders: acc += 1990 * 10^12 / 10.
  let tx = t_deposit_tx(0, 2000, 1990, 10, 1990 * scale / 10, False)
  t_spend(t_vault(10, t_active(0, 0)), Deposit { amount: 2000, vault_out: 0 }, t_ref(0), tx)
}

test deposit_fails_skimming_the_vault() {
  let tx = t_deposit_tx(0, 2000, 1989, 10, 1990 * scale / 10, False)
  !t_spend(t_vault(10, t_active(0, 0)), Deposit { amount: 2000, vault_out: 0 }, t_ref(0), tx)
}

test deposit_fails_inflating_the_accumulator() {
  let tx = t_deposit_tx(0, 2000, 1990, 10, 2000 * scale / 10, False)
  !t_spend(t_vault(10, t_active(0, 0)), Deposit { amount: 2000, vault_out: 0 }, t_ref(0), tx)
}

test deposit_fails_without_payout_fee() {
  let tx = t_deposit_tx(0, 2000, 1990, 9, 1990 * scale / 10, False)
  !t_spend(t_vault(10, t_active(0, 0)), Deposit { amount: 2000, vault_out: 0 }, t_ref(0), tx)
}

test deposit_fails_beyond_the_cap() {
  // cap = 11000; 10000 already paid, 1990 more would exceed it.
  let tx = t_deposit_tx(10000, 2000, 1990, 10, 1990 * scale / 10, False)
  !t_spend(t_vault(10, t_active(0, 10000)), Deposit { amount: 2000, vault_out: 0 }, t_ref(0), tx)
}

test deposit_fails_with_junk_token_in_vault() {
  let tx = t_deposit_tx(0, 2000, 1990, 10, 1990 * scale / 10, True)
  !t_spend(t_vault(10, t_active(0, 0)), Deposit { amount: 2000, vault_out: 0 }, t_ref(0), tx)
}

// ---------------------------------------------------------------------- Claim

const t_acc = 199000000000000

fn t_claim_tx(payout: Int, new_snapshot: Int, extra_position: Bool, signers: List<ByteArray>) -> Transaction {
  let base_inputs =
    [
      t_in(t_ref(0), t_vault_out(10, t_active(t_acc, 1990), 1990)),
      t_in(t_ref(1), t_position(t_alice, 4, 0)),
    ]
  let inputs =
    if extra_position {
      list.concat(base_inputs, [t_in(t_ref(2), t_position(t_bob, 6, 0))])
    } else {
      base_inputs
    }
  t_tx(
    inputs,
    [
      t_vault_out(10, t_active(t_acc, 1990), 1990 - payout),
      t_position(t_alice, 4, new_snapshot),
      t_out(t_key(t_alice), t_ada(2000000) |> assets.merge(t_stable_v(payout)), transaction.NoDatum),
    ],
    assets.zero,
    signers,
  )
}

fn t_claim(tx: Transaction) -> Bool {
  and {
    t_spend(t_vault(10, t_active(t_acc, 1990)), Claim { vault_out: 0, position_out: 1 }, t_ref(0), tx),
    t_spend(
      Position { note_id: t_nid, owner: t_alice, units: 4, snapshot: 0 },
      Claim { vault_out: 0, position_out: 1 },
      t_ref(1),
      tx,
    ),
  }
}

test claim_ok() {
  // alice holds 4 of 10 units: 4 × 199 = 796.
  t_claim(t_claim_tx(796, t_acc, False, [t_alice]))
}

test claim_fails_overpaying() {
  !t_claim(t_claim_tx(797, t_acc, False, [t_alice]))
}

test claim_fails_without_advancing_snapshot() {
  !t_claim(t_claim_tx(796, 0, False, [t_alice]))
}

test claim_fails_without_owner_signature() {
  !t_claim(t_claim_tx(796, t_acc, False, [t_bob]))
}

test claim_fails_with_two_positions_double_satisfaction() {
  !t_claim(t_claim_tx(796, t_acc, True, [t_alice, t_bob]))
}

// ---------------------------------------------------------------- PullReserve

fn t_pull_tx(left: Int, vault_gain: Int, two_vestings: Bool) -> Transaction {
  let vesting_in =
    t_in(
      t_ref(30),
      t_out(reserve_address(t_vest, t_nid), t_ada(2000000) |> assets.merge(t_stable_v(1000)), InlineDatum(t_vesting_datum(1000, Script(t_own)))),
    )
  let inputs =
    if two_vestings {
      [
        t_in(t_ref(0), t_vault_out(10, t_active(0, 0), 0)),
        vesting_in,
        t_in(t_ref(31), t_out(reserve_address(t_vest, t_bob), t_ada(2000000) |> assets.merge(t_stable_v(500)), InlineDatum(t_vesting_datum(500, Script(t_own))))),
      ]
    } else {
      [t_in(t_ref(0), t_vault_out(10, t_active(0, 0), 0)), vesting_in]
    }
  t_tx(
    inputs,
    [
      t_vault_out(
        10,
        Active { acc: vault_gain * scale / 10, paid: vault_gain, raised: 10000 },
        vault_gain,
      ),
      t_out(reserve_address(t_vest, t_nid), t_ada(2000000) |> assets.merge(t_stable_v(left)), InlineDatum(t_vesting_datum(1000, Script(t_own)))),
    ],
    assets.zero,
    [],
  )
}

test pull_reserve_ok() {
  t_spend(t_vault(10, t_active(0, 0)), PullReserve { vault_out: 0 }, t_ref(0), t_pull_tx(600, 400, False))
}

test pull_reserve_fails_keeping_part_of_it() {
  !t_spend(t_vault(10, t_active(0, 0)), PullReserve { vault_out: 0 }, t_ref(0), t_pull_tx(600, 399, False))
}

test pull_reserve_fails_with_a_second_vesting_input() {
  // Another note's reserve (same beneficiary) must not ride along.
  !t_spend(t_vault(10, t_active(0, 0)), PullReserve { vault_out: 0 }, t_ref(0), t_pull_tx(600, 400, True))
}

test pull_reserve_fails_with_another_notes_reserve() fail {
  // The only vesting input is tagged with another note id.
  let tx = t_pull_tx(600, 400, False)
  let foreign =
    list.map(
      tx.inputs,
      fn(i) {
        if i.output.address == reserve_address(t_vest, t_nid) {
          Input {
            ..i,
            output: transaction.Output {
              ..i.output,
              address: reserve_address(t_vest, t_bob),
            },
          }
        } else {
          i
        }
      },
    )
  t_spend(t_vault(10, t_active(0, 0)), PullReserve { vault_out: 0 }, t_ref(0), Transaction { ..tx, inputs: foreign })
}

test withdraw_authorizes_only_with_pull_reserve() {
  let pull: Data = PullReserve { vault_out: 0 }
  let deposit: Data = Deposit { amount: 1, vault_out: 0 }
  let tx = t_pull_tx(600, 400, False)
  and {
    meridian.withdraw(t_settings_pol, t_settings_nm, t_vest, Void, Script(t_own), Transaction { ..tx, redeemers: [Pair(Spend(t_ref(0)), pull)] }),
    !meridian.withdraw(t_settings_pol, t_settings_nm, t_vest, Void, Script(t_own), Transaction { ..tx, redeemers: [Pair(Spend(t_ref(0)), deposit)] }),
  }
}

// --------------------------------------------------------------------- Refund

fn t_refund_tx(lower: Int, paid_back: Int, burned: Int) -> Transaction {
  Transaction {
    ..t_tx(
      [
        t_in(t_ref(0), t_vault_out(10, Funding, 10000)),
        t_in(t_ref(1), t_position(t_alice, 4, 0)),
      ],
      [
        t_vault_out(6, Funding, 10000 - paid_back),
        t_out(t_key(t_alice), t_ada(2000000) |> assets.merge(t_stable_v(paid_back)), transaction.NoDatum),
      ],
      assets.from_asset(t_own, unit_name(t_nid), -burned),
      [t_alice],
    ),
    validity_range: interval.after(lower),
  }
}

fn t_refund(tx: Transaction) -> Bool {
  let r = Refund { vault_out: 0, position_out: -1 }
  and {
    t_spend(t_vault(10, Funding), r, t_ref(0), tx),
    t_spend(Position { note_id: t_nid, owner: t_alice, units: 4, snapshot: 0 }, r, t_ref(1), tx),
  }
}

test refund_ok_after_the_deadline() {
  // Never closed: alice takes back 4 × 1000 and burns her 4 units.
  t_refund(t_refund_tx(600, 4000, 4))
}

test refund_fails_before_the_deadline() {
  !t_refund(t_refund_tx(599, 4000, 4))
}

test refund_fails_taking_more_than_paid() {
  !t_refund(t_refund_tx(600, 4001, 4))
}

test refund_fails_without_burning_the_units() {
  !t_refund(t_refund_tx(600, 4000, 0))
}

test refund_fails_once_funding_closed() fail {
  let tx = t_refund_tx(600, 4000, 4)
  t_spend(t_vault(10, t_active(0, 0)), Refund { vault_out: 0, position_out: -1 }, t_ref(0), tx)
}

// ------------------------------------------------------------------- Transfer

fn t_transfer_tx(
  to: ByteArray,
  moved_units: Int,
  new_snapshot: Int,
  keep: Option<Int>,
  signers: List<ByteArray>,
) -> Transaction {
  let base = [t_position(to, moved_units, new_snapshot)]
  let outputs =
    when keep is {
      Some(k) -> list.concat(base, [t_position(t_alice, k, 0)])
      None -> base
    }
  t_tx([t_in(t_ref(1), t_position(t_alice, 4, 0))], outputs, assets.zero, signers)
}

fn t_transfer(tx: Transaction, moved: Int, to: ByteArray, keep_out: Option<Int>) -> Bool {
  t_spend(
    Position { note_id: t_nid, owner: t_alice, units: 4, snapshot: 0 },
    Transfer { units: moved, to, new_out: 0, keep_out },
    t_ref(1),
    tx,
  )
}

// In these tests the allow-list holds only t_alice; transfers go alice → alice
// (allowed) or alice → bob (not allowed).
test transfer_all_units_to_an_allowlisted_investor() {
  t_transfer(t_transfer_tx(t_alice, 4, 0, None, [t_alice]), 4, t_alice, None)
}

test transfer_part_of_a_position() {
  t_transfer(t_transfer_tx(t_alice, 1, 0, Some(3), [t_alice]), 1, t_alice, Some(1))
}

test transfer_fails_to_a_non_allowlisted_wallet() {
  !t_transfer(t_transfer_tx(t_bob, 4, 0, None, [t_alice]), 4, t_bob, None)
}

test transfer_fails_without_the_owner_signature() {
  !t_transfer(t_transfer_tx(t_alice, 4, 0, None, [t_bob]), 4, t_alice, None)
}

test transfer_fails_resetting_the_snapshot_to_claim_twice() {
  // A new owner may not re-claim revenue already paid to these units.
  let tx = t_transfer_tx(t_alice, 4, 0, None, [t_alice])
  !t_spend(
    Position { note_id: t_nid, owner: t_alice, units: 4, snapshot: t_acc },
    Transfer { units: 4, to: t_alice, new_out: 0, keep_out: None },
    t_ref(1),
    Transaction { ..tx, inputs: [t_in(t_ref(1), t_position(t_alice, 4, t_acc))] },
  )
}

test transfer_fails_inflating_units() {
  !t_transfer(t_transfer_tx(t_alice, 5, 0, None, [t_alice]), 5, t_alice, None)
}

test transfer_fails_dropping_the_kept_units() {
  // Moving 1 of 4 without a continuation for the other 3.
  !t_transfer(t_transfer_tx(t_alice, 1, 0, None, [t_alice]), 1, t_alice, None)
}

// -------------------------------------------------------------- ClosePosition

fn t_close_position_tx(paid: Int, snapshot: Int) -> (Transaction, MeridianDatum) {
  let vault = t_vault_out(10, t_active(t_acc, paid), 0)
  let datum = Position { note_id: t_nid, owner: t_alice, units: 4, snapshot }
  let tx =
    Transaction {
      ..t_tx(
        [t_in(t_ref(1), t_position(t_alice, 4, snapshot))],
        [],
        assets.from_asset(t_own, unit_name(t_nid), -4),
        [t_alice],
      ),
      reference_inputs: [t_in(t_ref(0), vault)],
    }
  (tx, datum)
}

test close_position_ok_when_repaid_and_claimed() {
  let (tx, datum) = t_close_position_tx(11000, t_acc)
  t_spend(datum, ClosePosition, t_ref(1), tx)
}

test close_position_fails_before_repayment() {
  let (tx, datum) = t_close_position_tx(10999, t_acc)
  !t_spend(datum, ClosePosition, t_ref(1), tx)
}

test close_position_fails_with_unclaimed_revenue() {
  let (tx, datum) = t_close_position_tx(11000, 0)
  !t_spend(datum, ClosePosition, t_ref(1), tx)
}

// ------------------------------------------------------------------ Property

/// I3: whatever the split of units and the deposit, holders can never claim
/// more than was deposited, and the rounding dust is below one unit per holder.
test prop_accumulator_never_overpays(
  (a, b, d) via fuzz.tuple3(
    fuzz.int_between(1, 1000000),
    fuzz.int_between(1, 1000000),
    fuzz.int_between(1, 1000000000000),
  ),
) {
  let acc = d * scale / ( a + b )
  let paid = a * acc / scale + b * acc / scale
  and {
    paid <= d,
    d - paid <= 2 + ( a + b ) / 1000000,
  }
}
