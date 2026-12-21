//// Meridian: tokenised revenue-share notes. One multi-validator:
////   mint     — note NFT (CreateNote) and note units (Units)
////   spend    — vault and position UTxOs
////   withdraw — authorizes the reserve's ContractsLibrary vesting claim
////   publish  — lets anyone register the script's stake credential
//// See spec/meridian.md (source of truth).

use aiken/cbor
use aiken/collection/list
use aiken/crypto.{ScriptHash, blake2b_224}
use aiken/fuzz
use aiken/interval
use cardano/address.{Address, Credential, Script, VerificationKey}
use cardano/assets.{AssetName, PolicyId, lovelace_of, quantity_of}
use cardano/certificate.{Certificate, RegisterCredential}
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Spend, Transaction, find_input,
}
use contracts_library/settings/types as settings_types
use contracts_library/vesting/types.{VestedAsset, VestingDatum} as vesting_types
use meridian/checks.{
  allowlisted, collateral_of, continuing, holding_ok, now, own_mint,
  own_tokens_are, pays_owner, read_settings, returned_to, script_inputs, signed,
  stable_of, treasury_receives, trustee_receives, unit_inputs, units_mint,
  valid_before, vault_value_ok,
}
use meridian/types.{
  Active, AddPledge, Buy, Claim, CloseFunding, ClosePosition, CloseVault,
  CreateNote, Deposit, Funding, Manage, MeridianDatum, MintAction, NoteTerms,
  Pledge, Position, PullReserve, Refund, Release, Seize, SpendAction, Stage,
  Transfer, Units, Vault, bps, cap_of, max_start_skew, nft_name, pledge_name,
  reserve_address, scale, unit_name,
}

validator meridian(
  settings_policy: PolicyId,
  settings_name: AssetName,
  vesting_hash: ScriptHash,
) {
  mint(redeemer: MintAction, policy_id: PolicyId, tx: Transaction) {
    when redeemer is {
      CreateNote { seed, vault_out } ->
        validate_create(policy_id, seed, vault_out, tx)
      // Stage 2: units are CIP-113 programmable tokens minted by the core's
      // issuance_mint (see meridian_units.ak); Meridian mints only note NFTs.
      Units -> False
      Manage -> script_inputs(tx, policy_id) > 0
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
      Vault { note_id, terms, sold, stage, pledges } ->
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
          pledges,
          redeemer,
          tx,
        )
      // Stage 2: holdings live at the CIP-113 Programmable Logic Base.
      Position { .. } -> False
      Pledge { note_id, pledger } ->
        validate_pledge(
          settings_policy,
          settings_name,
          own,
          own_input,
          note_id,
          pledger,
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
  expect Vault { note_id: id, terms, sold, stage, pledges }: MeridianDatum = raw
  let t = now(tx)
  // Collateral pledged with the note: every output carrying its pledge token.
  let pledge_outs = list.filter(
    tx.outputs,
    fn(o) { quantity_of(o.value, own, pledge_name(note_id)) != 0 },
  )
  let k = list.length(pledge_outs)
  and {
    own_mint(tx, own) == if k == 0 {
      [Pair(nft_name(note_id), 1)]
    } else {
      [Pair(nft_name(note_id), 1), Pair(pledge_name(note_id), k)]
    },
    out.address.payment_credential == Script(own),
    out.reference_script == None,
    id == note_id,
    sold == 0,
    stage == Funding,
    pledges == k,
    list.all(pledge_outs, fn(o) { pledge_out_ok(o, own, note_id, out.address) }),
    terms_valid(terms, t),
    signed(tx, terms.issuer),
    vault_value_ok(out.value, own, note_id, terms, 0),
  }
}

/// A counted pledge output: next to the vault, an inline `Pledge` of this note
/// whose pledger is a key address (so it can always receive the collateral
/// back), holding exactly one pledge token of Meridian's own tokens.
fn pledge_out_ok(
  o: Output,
  own: PolicyId,
  note_id: ByteArray,
  at: Address,
) -> Bool {
  expect InlineDatum(raw) = o.datum
  expect Pledge { note_id: n, pledger }: MeridianDatum = raw
  and {
    o.address == at,
    o.reference_script == None,
    n == note_id,
    when pledger.payment_credential is {
      VerificationKey(_) -> True
      Script(_) -> False
    },
    own_tokens_are(o.value, own, pledge_name(note_id), 1),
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
  pledges: Int,
  redeemer: SpendAction,
  tx: Transaction,
) -> Bool {
  let in_stable = stable_of(own_input.output.value, terms)
  when redeemer is {
    Buy { units, vault_out, position_out } -> {
      expect Funding = stage
      let settings = read_settings(tx, settings_policy, settings_name)
      let (vout, vdatum) = continuing(tx, vault_out, own_input)
      expect Some(pout) = list.at(tx.outputs, position_out)
      expect InlineDatum(praw) = pout.datum
      expect  
          Position { note_id: pid, owner, units: punits, snapshot }: MeridianDatum
        = praw
      and {
        script_inputs(tx, own) == 1,
        // Compliance: only allow-listed (KYC'd) investors can buy.
        allowlisted(tx, settings, owner),
        valid_before(tx, terms.funding_deadline),
        units > 0,
        sold + units <= terms.max_units,
        vdatum == Vault {
          note_id,
          terms,
          pledges,
          sold: sold + units,
          stage: Funding,
        },
        vault_value_ok(
          vout.value,
          own,
          note_id,
          terms,
          in_stable + units * terms.unit_price,
        ),
        own_mint(tx, own) == [],
        // Exactly these CIP-113 units are minted (through issuance_mint).
        units_mint(tx, settings) == [Pair(unit_name(note_id), units)],
        pid == note_id,
        punits == units,
        snapshot == 0,
        // ...into a PLB holding owned by the buyer's key.
        holding_ok(pout, settings, note_id, owner, units),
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
          pledges,
          sold,
          stage: Active { acc: 0, paid: 0, raised },
        },
        vault_value_ok(vout.value, own, note_id, terms, 0),
        own_mint(tx, own) == [],
        units_mint(tx, settings) == [],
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
      let tail_fee = if new_paid == cap {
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
          pledges,
          sold,
          stage: Active {
            acc: acc + net * scale / sold,
            paid: new_paid,
            raised,
          },
        },
        vault_value_ok(vout.value, own, note_id, terms, in_stable + net),
        own_mint(tx, own) == [],
        units_mint(tx, settings) == [],
        treasury_receives(tx, settings, terms, fee + tail_fee),
      }
    }

    PullReserve { vault_out } -> {
      expect Active { acc, paid, raised } = stage
      // The reserve is bound to this note by its tagged address.
      let reserve_at = reserve_address(vesting_hash, note_id)
      expect Some(vesting_in) = list.find(
        tx.inputs,
        fn(i) { i.output.address == reserve_at },
      )
      let left = list.foldl(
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
      let settings = read_settings(tx, settings_policy, settings_name)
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
          pledges,
          sold,
          stage: Active {
            acc: acc + pulled * scale / sold,
            paid: paid + pulled,
            raised,
          },
        },
        vault_value_ok(vout.value, own, note_id, terms, in_stable + pulled),
        own_mint(tx, own) == [],
        units_mint(tx, settings) == [],
      }
    }

    Claim { vault_out, position_out } -> {
      expect Active { acc, .. } = stage
      let settings = read_settings(tx, settings_policy, settings_name)
      // Exactly one holding of note units is spent: no double satisfaction.
      expect [pin] = unit_inputs(tx, settings)
      expect InlineDatum(praw) = pin.output.datum
      expect Position { note_id: pid, owner, units, snapshot }: MeridianDatum = praw
      let payout = units * ( acc - snapshot ) / scale
      let (vout, vdatum) = continuing(tx, vault_out, own_input)
      expect Some(pout) = list.at(tx.outputs, position_out)
      and {
        script_inputs(tx, own) == 1,
        pid == note_id,
        snapshot <= acc,
        holding_ok(pin.output, settings, note_id, owner, units),
        vdatum == Vault { note_id, terms, pledges, sold, stage },
        vault_value_ok(vout.value, own, note_id, terms, in_stable - payout),
        // The holding continues at the same PLB address, snapshot advanced.
        pout.address == pin.output.address,
        pout.datum == InlineDatum(
          Position { note_id, owner, units, snapshot: acc },
        ),
        holding_ok(pout, settings, note_id, owner, units),
        lovelace_of(pout.value) >= lovelace_of(pin.output.value),
        own_mint(tx, own) == [],
        units_mint(tx, settings) == [],
        signed(tx, owner),
        payout == 0 || pays_owner(tx, owner, terms, payout),
      }
    }

    // A note never closed by its deadline: each investor takes back what
    // they paid, burning their units (spec §5, Refund).
    Refund { vault_out, position_out } -> {
      expect Funding = stage
      let settings = read_settings(tx, settings_policy, settings_name)
      expect [pin] = unit_inputs(tx, settings)
      expect InlineDatum(praw) = pin.output.datum
      expect Position { note_id: pid, owner, units, .. }: MeridianDatum = praw
      let refund = units * terms.unit_price
      let (vout, vdatum) = continuing(tx, vault_out, own_input)
      and {
        script_inputs(tx, own) == 1,
        now(tx) >= terms.funding_deadline,
        pid == note_id,
        holding_ok(pin.output, settings, note_id, owner, units),
        vdatum == Vault {
          note_id,
          terms,
          pledges,
          sold: sold - units,
          stage: Funding,
        },
        vault_value_ok(vout.value, own, note_id, terms, in_stable - refund),
        own_mint(tx, own) == [],
        // The units are burned through the CIP-113 issuance_mint.
        units_mint(tx, settings) == [Pair(unit_name(note_id), -units)],
        signed(tx, owner),
        pays_owner(tx, owner, terms, refund),
        position_out == -1,
      }
    }

    // After full repayment a holder settles what is owed and burns their
    // units, freeing the holding's min-ADA (F-02).
    ClosePosition { vault_out } -> {
      expect Active { acc, paid, raised } = stage
      let settings = read_settings(tx, settings_policy, settings_name)
      expect [pin] = unit_inputs(tx, settings)
      expect InlineDatum(praw) = pin.output.datum
      expect Position { note_id: pid, owner, units, snapshot }: MeridianDatum = praw
      let payout = units * ( acc - snapshot ) / scale
      let (vout, vdatum) = continuing(tx, vault_out, own_input)
      and {
        script_inputs(tx, own) == 1,
        paid >= cap_of(terms, raised),
        pid == note_id,
        snapshot <= acc,
        holding_ok(pin.output, settings, note_id, owner, units),
        vdatum == Vault { note_id, terms, pledges, sold: sold - units, stage },
        vault_value_ok(vout.value, own, note_id, terms, in_stable - payout),
        own_mint(tx, own) == [],
        units_mint(tx, settings) == [Pair(unit_name(note_id), -units)],
        signed(tx, owner),
        payout == 0 || pays_owner(tx, owner, terms, payout),
      }
    }

    // Anyone may add collateral; it is counted, so the vault cannot close
    // while it is outstanding.
    AddPledge { vault_out, pledge_out } -> {
      let settings = read_settings(tx, settings_policy, settings_name)
      let (vout, vdatum) = continuing(tx, vault_out, own_input)
      expect Some(pout) = list.at(tx.outputs, pledge_out)
      and {
        script_inputs(tx, own) == 1,
        vdatum == Vault { note_id, terms, sold, stage, pledges: pledges + 1 },
        vault_value_ok(vout.value, own, note_id, terms, in_stable),
        own_mint(tx, own) == [Pair(pledge_name(note_id), 1)],
        units_mint(tx, settings) == [],
        pledge_out_ok(pout, own, note_id, own_input.output.address),
      }
    }

    // The vault side of a pledge being released or seized: the pledge itself
    // judges whether it may be; here one pledge token is burned and counted.
    Release { vault_out } ->
      settle_pledge(
        settings_policy,
        settings_name,
        own,
        own_input,
        note_id,
        terms,
        sold,
        stage,
        pledges,
        in_stable,
        vault_out,
        tx,
      )
    Seize { vault_out } ->
      settle_pledge(
        settings_policy,
        settings_name,
        own,
        own_input,
        note_id,
        terms,
        sold,
        stage,
        pledges,
        in_stable,
        vault_out,
        tx,
      )

    // A finished note with no units and no pledges left: burn the NFT; the
    // vault's min-ADA and rounding dust go to the issuer, who signs (F-02).
    CloseVault -> {
      let settings = read_settings(tx, settings_policy, settings_name)
      and {
        script_inputs(tx, own) == 1,
        sold == 0,
        pledges == 0,
        signed(tx, terms.issuer),
        when stage is {
          Active { paid, raised, .. } -> paid >= cap_of(terms, raised)
          Funding -> now(tx) >= terms.funding_deadline
        },
        own_mint(tx, own) == [Pair(nft_name(note_id), -1)],
        units_mint(tx, settings) == [],
      }
    }

    Transfer { .. } -> False
  }
}

fn settle_pledge(
  settings_policy: PolicyId,
  settings_name: AssetName,
  own: PolicyId,
  own_input: Input,
  note_id: ByteArray,
  terms: NoteTerms,
  sold: Int,
  stage: Stage,
  pledges: Int,
  in_stable: Int,
  vault_out: Int,
  tx: Transaction,
) -> Bool {
  let settings = read_settings(tx, settings_policy, settings_name)
  let (vout, vdatum) = continuing(tx, vault_out, own_input)
  and {
    script_inputs(tx, own) == 2,
    vdatum == Vault { note_id, terms, sold, stage, pledges: pledges - 1 },
    vault_value_ok(vout.value, own, note_id, terms, in_stable),
    own_mint(tx, own) == [Pair(pledge_name(note_id), -1)],
    units_mint(tx, settings) == [],
  }
}

// --------------------------------------------------------------- Collateral

/// A pledge follows its note's vault, read as a reference input (the vault NFT
/// is unique and never leaves the vault): returned in full to its pledger once
/// the cap is repaid or the raise failed; seized into the trustee after
/// `recovery` while the cap is unpaid. One pledge per tx, so no double
/// satisfaction.
fn validate_pledge(
  settings_policy: PolicyId,
  settings_name: AssetName,
  own: PolicyId,
  own_input: Input,
  note_id: ByteArray,
  pledger: Address,
  redeemer: SpendAction,
  tx: Transaction,
) -> Bool {
  let collateral = collateral_of(own_input.output.value, own)
  if quantity_of(own_input.output.value, own, pledge_name(note_id)) == 0 {
    // Not a counted pledge (sent here without its token): it never backed
    // the note, so it only ever goes back to its sender (no locked value).
    when redeemer is {
      Release { .. } -> and {
          script_inputs(tx, own) == 1,
          own_mint(tx, own) == [],
          returned_to(tx, pledger, collateral),
        }
      _ -> False
    }
  } else {
    // The vault is spent alongside: it counts the pledge out (settle_pledge).
    expect Some(vault_in) = list.find(
      tx.inputs,
      fn(i) { quantity_of(i.output.value, own, nft_name(note_id)) == 1 },
    )
    expect InlineDatum(raw) = vault_in.output.datum
    expect Vault { note_id: vid, terms, stage, .. }: MeridianDatum = raw
    let settings = read_settings(tx, settings_policy, settings_name)
    and {
      vid == note_id,
      script_inputs(tx, own) == 2,
      own_mint(tx, own) == [Pair(pledge_name(note_id), -1)],
      // Collateral never moves the unit supply.
      units_mint(tx, settings) == [],
      when redeemer is {
        // Permissionless: the whole pledge goes back to whoever posted it.
        Release { .. } -> and {
            returned_to(tx, pledger, collateral),
            when stage is {
              Active { paid, raised, .. } -> paid >= cap_of(terms, raised)
              Funding -> now(tx) >= terms.funding_deadline
            },
          }
        Seize { .. } -> {
          expect Active { paid, raised, .. } = stage
          and {
            now(tx) >= terms.recovery,
            paid < cap_of(terms, raised),
            trustee_receives(tx, settings, collateral),
          }
        }
        _ -> False
      },
    }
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

// ====================================================================== TESTS
// Happy paths for every action plus the adversarial cases of spec §7.

const t_own = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const t_settings_pol =
  #"c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1"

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

const t_units = #"c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7"

const t_plb = #"b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7"

/// A CIP-113 holding: at the PLB, owned (stake credential) by `owner`'s key.
fn t_plb_address(owner: ByteArray) -> address.Address {
  address.Address {
    payment_credential: Script(t_plb),
    stake_credential: Some(address.Inline(VerificationKey(owner))),
  }
}

const t_allow = #"a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1"

/// The investor allow-list (a ContractsLibrary Settings UTxO), under `policy`.
fn t_allowlist_input(policy: ByteArray, investors: List<ByteArray>) -> Input {
  let current: Data = types.Allowlist { investors }
  let datum: Data = settings_types.SettingsDatum {
    current,
    next: None,
    next_apply: None,
  }
  t_in(
    t_ref(51),
    t_out(
      address.from_script(policy),
      t_ada(2000000)
        |> assets.merge(assets.from_asset(policy, t_settings_nm, 1)),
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
  t_ada(2000000)
    |> assets.merge(assets.from_asset(t_units, unit_name(t_nid), units))
}

fn t_vault(sold: Int, stage: Stage) -> MeridianDatum {
  Vault { pledges: 0, note_id: t_nid, terms: t_terms(), sold, stage }
}

fn t_vault_out(sold: Int, stage: Stage, stable: Int) -> transaction.Output {
  t_out(t_script(), t_vault_value(stable), InlineDatum(t_vault(sold, stage)))
}

fn t_position(owner: ByteArray, units: Int, snapshot: Int) -> transaction.Output {
  t_out(
    t_plb_address(owner),
    t_position_value(units),
    InlineDatum(Position { note_id: t_nid, owner, units, snapshot }),
  )
}

fn t_settings_input() -> Input {
  let current: Data = types.ProtocolSettings {
    treasury_policy: t_treasury,
    treasury_name: t_treasury_nm,
    issue_fee_bps: 150,
    payout_fee_bps: 50,
    allowlist_policy: t_allow,
    allowlist_name: t_settings_nm,
    units_policy: t_units,
    plb_hash: t_plb,
  }
  let datum: Data = settings_types.SettingsDatum {
    current,
    next: None,
    next_apply: None,
  }
  t_in(
    t_ref(50),
    t_out(
      address.from_script(t_settings_pol),
      t_ada(2000000)
        |> assets.merge(assets.from_asset(t_settings_pol, t_settings_nm, 1)),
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
    t_out(
      address.from_script(t_treasury),
      t_treasury_value(stable),
      transaction.NoDatum,
    ),
  )
}

fn t_treasury_out(stable: Int) -> transaction.Output {
  t_out(
    address.from_script(t_treasury),
    t_treasury_value(stable),
    transaction.NoDatum,
  )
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
    reference_inputs: [
      t_settings_input(),
      t_allowlist_input(t_allow, [t_alice]),
    ],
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
  meridian.spend(
    t_settings_pol,
    t_settings_nm,
    t_vest,
    Some(datum),
    redeemer,
    r,
    tx,
  )
}

fn t_mint(redeemer: MintAction, tx: Transaction) -> Bool {
  meridian.mint(t_settings_pol, t_settings_nm, t_vest, redeemer, t_own, tx)
}

// ----------------------------------------------------------------- CreateNote

fn t_create_tx(
  minted: Int,
  signers: List<ByteArray>,
  with_seed: Bool,
) -> (Transaction, OutputReference) {
  let seed = t_ref(7)
  let nid = blake2b_224(cbor.serialise(seed))
  let vault = t_out(
    t_script(),
    t_ada(2000000) |> assets.merge(assets.from_asset(t_own, nft_name(nid), 1)),
    InlineDatum(
      Vault {
        pledges: 0,
        note_id: nid,
        terms: t_terms(),
        sold: 0,
        stage: Funding,
      },
    ),
  )
  let inputs = if with_seed {
    [t_in(seed, t_out(t_key(t_issuer), t_ada(10000000), transaction.NoDatum))]
  } else {
    [
      t_in(
        t_ref(8),
        t_out(t_key(t_issuer), t_ada(10000000), transaction.NoDatum),
      ),
    ]
  }
  (
    t_tx(
      inputs,
      [vault],
      assets.from_asset(t_own, nft_name(nid), minted),
      signers,
    ),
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

fn t_buy_tx(
  units: Int,
  paid: Int,
  minted: Int,
  unit_nm: ByteArray,
) -> Transaction {
  t_tx(
    [
      t_in(t_ref(0), t_vault_out(0, Funding, 0)),
      t_in(
        t_ref(9),
        t_out(
          t_key(t_alice),
          t_ada(10000000) |> assets.merge(t_stable_v(paid)),
          transaction.NoDatum,
        ),
      ),
    ],
    [
      t_vault_out(units, Funding, paid),
      t_out(
        t_plb_address(t_alice),
        t_ada(2000000)
          |> assets.merge(assets.from_asset(t_units, unit_nm, minted)),
        InlineDatum(
          Position { note_id: t_nid, owner: t_alice, units, snapshot: 0 },
        ),
      ),
    ],
    assets.from_asset(t_units, unit_nm, minted),
    [t_alice],
  )
}

test buy_ok() {
  let tx = t_buy_tx(10, 10000, 10, unit_name(t_nid))
  t_spend(
    t_vault(0, Funding),
    Buy { units: 10, vault_out: 0, position_out: 1 },
    t_ref(0),
    tx,
  )
}

test buy_fails_with_holding_owned_by_someone_else() {
  // The units land at a PLB address whose stake credential is not the buyer.
  let tx = t_buy_tx(10, 10000, 10, unit_name(t_nid))
  let outputs = list.map(
    tx.outputs,
    fn(o) {
      if o.address == t_plb_address(t_alice) {
        transaction.Output { ..o, address: t_plb_address(t_bob) }
      } else {
        o
      }
    },
  )
  !t_spend(
    t_vault(0, Funding),
    Buy { units: 10, vault_out: 0, position_out: 1 },
    t_ref(0),
    Transaction { ..tx, outputs },
  )
}

test buy_fails_underpaid() {
  let tx = t_buy_tx(10, 9999, 10, unit_name(t_nid))
  !t_spend(
    t_vault(0, Funding),
    Buy { units: 10, vault_out: 0, position_out: 1 },
    t_ref(0),
    tx,
  )
}

test buy_fails_minting_more_units_than_bought() {
  let tx = t_buy_tx(10, 10000, 11, unit_name(t_nid))
  !t_spend(
    t_vault(0, Funding),
    Buy { units: 10, vault_out: 0, position_out: 1 },
    t_ref(0),
    tx,
  )
}

test buy_fails_minting_wrong_token_name() {
  // AST-002: right policy, wrong token (a second "note NFT" as units).
  let tx = t_buy_tx(10, 10000, 10, nft_name(t_nid))
  !t_spend(
    t_vault(0, Funding),
    Buy { units: 10, vault_out: 0, position_out: 1 },
    t_ref(0),
    tx,
  )
}

test buy_fails_over_max_units() {
  let tx = t_buy_tx(101, 101000, 101, unit_name(t_nid))
  !t_spend(
    t_vault(0, Funding),
    Buy { units: 101, vault_out: 0, position_out: 1 },
    t_ref(0),
    tx,
  )
}

test buy_fails_when_not_allowlisted() {
  // Bob passed no KYC: he is not on the allow-list.
  let tx = t_buy_tx(10, 10000, 10, unit_name(t_nid))
  let tx = Transaction {
    ..tx,
    reference_inputs: [t_settings_input(), t_allowlist_input(t_allow, [t_bob])],
  }
  !t_spend(
    t_vault(0, Funding),
    Buy { units: 10, vault_out: 0, position_out: 1 },
    t_ref(0),
    tx,
  )
}

test buy_fails_with_a_forged_allowlist() fail {
  // Same datum, but the "allow-list" NFT is not the one named in Settings.
  let tx = t_buy_tx(10, 10000, 10, unit_name(t_nid))
  let tx = Transaction {
    ..tx,
    reference_inputs: [t_settings_input(), t_allowlist_input(t_bob, [t_alice])],
  }
  t_spend(
    t_vault(0, Funding),
    Buy { units: 10, vault_out: 0, position_out: 1 },
    t_ref(0),
    tx,
  )
}

test buy_fails_after_the_funding_deadline() {
  let tx = t_buy_tx(10, 10000, 10, unit_name(t_nid))
  let tx = Transaction { ..tx, validity_range: interval.between(t_now, 601) }
  !t_spend(
    t_vault(0, Funding),
    Buy { units: 10, vault_out: 0, position_out: 1 },
    t_ref(0),
    tx,
  )
}

test buy_fails_without_upper_validity_bound() {
  let tx = t_buy_tx(10, 10000, 10, unit_name(t_nid))
  let tx = Transaction { ..tx, validity_range: interval.after(t_now) }
  !t_spend(
    t_vault(0, Funding),
    Buy { units: 10, vault_out: 0, position_out: 1 },
    t_ref(0),
    tx,
  )
}

test meridian_never_mints_units_itself() {
  // Stage 2: units are minted by the CIP-113 issuance_mint, never by Meridian.
  let tx = t_tx(
    [t_in(t_ref(0), t_vault_out(0, Funding, 0))],
    [],
    assets.from_asset(t_own, unit_name(t_nid), 10),
    [t_alice],
  )
  !t_mint(Units, tx)
}

test deposit_fails_minting_units_on_the_side() {
  // Free units minted alongside a legit deposit (issuance logic sees a
  // Meridian input) are rejected by the vault.
  let tx = t_deposit_tx(0, 2000, 1990, 10, 1990 * scale / 10, False)
  !t_spend(
    t_vault(10, t_active(0, 0)),
    Deposit { amount: 2000, vault_out: 0 },
    t_ref(0),
    Transaction { ..tx, mint: assets.from_asset(t_units, unit_name(t_nid), 5) },
  )
}

// --------------------------------------------------------------- CloseFunding

fn t_vesting_datum(total: Int, beneficiary: Credential) -> Data {
  let d: Data = VestingDatum {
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
      t_vault_out(10, Active { acc: 0, paid: 0, raised: 10000 }, 0),
      t_out(
        reserve_address(t_vest, t_nid),
        t_ada(2000000) |> assets.merge(t_stable_v(1000)),
        InlineDatum(t_vesting_datum(1000, beneficiary)),
      ),
      t_treasury_out(treasury_fee),
      t_out(
        t_key(t_issuer),
        t_ada(2000000) |> assets.merge(t_stable_v(9000 - treasury_fee)),
        transaction.NoDatum,
      ),
    ],
    assets.zero,
    [t_issuer],
  )
}

test close_funding_ok() {
  // raised 10000, reserve 10% = 1000, half of 1.5% issue fee = 75.
  t_spend(
    t_vault(10, Funding),
    CloseFunding { vault_out: 0, reserve_out: 1 },
    t_ref(0),
    t_close_tx(Script(t_own), 75),
  )
}

test close_funding_fails_reserve_to_other_beneficiary() {
  !t_spend(
    t_vault(10, Funding),
    CloseFunding { vault_out: 0, reserve_out: 1 },
    t_ref(0),
    t_close_tx(VerificationKey(t_issuer), 75),
  )
}

test close_funding_fails_after_the_deadline() {
  let tx = Transaction {
    ..t_close_tx(Script(t_own), 75),
    validity_range: interval.between(t_now, 700),
  }
  !t_spend(
    t_vault(10, Funding),
    CloseFunding { vault_out: 0, reserve_out: 1 },
    t_ref(0),
    tx,
  )
}

test close_funding_fails_without_fee() {
  !t_spend(
    t_vault(10, Funding),
    CloseFunding { vault_out: 0, reserve_out: 1 },
    t_ref(0),
    t_close_tx(Script(t_own), 74),
  )
}

// -------------------------------------------------------------------- Deposit

fn t_active(acc: Int, paid: Int) -> Stage {
  Active { acc, paid, raised: 10000 }
}

fn t_deposit_tx(
  in_paid: Int,
  amount: Int,
  vault_gain: Int,
  fee_paid: Int,
  new_acc: Int,
  junk: Bool,
) -> Transaction {
  let net = amount - amount * 50 / 10000
  let vault_out = t_vault_out(10, t_active(new_acc, in_paid + net), vault_gain)
  let vault_out = if junk {
    transaction.Output {
      ..vault_out,
      value: assets.merge(vault_out.value, assets.from_asset(t_bob, "junk", 1)),
    }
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
  t_spend(
    t_vault(10, t_active(0, 0)),
    Deposit { amount: 2000, vault_out: 0 },
    t_ref(0),
    tx,
  )
}

test deposit_fails_skimming_the_vault() {
  let tx = t_deposit_tx(0, 2000, 1989, 10, 1990 * scale / 10, False)
  !t_spend(
    t_vault(10, t_active(0, 0)),
    Deposit { amount: 2000, vault_out: 0 },
    t_ref(0),
    tx,
  )
}

test deposit_fails_inflating_the_accumulator() {
  let tx = t_deposit_tx(0, 2000, 1990, 10, 2000 * scale / 10, False)
  !t_spend(
    t_vault(10, t_active(0, 0)),
    Deposit { amount: 2000, vault_out: 0 },
    t_ref(0),
    tx,
  )
}

test deposit_fails_without_payout_fee() {
  let tx = t_deposit_tx(0, 2000, 1990, 9, 1990 * scale / 10, False)
  !t_spend(
    t_vault(10, t_active(0, 0)),
    Deposit { amount: 2000, vault_out: 0 },
    t_ref(0),
    tx,
  )
}

test deposit_fails_beyond_the_cap() {
  // cap = 11000; 10000 already paid, 1990 more would exceed it.
  let tx = t_deposit_tx(10000, 2000, 1990, 10, 1990 * scale / 10, False)
  !t_spend(
    t_vault(10, t_active(0, 10000)),
    Deposit { amount: 2000, vault_out: 0 },
    t_ref(0),
    tx,
  )
}

test deposit_fails_with_junk_token_in_vault() {
  let tx = t_deposit_tx(0, 2000, 1990, 10, 1990 * scale / 10, True)
  !t_spend(
    t_vault(10, t_active(0, 0)),
    Deposit { amount: 2000, vault_out: 0 },
    t_ref(0),
    tx,
  )
}

// ---------------------------------------------------------------------- Claim

const t_acc = 199000000000000

fn t_claim_tx(
  payout: Int,
  new_snapshot: Int,
  extra_position: Bool,
  signers: List<ByteArray>,
) -> Transaction {
  let base_inputs = [
    t_in(t_ref(0), t_vault_out(10, t_active(t_acc, 1990), 1990)),
    t_in(t_ref(1), t_position(t_alice, 4, 0)),
  ]
  let inputs = if extra_position {
    list.concat(base_inputs, [t_in(t_ref(2), t_position(t_bob, 6, 0))])
  } else {
    base_inputs
  }
  t_tx(
    inputs,
    [
      t_vault_out(10, t_active(t_acc, 1990), 1990 - payout),
      t_position(t_alice, 4, new_snapshot),
      t_out(
        t_key(t_alice),
        t_ada(2000000) |> assets.merge(t_stable_v(payout)),
        transaction.NoDatum,
      ),
    ],
    assets.zero,
    signers,
  )
}

fn t_claim(tx: Transaction) -> Bool {
  t_spend(
    t_vault(10, t_active(t_acc, 1990)),
    Claim { vault_out: 0, position_out: 1 },
    t_ref(0),
    tx,
  )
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

test claim_fails_with_two_positions_double_satisfaction() fail {
  t_claim(t_claim_tx(796, t_acc, True, [t_alice, t_bob]))
}

// ---------------------------------------------------------------- PullReserve

fn t_pull_tx(left: Int, vault_gain: Int, two_vestings: Bool) -> Transaction {
  let vesting_in = t_in(
    t_ref(30),
    t_out(
      reserve_address(t_vest, t_nid),
      t_ada(2000000) |> assets.merge(t_stable_v(1000)),
      InlineDatum(t_vesting_datum(1000, Script(t_own))),
    ),
  )
  let inputs = if two_vestings {
    [
      t_in(t_ref(0), t_vault_out(10, t_active(0, 0), 0)),
      vesting_in,
      t_in(
        t_ref(31),
        t_out(
          reserve_address(t_vest, t_bob),
          t_ada(2000000) |> assets.merge(t_stable_v(500)),
          InlineDatum(t_vesting_datum(500, Script(t_own))),
        ),
      ),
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
      t_out(
        reserve_address(t_vest, t_nid),
        t_ada(2000000) |> assets.merge(t_stable_v(left)),
        InlineDatum(t_vesting_datum(1000, Script(t_own))),
      ),
    ],
    assets.zero,
    [],
  )
}

test pull_reserve_ok() {
  t_spend(
    t_vault(10, t_active(0, 0)),
    PullReserve { vault_out: 0 },
    t_ref(0),
    t_pull_tx(600, 400, False),
  )
}

test pull_reserve_fails_keeping_part_of_it() {
  !t_spend(
    t_vault(10, t_active(0, 0)),
    PullReserve { vault_out: 0 },
    t_ref(0),
    t_pull_tx(600, 399, False),
  )
}

test pull_reserve_fails_with_a_second_vesting_input() {
  // Another note's reserve (same beneficiary) must not ride along.
  !t_spend(
    t_vault(10, t_active(0, 0)),
    PullReserve { vault_out: 0 },
    t_ref(0),
    t_pull_tx(600, 400, True),
  )
}

test pull_reserve_fails_with_another_notes_reserve() fail {
  // The only vesting input is tagged with another note id.
  let tx = t_pull_tx(600, 400, False)
  let foreign = list.map(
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
  t_spend(
    t_vault(10, t_active(0, 0)),
    PullReserve { vault_out: 0 },
    t_ref(0),
    Transaction { ..tx, inputs: foreign },
  )
}

test withdraw_authorizes_only_with_pull_reserve() {
  let pull: Data = PullReserve { vault_out: 0 }
  let deposit: Data = Deposit { amount: 1, vault_out: 0 }
  let tx = t_pull_tx(600, 400, False)
  and {
    meridian.withdraw(
      t_settings_pol,
      t_settings_nm,
      t_vest,
      Void,
      Script(t_own),
      Transaction { ..tx, redeemers: [Pair(Spend(t_ref(0)), pull)] },
    ),
    !meridian.withdraw(
      t_settings_pol,
      t_settings_nm,
      t_vest,
      Void,
      Script(t_own),
      Transaction { ..tx, redeemers: [Pair(Spend(t_ref(0)), deposit)] },
    ),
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
        t_out(
          t_key(t_alice),
          t_ada(2000000) |> assets.merge(t_stable_v(paid_back)),
          transaction.NoDatum,
        ),
      ],
      assets.from_asset(t_units, unit_name(t_nid), -burned),
      [t_alice],
    ),
    validity_range: interval.after(lower),
  }
}

fn t_refund(tx: Transaction) -> Bool {
  t_spend(
    t_vault(10, Funding),
    Refund { vault_out: 0, position_out: -1 },
    t_ref(0),
    tx,
  )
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
  t_spend(
    t_vault(10, t_active(0, 0)),
    Refund { vault_out: 0, position_out: -1 },
    t_ref(0),
    tx,
  )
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

// ----------------------------------------------------------------- Collateral

const t_truck = #"74727563"

fn t_pledge_value() -> assets.Assets {
  t_ada(5000000) |> assets.merge(assets.from_asset(t_stable, t_truck, 2))
}

/// One pledge token of the test note.
fn t_ptoken(n: Int) -> assets.Assets {
  assets.from_asset(t_own, pledge_name(t_nid), n)
}

fn t_pledge_in(i: Int) -> Input {
  t_in(
    t_ref(i),
    t_out(
      t_script(),
      t_pledge_value() |> assets.merge(t_ptoken(1)),
      InlineDatum(Pledge { note_id: t_nid, pledger: t_key(t_issuer) }),
    ),
  )
}

/// A vault with `pledges` outstanding (10 units sold, no stablecoin held).
fn t_vault_p(stage: Stage, pledges: Int) -> MeridianDatum {
  Vault { note_id: t_nid, terms: t_terms(), sold: 10, stage, pledges }
}

fn t_vault_pout(stage: Stage, pledges: Int) -> transaction.Output {
  t_out(t_script(), t_vault_value(0), InlineDatum(t_vault_p(stage, pledges)))
}

/// Settling one pledge: the vault (one pledge outstanding) is spent at
/// t_ref(40) and continues with none; the pledge token is burned.
fn t_pledge_tx(
  stage: Stage,
  pledges: List<Input>,
  outputs: List<transaction.Output>,
  signers: List<ByteArray>,
  from: Int,
) -> Transaction {
  let base = t_tx(
    [t_in(t_ref(40), t_vault_pout(stage, 1)), ..pledges],
    [t_vault_pout(stage, 0), ..outputs],
    t_ptoken(-1),
    signers,
  )
  Transaction { ..base, validity_range: interval.between(from, from + 100) }
}

fn t_pledge(redeemer: SpendAction, tx: Transaction) -> Bool {
  t_spend(
    Pledge { note_id: t_nid, pledger: t_key(t_issuer) },
    redeemer,
    t_ref(30),
    tx,
  )
}

fn t_trustee_gets(extra: assets.Assets) -> transaction.Output {
  t_out(
    address.from_script(t_treasury),
    t_treasury_value(0) |> assets.merge(extra),
    transaction.NoDatum,
  )
}

/// The whole pledge, back at the issuer's key address.
fn t_release_out() -> transaction.Output {
  t_out(t_key(t_issuer), t_pledge_value(), transaction.NoDatum)
}

/// Bob's base address: payment and stake key.
fn t_bob_base() -> address.Address {
  address.Address {
    payment_credential: VerificationKey(t_bob),
    stake_credential: Some(address.Inline(VerificationKey(t_bob))),
  }
}

/// A pledge posted by a third-party guarantor (Bob), spent as the own input.
fn t_guarantor_release(out: transaction.Output) -> Bool {
  let pledge = t_in(
    t_ref(30),
    t_out(
      t_script(),
      t_pledge_value() |> assets.merge(t_ptoken(1)),
      InlineDatum(Pledge { note_id: t_nid, pledger: t_bob_base() }),
    ),
  )
  t_spend(
    Pledge { note_id: t_nid, pledger: t_bob_base() },
    Release { vault_out: 0 },
    t_ref(30),
    t_pledge_tx(t_active(0, 11000), [pledge], [out], [], t_now),
  )
}

test release_returns_a_guarantors_pledge_to_the_guarantor() {
  t_guarantor_release(
    t_out(t_bob_base(), t_pledge_value(), transaction.NoDatum),
  )
}

test m_release_fails_paying_the_issuer_a_guarantors_pledge() fail {
  // F-01: the issuer must not walk away with a guarantor's collateral.
  t_guarantor_release(t_release_out())
}

test m_release_fails_returning_less_than_pledged() fail {
  t_guarantor_release(
    t_out(
      t_bob_base(),
      t_ada(5000000) |> assets.merge(assets.from_asset(t_stable, t_truck, 1)),
      transaction.NoDatum,
    ),
  )
}

test m_release_fails_with_another_stake_credential() fail {
  // Bob's payment key but Alice's stake key: a mangled address.
  t_guarantor_release(
    t_out(
      address.Address {
        payment_credential: VerificationKey(t_bob),
        stake_credential: Some(address.Inline(VerificationKey(t_alice))),
      },
      t_pledge_value(),
      transaction.NoDatum,
    ),
  )
}

test release_after_full_repayment() {
  t_pledge(
    Release { vault_out: 0 },
    t_pledge_tx(
      t_active(0, 11000),
      [t_pledge_in(30)],
      [t_out(t_key(t_issuer), t_pledge_value(), transaction.NoDatum)],
      [t_issuer],
      t_now,
    ),
  )
}

test release_needs_the_cap_repaid() {
  !t_pledge(
    Release { vault_out: 0 },
    t_pledge_tx(
      t_active(0, 10999),
      [t_pledge_in(30)],
      [t_release_out()],
      [t_issuer],
      t_now,
    ),
  )
}

test release_is_permissionless() {
  // Anyone may trigger it: the pledge can only go back to its pledger.
  t_pledge(
    Release { vault_out: 0 },
    t_pledge_tx(
      t_active(0, 11000),
      [t_pledge_in(30)],
      [t_release_out()],
      [t_alice],
      t_now,
    ),
  )
}

test release_after_a_failed_raise() {
  t_pledge(
    Release { vault_out: 0 },
    t_pledge_tx(Funding, [t_pledge_in(30)], [t_release_out()], [t_issuer], 700),
  )
}

test release_not_during_the_raise() {
  !t_pledge(
    Release { vault_out: 0 },
    t_pledge_tx(Funding, [t_pledge_in(30)], [t_release_out()], [t_issuer], 500),
  )
}

test seize_on_default_into_the_trustee() {
  t_pledge(
    Seize { vault_out: 0 },
    t_pledge_tx(
      t_active(0, 5000),
      [t_pledge_in(30), t_treasury_in(0)],
      [t_trustee_gets(t_pledge_value())],
      [],
      2000001,
    ),
  )
}

test release_fails_moving_the_unit_supply() {
  let tx = t_pledge_tx(
    Funding,
    [t_pledge_in(30)],
    [t_release_out()],
    [t_issuer],
    700,
  )
  let with_mint = fn(n) {
    Transaction {
      ..tx,
      mint: assets.merge(
        tx.mint,
        assets.from_asset(t_units, unit_name(t_nid), n),
      ),
    }
  }
  and {
    !t_pledge(Release { vault_out: 0 }, with_mint(1)),
    !t_pledge(Release { vault_out: 0 }, with_mint(-1)),
  }
}

test seize_fails_moving_the_unit_supply() {
  let tx = t_pledge_tx(
    t_active(0, 5000),
    [t_pledge_in(30), t_treasury_in(0)],
    [t_trustee_gets(t_pledge_value())],
    [],
    2000001,
  )
  !t_pledge(
    Seize { vault_out: 0 },
    Transaction {
      ..tx,
      mint: assets.merge(
        tx.mint,
        assets.from_asset(t_units, unit_name(t_nid), 1),
      ),
    },
  )
}

test seize_not_before_recovery() {
  !t_pledge(
    Seize { vault_out: 0 },
    t_pledge_tx(
      t_active(0, 5000),
      [t_pledge_in(30), t_treasury_in(0)],
      [t_trustee_gets(t_pledge_value())],
      [],
      1999000,
    ),
  )
}

test seize_not_once_repaid() {
  !t_pledge(
    Seize { vault_out: 0 },
    t_pledge_tx(
      t_active(0, 11000),
      [t_pledge_in(30), t_treasury_in(0)],
      [t_trustee_gets(t_pledge_value())],
      [],
      2000001,
    ),
  )
}

test seize_must_pay_the_trustee_in_full() {
  !t_pledge(
    Seize { vault_out: 0 },
    t_pledge_tx(
      t_active(0, 5000),
      [t_pledge_in(30), t_treasury_in(0)],
      [
        t_trustee_gets(
          t_ada(5000000)
            |> assets.merge(assets.from_asset(t_stable, t_truck, 1)),
        ),
      ],
      [],
      2000001,
    ),
  )
}

test seize_one_pledge_per_tx() {
  !t_pledge(
    Seize { vault_out: 0 },
    t_pledge_tx(
      t_active(0, 5000),
      [t_pledge_in(30), t_pledge_in(31), t_treasury_in(0)],
      [t_trustee_gets(t_pledge_value())],
      [],
      2000001,
    ),
  )
}

test pledge_needs_its_vault() fail {
  let tx = t_tx([t_pledge_in(30)], [t_release_out()], assets.zero, [t_issuer])
  t_pledge(Release { vault_out: 0 }, tx)
}

test vault_actions_not_on_a_pledge() {
  !t_pledge(
    Claim { vault_out: 0, position_out: 1 },
    t_pledge_tx(
      t_active(0, 11000),
      [t_pledge_in(30)],
      [t_release_out()],
      [t_issuer],
      t_now,
    ),
  )
}

// ============================================================ MUTATION KILLERS
// Each test below pins one rule that the mutation run (mutation/mutate.mjs)
// showed no other test depended on. Negative tests are marked `fail`: the
// transaction must be rejected, by a False or by an `expect` crash. Positive
// tests sit exactly on a boundary (>= vs >, <= vs <).

fn m_set_out(
  tx: Transaction,
  idx: Int,
  f: fn(transaction.Output) -> transaction.Output,
) -> Transaction {
  Transaction {
    ..tx,
    outputs: list.indexed_map(
      tx.outputs,
      fn(i, o) {
        if i == idx {
          f(o)
        } else {
          o
        }
      },
    ),
  }
}

fn m_set_in(
  tx: Transaction,
  idx: Int,
  f: fn(transaction.Output) -> transaction.Output,
) -> Transaction {
  Transaction {
    ..tx,
    inputs: list.indexed_map(
      tx.inputs,
      fn(i, inp) {
        if i == idx {
          Input { ..inp, output: f(inp.output) }
        } else {
          inp
        }
      },
    ),
  }
}

fn m_datum(o: transaction.Output, d: MeridianDatum) -> transaction.Output {
  transaction.Output { ..o, datum: InlineDatum(d) }
}

fn m_raw_datum(o: transaction.Output, d: Data) -> transaction.Output {
  transaction.Output { ..o, datum: InlineDatum(d) }
}

fn m_add(o: transaction.Output, v: assets.Assets) -> transaction.Output {
  transaction.Output { ..o, value: assets.merge(o.value, v) }
}

fn m_value(o: transaction.Output, v: assets.Assets) -> transaction.Output {
  transaction.Output { ..o, value: v }
}

fn m_addr(o: transaction.Output, a: address.Address) -> transaction.Output {
  transaction.Output { ..o, address: a }
}

fn m_ref_script(o: transaction.Output) -> transaction.Output {
  transaction.Output { ..o, reference_script: Some(t_own) }
}

fn m_junk() -> assets.Assets {
  assets.from_asset(t_bob, "junk", 1)
}

/// A second UTxO locked by Meridian rides along (a pledge).
fn m_second_script_input(tx: Transaction) -> Transaction {
  Transaction { ..tx, inputs: list.concat(tx.inputs, [t_pledge_in(31)]) }
}

fn m_own_mint(tx: Transaction) -> Transaction {
  Transaction {
    ..tx,
    mint: assets.merge(tx.mint, assets.from_asset(t_own, "x", 1)),
  }
}

fn m_units_mint(tx: Transaction) -> Transaction {
  Transaction {
    ..tx,
    mint: assets.merge(tx.mint, assets.from_asset(t_units, unit_name(t_nid), 1)),
  }
}

fn m_signers(tx: Transaction, signers: List<ByteArray>) -> Transaction {
  Transaction { ..tx, extra_signatories: signers }
}

fn m_vd(
  start: Int,
  end: Int,
  recovery: Int,
  locker: ByteArray,
  total: Int,
) -> Data {
  let d: Data = VestingDatum {
    beneficiary: Script(t_own),
    locker: VerificationKey(locker),
    vesting: [VestedAsset { policy: t_stable, name: t_stable_nm, total }],
    start_time: start,
    end_time: end,
    recovery_time: recovery,
  }
  d
}

// ----------------------------------------------------------------- CreateNote

fn m_create(terms: NoteTerms) -> (Transaction, OutputReference) {
  let (tx, seed) = t_create_tx(1, [t_issuer], True)
  let nid = blake2b_224(cbor.serialise(seed))
  (
    m_set_out(
      tx,
      0,
      fn(o) {
        m_datum(
          o,
          Vault { pledges: 0, note_id: nid, terms, sold: 0, stage: Funding },
        )
      },
    ),
    seed,
  )
}

fn m_create_ok(p: (Transaction, OutputReference)) -> Bool {
  let (tx, seed) = p
  t_mint(CreateNote { seed, vault_out: 0 }, tx)
}

fn m_create_out(f: fn(transaction.Output) -> transaction.Output) -> Bool {
  let (tx, seed) = t_create_tx(1, [t_issuer], True)
  m_create_ok((m_set_out(tx, 0, f), seed))
}

test m_create_accepts_terms_on_every_bound() {
  m_create_ok(
    m_create(
      NoteTerms {
        ..t_terms(),
        unit_price: 1,
        max_units: 1,
        cap_bps: bps,
        reserve_bps: 0,
        funding_deadline: t_now + 1,
        maturity: t_now + 1,
        recovery: t_now + 2,
      },
    ),
  )
}

test m_create_fails_free_units() fail {
  m_create_ok(m_create(NoteTerms { ..t_terms(), unit_price: 0 }))
}

test m_create_fails_no_units() fail {
  m_create_ok(m_create(NoteTerms { ..t_terms(), max_units: 0 }))
}

test m_create_fails_cap_below_principal() fail {
  m_create_ok(m_create(NoteTerms { ..t_terms(), cap_bps: bps - 1 }))
}

test m_create_fails_negative_reserve() fail {
  m_create_ok(m_create(NoteTerms { ..t_terms(), reserve_bps: -1 }))
}

test m_create_fails_full_reserve() fail {
  m_create_ok(m_create(NoteTerms { ..t_terms(), reserve_bps: bps }))
}

test m_create_fails_deadline_now() fail {
  m_create_ok(m_create(NoteTerms { ..t_terms(), funding_deadline: t_now }))
}

test m_create_fails_deadline_after_maturity() fail {
  m_create_ok(m_create(NoteTerms { ..t_terms(), funding_deadline: 1000001 }))
}

test m_create_fails_recovery_at_maturity() fail {
  m_create_ok(m_create(NoteTerms { ..t_terms(), recovery: 1000000 }))
}

test m_create_fails_vault_at_a_key() fail {
  m_create_out(fn(o) { m_addr(o, t_key(t_issuer)) })
}

test m_create_fails_vault_with_reference_script() fail {
  m_create_out(m_ref_script)
}

test m_create_fails_wrong_note_id() fail {
  m_create_out(
    fn(o) {
      m_datum(
        o,
        Vault {
          pledges: 0,
          note_id: t_nid,
          terms: t_terms(),
          sold: 0,
          stage: Funding,
        },
      )
    },
  )
}

test m_create_fails_presold() fail {
  let (tx, seed) = t_create_tx(1, [t_issuer], True)
  let nid = blake2b_224(cbor.serialise(seed))
  m_create_ok(
    (
      m_set_out(
        tx,
        0,
        fn(o) {
          m_datum(
            o,
            Vault {
              pledges: 0,
              note_id: nid,
              terms: t_terms(),
              sold: 1,
              stage: Funding,
            },
          )
        },
      ),
      seed,
    ),
  )
}

test m_create_fails_born_active() fail {
  let (tx, seed) = t_create_tx(1, [t_issuer], True)
  let nid = blake2b_224(cbor.serialise(seed))
  m_create_ok(
    (
      m_set_out(
        tx,
        0,
        fn(o) {
          m_datum(
            o,
            Vault {
              pledges: 0,
              note_id: nid,
              terms: t_terms(),
              sold: 0,
              stage: Active { acc: 0, paid: 0, raised: 0 },
            },
          )
        },
      ),
      seed,
    ),
  )
}

test m_create_fails_vault_with_stable() fail {
  m_create_out(fn(o) { m_add(o, t_stable_v(1)) })
}

// ------------------------------------------------------------------------ Buy

fn m_buy() -> Transaction {
  t_buy_tx(10, 10000, 10, unit_name(t_nid))
}

fn m_buy_ok(tx: Transaction) -> Bool {
  t_spend(
    t_vault(0, Funding),
    Buy { units: 10, vault_out: 0, position_out: 1 },
    t_ref(0),
    tx,
  )
}

test m_buy_up_to_max_units() {
  t_spend(
    t_vault(0, Funding),
    Buy { units: 100, vault_out: 0, position_out: 1 },
    t_ref(0),
    t_buy_tx(100, 100000, 100, unit_name(t_nid)),
  )
}

test m_buy_up_to_the_deadline() {
  m_buy_ok(
    Transaction { ..m_buy(), validity_range: interval.between(t_now, 600) },
  )
}

test m_buy_fails_without_buyer_signature() fail {
  m_buy_ok(m_signers(m_buy(), [t_bob]))
}

test m_buy_fails_with_second_script_input() fail {
  m_buy_ok(m_second_script_input(m_buy()))
}

test m_buy_fails_miscounting_sold() fail {
  m_buy_ok(m_set_out(m_buy(), 0, fn(o) { m_datum(o, t_vault(9, Funding)) }))
}

test m_buy_fails_minting_own_tokens() fail {
  m_buy_ok(m_own_mint(m_buy()))
}

test m_buy_fails_minting_extra_units_elsewhere() fail {
  // The holding is right; one more unit is minted to someone else.
  let tx = t_buy_tx(10, 10000, 11, unit_name(t_nid))
  let tx = m_set_out(tx, 1, fn(o) { m_value(o, t_position_value(10)) })
  m_buy_ok(
    Transaction {
      ..tx,
      outputs: list.concat(
        tx.outputs,
        [t_out(t_plb_address(t_bob), t_position_value(1), transaction.NoDatum)],
      ),
    },
  )
}

test m_buy_fails_position_of_another_note() fail {
  m_buy_ok(
    m_set_out(
      m_buy(),
      1,
      fn(o) {
        m_datum(
          o,
          Position { note_id: t_bob, owner: t_alice, units: 10, snapshot: 0 },
        )
      },
    ),
  )
}

test m_buy_fails_position_with_wrong_units() fail {
  m_buy_ok(
    m_set_out(
      m_buy(),
      1,
      fn(o) {
        m_datum(
          o,
          Position { note_id: t_nid, owner: t_alice, units: 9, snapshot: 0 },
        )
      },
    ),
  )
}

test m_buy_fails_position_with_snapshot() fail {
  m_buy_ok(
    m_set_out(
      m_buy(),
      1,
      fn(o) {
        m_datum(
          o,
          Position { note_id: t_nid, owner: t_alice, units: 10, snapshot: 5 },
        )
      },
    ),
  )
}

test m_buy_fails_holding_outside_the_plb() fail {
  m_buy_ok(
    m_set_out(
      m_buy(),
      1,
      fn(o) {
        m_addr(
          o,
          address.Address {
            payment_credential: VerificationKey(t_alice),
            stake_credential: Some(address.Inline(VerificationKey(t_alice))),
          },
        )
      },
    ),
  )
}

test m_buy_fails_holding_with_reference_script() fail {
  m_buy_ok(m_set_out(m_buy(), 1, m_ref_script))
}

test m_buy_fails_vault_with_second_stable_name() fail {
  m_buy_ok(
    m_set_out(
      m_buy(),
      0,
      fn(o) { m_add(o, assets.from_asset(t_stable, "x", 1)) },
    ),
  )
}

test m_buy_fails_vault_without_its_nft() fail {
  m_buy_ok(
    m_set_out(
      m_buy(),
      0,
      fn(o) { m_value(o, t_ada(2000000) |> assets.merge(t_stable_v(10000))) },
    ),
  )
}

// --------------------------------------------------------------- CloseFunding

fn m_close() -> Transaction {
  t_close_tx(Script(t_own), 75)
}

fn m_close_ok(tx: Transaction) -> Bool {
  t_spend(
    t_vault(10, Funding),
    CloseFunding { vault_out: 0, reserve_out: 1 },
    t_ref(0),
    tx,
  )
}

/// A close for any terms and units sold; the reserve output only if non-zero.
fn m_close_for(terms: NoteTerms, sold: Int, start: Int) -> Bool {
  let raised = sold * terms.unit_price
  let reserve = raised * terms.reserve_bps / bps
  let fee = raised * 150 / 20000
  let vault_in = t_out(
    t_script(),
    t_vault_value(raised),
    InlineDatum(
      Vault { pledges: 0, note_id: t_nid, terms, sold, stage: Funding },
    ),
  )
  let vault_out = t_out(
    t_script(),
    t_vault_value(0),
    InlineDatum(
      Vault {
        pledges: 0,
        note_id: t_nid,
        terms,
        sold,
        stage: Active { acc: 0, paid: 0, raised },
      },
    ),
  )
  let reserve_outs = if reserve == 0 {
    []
  } else {
    [
      t_out(
        reserve_address(t_vest, t_nid),
        t_ada(2000000) |> assets.merge(t_stable_v(reserve)),
        InlineDatum(
          m_vd(start, terms.maturity, terms.recovery, t_issuer, reserve),
        ),
      ),
    ]
  }
  let tx = t_tx(
    [t_in(t_ref(0), vault_in), t_treasury_in(0)],
    list.concat([vault_out, ..reserve_outs], [t_treasury_out(fee)]),
    assets.zero,
    [t_issuer],
  )
  t_spend(
    Vault { pledges: 0, note_id: t_nid, terms, sold, stage: Funding },
    CloseFunding { vault_out: 0, reserve_out: 1 },
    t_ref(0),
    tx,
  )
}

fn m_close_reserve(d: Data) -> Bool {
  m_close_ok(m_set_out(m_close(), 1, fn(o) { m_raw_datum(o, d) }))
}

test m_close_with_a_single_unit_sold() {
  m_close_for(t_terms(), 1, t_now)
}

test m_close_without_reserve() {
  m_close_for(NoteTerms { ..t_terms(), reserve_bps: 0 }, 10, t_now)
}

test m_close_fails_with_nothing_sold() fail {
  m_close_for(t_terms(), 0, t_now)
}

test m_close_fails_without_issuer_signature() fail {
  m_close_ok(m_signers(m_close(), [t_alice]))
}

test m_close_fails_with_second_script_input() fail {
  m_close_ok(m_second_script_input(m_close()))
}

test m_close_fails_when_vault_holds_more_than_raised() fail {
  m_close_ok(m_set_in(m_close(), 0, fn(o) { m_add(o, t_stable_v(1)) }))
}

test m_close_fails_with_wrong_stage() fail {
  m_close_ok(
    m_set_out(
      m_close(),
      0,
      fn(o) {
        m_datum(o, t_vault(10, Active { acc: 1, paid: 0, raised: 10000 }))
      },
    ),
  )
}

test m_close_fails_leaving_stable_in_vault() fail {
  m_close_ok(m_set_out(m_close(), 0, fn(o) { m_add(o, t_stable_v(1)) }))
}

test m_close_fails_minting_own_tokens() fail {
  m_close_ok(m_own_mint(m_close()))
}

test m_close_fails_minting_units() fail {
  m_close_ok(m_units_mint(m_close()))
}

test m_close_fails_reserve_at_another_notes_address() fail {
  m_close_ok(
    m_set_out(m_close(), 1, fn(o) { m_addr(o, reserve_address(t_vest, t_bob)) }),
  )
}

test m_close_fails_reserve_with_reference_script() fail {
  m_close_ok(m_set_out(m_close(), 1, m_ref_script))
}

test m_close_fails_reserve_short() fail {
  m_close_ok(
    m_set_out(
      m_close(),
      1,
      fn(o) { m_value(o, t_ada(2000000) |> assets.merge(t_stable_v(999))) },
    ),
  )
}

test m_close_fails_reserve_locked_by_someone_else() fail {
  m_close_reserve(m_vd(t_now, 1000000, 2000000, t_alice, 1000))
}

test m_close_fails_reserve_vesting_wrong_total() fail {
  m_close_reserve(m_vd(t_now, 1000000, 2000000, t_issuer, 999))
}

test m_close_fails_reserve_starting_in_the_past() fail {
  m_close_reserve(m_vd(t_now - 1, 1000000, 2000000, t_issuer, 1000))
}

test m_close_reserve_starting_at_max_skew() {
  let terms = NoteTerms { ..t_terms(), maturity: 9000000, recovery: 9500000 }
  m_close_for(terms, 10, t_now + max_start_skew)
}

test m_close_fails_reserve_starting_past_max_skew() fail {
  let terms = NoteTerms { ..t_terms(), maturity: 9000000, recovery: 9500000 }
  m_close_for(terms, 10, t_now + max_start_skew + 1)
}

test m_close_fails_reserve_ending_after_maturity() fail {
  m_close_reserve(m_vd(t_now, 1000001, 2000000, t_issuer, 1000))
}

test m_close_fails_reserve_with_other_recovery() fail {
  m_close_reserve(m_vd(t_now, 1000000, 2000001, t_issuer, 1000))
}

test m_close_fails_reserve_empty_vesting_window() fail {
  m_close_reserve(m_vd(1000000, 1000000, 2000000, t_issuer, 1000))
}

test m_close_fails_treasury_short_on_top_of_its_balance() fail {
  // The treasury already held 100: gaining 74 < fee 75.
  let tx = m_set_in(m_close(), 1, fn(o) { m_value(o, t_treasury_value(100)) })
  m_close_ok(m_set_out(tx, 2, fn(o) { m_value(o, t_treasury_value(174)) }))
}

test m_close_fails_treasury_nft_moved_elsewhere() fail {
  m_close_ok(m_set_out(m_close(), 2, fn(o) { m_addr(o, t_key(t_issuer)) }))
}

// -------------------------------------------------------------------- Deposit

fn m_dep(in_paid: Int, amount: Int, tx: Transaction) -> Bool {
  t_spend(
    t_vault(10, t_active(0, in_paid)),
    Deposit { amount, vault_out: 0 },
    t_ref(0),
    tx,
  )
}

fn m_deposit() -> Transaction {
  t_deposit_tx(0, 2000, 1990, 10, 1990 * scale / 10, False)
}

test m_deposit_of_one_needs_no_treasury() {
  // 1 in, 0.5% fee rounds to 0: no treasury involved at all.
  m_dep(
    0,
    1,
    t_tx(
      [t_in(t_ref(0), t_vault_out(10, t_active(0, 0), 0))],
      [t_vault_out(10, t_active(1 * scale / 10, 1), 1)],
      assets.zero,
      [],
    ),
  )
}

test m_deposit_fails_of_zero() fail {
  m_dep(0, 0, t_deposit_tx(0, 0, 0, 0, 0, False))
}

test m_deposit_reaching_the_cap_pays_the_tail_fee() {
  // 1005 in: fee 5, net 1000 -> paid 11000 = cap; tail = 150 - 75 = 75.
  m_dep(
    10000,
    1005,
    t_deposit_tx(10000, 1005, 1000, 80, 1000 * scale / 10, False),
  )
}

test m_deposit_fails_reaching_the_cap_without_tail_fee() fail {
  m_dep(
    10000,
    1005,
    t_deposit_tx(10000, 1005, 1000, 79, 1000 * scale / 10, False),
  )
}

test m_deposit_fails_with_second_script_input() fail {
  m_dep(0, 2000, m_second_script_input(m_deposit()))
}

test m_deposit_fails_minting_own_tokens() fail {
  m_dep(0, 2000, m_own_mint(m_deposit()))
}

// ---------------------------------------------------------------- PullReserve

fn m_pull_tx(in_paid: Int, left: Int) -> Transaction {
  let pulled = 1000 - left
  let tx = t_pull_tx(left, pulled, False)
  let tx = m_set_in(
    tx,
    0,
    fn(o) { m_datum(o, t_vault(10, t_active(0, in_paid))) },
  )
  m_set_out(
    tx,
    0,
    fn(o) {
      m_datum(
        o,
        t_vault(
          10,
          Active {
            acc: pulled * scale / 10,
            paid: in_paid + pulled,
            raised: 10000,
          },
        ),
      )
    },
  )
}

fn m_pull(in_paid: Int, tx: Transaction) -> Bool {
  t_spend(
    t_vault(10, t_active(0, in_paid)),
    PullReserve { vault_out: 0 },
    t_ref(0),
    tx,
  )
}

test m_pull_up_to_the_cap() {
  m_pull(10800, m_pull_tx(10800, 800))
}

test m_pull_fails_beyond_the_cap() fail {
  m_pull(10800, m_pull_tx(10800, 600))
}

test m_pull_fails_pulling_nothing() fail {
  m_pull(0, m_pull_tx(0, 1000))
}

test m_pull_fails_with_second_script_input() fail {
  m_pull(0, m_second_script_input(m_pull_tx(0, 600)))
}

test m_pull_fails_with_wrong_accumulator() fail {
  m_pull(
    0,
    m_set_out(
      m_pull_tx(0, 600),
      0,
      fn(o) { m_datum(o, t_vault(10, t_active(1, 400))) },
    ),
  )
}

test m_pull_fails_with_junk_in_vault() fail {
  m_pull(0, m_set_out(m_pull_tx(0, 600), 0, fn(o) { m_add(o, m_junk()) }))
}

test m_pull_fails_minting_own_tokens() fail {
  m_pull(0, m_own_mint(m_pull_tx(0, 600)))
}

test m_pull_fails_minting_units() fail {
  m_pull(0, m_units_mint(m_pull_tx(0, 600)))
}

test m_withdraw_ignores_pull_reserve_on_other_scripts() {
  // A PullReserve redeemer on a non-Meridian input authorizes nothing.
  let pull: Data = PullReserve { vault_out: 0 }
  !meridian.withdraw(
    t_settings_pol,
    t_settings_nm,
    t_vest,
    Void,
    Script(t_own),
    Transaction {
      ..t_pull_tx(600, 400, False),
      redeemers: [Pair(Spend(t_ref(30)), pull)],
    },
  )
}

// ---------------------------------------------------------------------- Claim

fn m_claim() -> Transaction {
  t_claim_tx(796, t_acc, False, [t_alice])
}

fn m_snapshot(tx: Transaction, snapshot: Int) -> Transaction {
  m_set_in(
    tx,
    1,
    fn(o) {
      m_datum(
        o,
        Position { note_id: t_nid, owner: t_alice, units: 4, snapshot },
      )
    },
  )
}

test m_claim_after_an_earlier_claim() {
  // snapshot 1 unit of acc: 4 × (199 - 1) = 792.
  t_claim(m_snapshot(t_claim_tx(792, t_acc, False, [t_alice]), scale))
}

test m_claim_of_nothing_needs_no_payment() {
  let tx = m_snapshot(t_claim_tx(0, t_acc, False, [t_alice]), t_acc)
  t_claim(Transaction { ..tx, outputs: list.take(tx.outputs, 2) })
}

test m_claim_fails_underpaying() fail {
  t_claim(t_claim_tx(795, t_acc, False, [t_alice]))
}

test m_claim_fails_snapshot_ahead_of_acc() fail {
  // A negative payout would push stable *into* the vault; still rejected.
  t_claim(m_snapshot(t_claim_tx(-4, t_acc, False, [t_alice]), t_acc + scale))
}

test m_claim_fails_with_second_script_input() fail {
  t_claim(m_second_script_input(m_claim()))
}

test m_claim_fails_position_of_another_note() fail {
  t_claim(
    m_set_in(
      m_claim(),
      1,
      fn(o) {
        m_datum(
          o,
          Position { note_id: t_bob, owner: t_alice, units: 4, snapshot: 0 },
        )
      },
    ),
  )
}

test m_claim_fails_input_holding_with_junk() fail {
  t_claim(m_set_in(m_claim(), 1, fn(o) { m_add(o, m_junk()) }))
}

test m_claim_fails_input_holding_with_other_units() fail {
  t_claim(m_set_in(m_claim(), 1, fn(o) { m_value(o, t_position_value(5)) }))
}

test m_claim_fails_output_holding_with_junk() fail {
  t_claim(m_set_out(m_claim(), 1, fn(o) { m_add(o, m_junk()) }))
}

test m_claim_fails_changing_the_vault_stage() fail {
  t_claim(
    m_set_out(
      m_claim(),
      0,
      fn(o) { m_datum(o, t_vault(10, t_active(t_acc + 1, 1990))) },
    ),
  )
}

test m_claim_fails_taking_ada_from_the_holding() fail {
  t_claim(
    m_set_out(
      m_claim(),
      1,
      fn(o) {
        m_value(
          o,
          t_ada(1000000)
            |> assets.merge(assets.from_asset(t_units, unit_name(t_nid), 4)),
        )
      },
    ),
  )
}

test m_claim_fails_minting_own_tokens() fail {
  t_claim(m_own_mint(m_claim()))
}

test m_claim_fails_minting_units() fail {
  t_claim(m_units_mint(m_claim()))
}

test m_claim_fails_paying_someone_else() fail {
  t_claim(m_set_out(m_claim(), 2, fn(o) { m_addr(o, t_key(t_bob)) }))
}

// --------------------------------------------------------------------- Refund

fn m_refund() -> Transaction {
  t_refund_tx(600, 4000, 4)
}

test m_refund_fails_without_owner_signature() fail {
  t_refund(m_signers(m_refund(), [t_bob]))
}

test m_refund_fails_with_second_script_input() fail {
  t_refund(m_second_script_input(m_refund()))
}

test m_refund_fails_position_of_another_note() fail {
  t_refund(
    m_set_in(
      m_refund(),
      1,
      fn(o) {
        m_datum(
          o,
          Position { note_id: t_bob, owner: t_alice, units: 4, snapshot: 0 },
        )
      },
    ),
  )
}

test m_refund_fails_holding_with_junk() fail {
  t_refund(m_set_in(m_refund(), 1, fn(o) { m_add(o, m_junk()) }))
}

test m_refund_fails_miscounting_sold() fail {
  t_refund(m_set_out(m_refund(), 0, fn(o) { m_datum(o, t_vault(7, Funding)) }))
}

test m_refund_fails_minting_own_tokens() fail {
  t_refund(m_own_mint(m_refund()))
}

test m_refund_fails_paying_someone_else() fail {
  t_refund(m_set_out(m_refund(), 1, fn(o) { m_addr(o, t_key(t_bob)) }))
}

test m_refund_fails_recreating_a_position() fail {
  t_spend(
    t_vault(10, Funding),
    Refund { vault_out: 0, position_out: 0 },
    t_ref(0),
    m_refund(),
  )
}

// ----------------------------------------------------------------- Collateral

test m_release_at_the_funding_deadline() {
  t_pledge(
    Release { vault_out: 0 },
    t_pledge_tx(Funding, [t_pledge_in(30)], [t_release_out()], [t_issuer], 600),
  )
}

test m_seize_at_recovery() {
  t_pledge(
    Seize { vault_out: 0 },
    t_pledge_tx(
      t_active(0, 5000),
      [t_pledge_in(30), t_treasury_in(0)],
      [t_trustee_gets(t_pledge_value())],
      [],
      2000000,
    ),
  )
}

test m_pledge_fails_against_another_notes_vault_datum() fail {
  // The vault NFT matches, but its datum names another note.
  let tx = t_pledge_tx(
    t_active(0, 11000),
    [t_pledge_in(30)],
    [t_release_out()],
    [t_issuer],
    t_now,
  )
  let refs = list.indexed_map(
    tx.inputs,
    fn(i, inp) {
      if i == 0 {
        Input {
          ..inp,
          output: m_datum(
            inp.output,
            Vault {
              pledges: 0,
              note_id: t_bob,
              terms: t_terms(),
              sold: 10,
              stage: t_active(0, 11000),
            },
          ),
        }
      } else {
        inp
      }
    },
  )
  t_pledge(Release { vault_out: 0 }, Transaction { ..tx, inputs: refs })
}

test m_pledge_fails_minting_own_tokens() fail {
  t_pledge(
    Release { vault_out: 0 },
    m_own_mint(
      t_pledge_tx(
        t_active(0, 11000),
        [t_pledge_in(30)],
        [t_release_out()],
        [t_issuer],
        t_now,
      ),
    ),
  )
}

fn m_seize(trustee_in: Input, trustee_out: transaction.Output) -> Bool {
  t_pledge(
    Seize { vault_out: 0 },
    t_pledge_tx(
      t_active(0, 5000),
      [t_pledge_in(30), trustee_in],
      [trustee_out],
      [],
      2000001,
    ),
  )
}

test m_seize_fails_trustee_nft_moved_elsewhere() fail {
  m_seize(
    t_treasury_in(0),
    m_addr(t_trustee_gets(t_pledge_value()), t_key(t_issuer)),
  )
}

test m_seize_fails_counting_what_the_trustee_already_held() fail {
  // The trustee held 1 truck token and ends with 2: it gained 1, not 2.
  let truck = fn(n) { assets.from_asset(t_stable, t_truck, n) }
  m_seize(
    t_in(
      t_ref(60),
      t_out(
        address.from_script(t_treasury),
        t_treasury_value(0) |> assets.merge(truck(1)),
        transaction.NoDatum,
      ),
    ),
    t_trustee_gets(t_ada(5000000) |> assets.merge(truck(2))),
  )
}

test m_create_fails_with_ada_as_the_stablecoin() fail {
  // With ADA as "stablecoin", a vault holding only its NFT would look empty.
  let terms = NoteTerms {
    ..t_terms(),
    stable_policy: assets.ada_policy_id,
    stable_name: "",
  }
  let (tx, seed) = m_create(terms)
  let nid = blake2b_224(cbor.serialise(seed))
  m_create_ok(
    (
      m_set_out(
        tx,
        0,
        fn(o) { m_value(o, assets.from_asset(t_own, nft_name(nid), 1)) },
      ),
      seed,
    ),
  )
}

test m_buy_fails_with_negative_units() fail {
  // Ledger values cannot be negative, but the rule must not lean on that:
  // "buying" -5 units would burn them and pull 5000 out of the vault.
  let tx = t_tx(
    [t_in(t_ref(0), t_vault_out(10, Funding, 10000))],
    [
      t_vault_out(5, Funding, 5000),
      t_out(
        t_plb_address(t_alice),
        t_position_value(-5),
        InlineDatum(
          Position { note_id: t_nid, owner: t_alice, units: -5, snapshot: 0 },
        ),
      ),
    ],
    assets.from_asset(t_units, unit_name(t_nid), -5),
    [t_alice],
  )
  t_spend(
    t_vault(10, Funding),
    Buy { units: -5, vault_out: 0, position_out: 1 },
    t_ref(0),
    tx,
  )
}

test m_buy_a_single_unit() {
  t_spend(
    t_vault(0, Funding),
    Buy { units: 1, vault_out: 0, position_out: 1 },
    t_ref(0),
    t_buy_tx(1, 1000, 1, unit_name(t_nid)),
  )
}

test m_pull_a_single_unit_of_reserve() {
  m_pull(0, m_pull_tx(0, 999))
}

test m_deposit_fails_skipping_a_fee_of_one() fail {
  // 200 in: fee 1, which the treasury must still receive.
  m_dep(0, 200, t_deposit_tx(0, 200, 199, 0, 199 * scale / 10, False))
}

// ======================================================== F-02: closing notes

// ------------------------------------------------- the vault counts pledges

fn m_settle(stage: Stage, tx: Transaction) -> Bool {
  t_spend(t_vault_p(stage, 1), Release { vault_out: 0 }, t_ref(40), tx)
}

fn m_settle_tx() -> Transaction {
  t_pledge_tx(
    t_active(0, 11000),
    [t_pledge_in(30)],
    [t_release_out()],
    [],
    t_now,
  )
}

test vault_counts_a_released_pledge_out() {
  m_settle(t_active(0, 11000), m_settle_tx())
}

test m_vault_fails_keeping_the_pledge_count() fail {
  m_settle(
    t_active(0, 11000),
    m_set_out(
      m_settle_tx(),
      0,
      fn(o) { m_datum(o, t_vault_p(t_active(0, 11000), 1)) },
    ),
  )
}

test m_vault_fails_settling_without_burning_the_token() fail {
  m_settle(
    t_active(0, 11000),
    Transaction { ..m_settle_tx(), mint: assets.zero },
  )
}

test m_vault_fails_settling_alone() fail {
  // No pledge spent: a count cannot be dropped on its own.
  let tx = m_settle_tx()
  m_settle(
    t_active(0, 11000),
    Transaction { ..tx, inputs: list.take(tx.inputs, 1) },
  )
}

test m_vault_fails_losing_stable_while_settling() fail {
  let tx = m_settle_tx()
  let tx = m_set_in(tx, 0, fn(o) { m_add(o, t_stable_v(5)) })
  m_settle(t_active(0, 11000), tx)
}

test m_vault_fails_settling_with_units_minted() fail {
  m_settle(t_active(0, 11000), m_units_mint(m_settle_tx()))
}

// --------------------------------------------------------------- AddPledge

fn m_add_pledge_tx(pledge_out: transaction.Output) -> Transaction {
  t_tx(
    [t_in(t_ref(0), t_vault_out(0, Funding, 0))],
    [
      t_out(
        t_script(),
        t_vault_value(0),
        InlineDatum(
          Vault {
            note_id: t_nid,
            terms: t_terms(),
            sold: 0,
            stage: Funding,
            pledges: 1,
          },
        ),
      ),
      pledge_out,
    ],
    t_ptoken(1),
    [t_bob],
  )
}

fn m_guarantor_pledge() -> transaction.Output {
  t_out(
    t_script(),
    t_pledge_value() |> assets.merge(t_ptoken(1)),
    InlineDatum(Pledge { note_id: t_nid, pledger: t_bob_base() }),
  )
}

fn m_add_pledge(tx: Transaction) -> Bool {
  t_spend(
    t_vault(0, Funding),
    AddPledge { vault_out: 0, pledge_out: 1 },
    t_ref(0),
    tx,
  )
}

test add_pledge_by_a_guarantor() {
  m_add_pledge(m_add_pledge_tx(m_guarantor_pledge()))
}

test m_add_pledge_fails_without_counting_it() fail {
  m_add_pledge(
    m_set_out(
      m_add_pledge_tx(m_guarantor_pledge()),
      0,
      fn(o) { m_datum(o, t_vault(0, Funding)) },
    ),
  )
}

test m_add_pledge_fails_without_minting_its_token() fail {
  m_add_pledge(
    Transaction { ..m_add_pledge_tx(m_guarantor_pledge()), mint: assets.zero },
  )
}

test m_add_pledge_fails_minting_two_tokens() fail {
  m_add_pledge(
    Transaction { ..m_add_pledge_tx(m_guarantor_pledge()), mint: t_ptoken(2) },
  )
}

test m_add_pledge_fails_at_another_address() fail {
  m_add_pledge(m_add_pledge_tx(m_addr(m_guarantor_pledge(), t_key(t_bob))))
}

test m_add_pledge_fails_with_reference_script() fail {
  m_add_pledge(m_add_pledge_tx(m_ref_script(m_guarantor_pledge())))
}

test m_add_pledge_fails_for_another_note() fail {
  m_add_pledge(
    m_add_pledge_tx(
      m_datum(
        m_guarantor_pledge(),
        Pledge { note_id: t_bob, pledger: t_bob_base() },
      ),
    ),
  )
}

test m_add_pledge_fails_to_a_script_pledger() fail {
  // A script address might not be able to receive the collateral back.
  m_add_pledge(
    m_add_pledge_tx(
      m_datum(
        m_guarantor_pledge(),
        Pledge { note_id: t_nid, pledger: address.from_script(t_bob) },
      ),
    ),
  )
}

test m_add_pledge_fails_with_two_tokens_in_the_pledge() fail {
  m_add_pledge(m_add_pledge_tx(m_add(m_guarantor_pledge(), t_ptoken(1))))
}

test m_add_pledge_fails_taking_stable_from_the_vault() fail {
  let tx = m_add_pledge_tx(m_guarantor_pledge())
  m_add_pledge(m_set_in(tx, 0, fn(o) { m_add(o, t_stable_v(5)) }))
}

test m_add_pledge_fails_minting_units() fail {
  m_add_pledge(m_units_mint(m_add_pledge_tx(m_guarantor_pledge())))
}

test m_add_pledge_fails_with_second_script_input() fail {
  m_add_pledge(m_second_script_input(m_add_pledge_tx(m_guarantor_pledge())))
}

// ------------------------------------------------- CreateNote with collateral

fn m_create_pledged(
  pledges: Int,
  minted: Int,
  pledge_value: assets.Assets,
) -> Bool {
  m_create_pledged_at(pledges, minted, pledge_value, t_script())
}

fn m_create_pledged_at(
  pledges: Int,
  minted: Int,
  pledge_value: assets.Assets,
  at: address.Address,
) -> Bool {
  let (tx, seed) = t_create_tx(1, [t_issuer], True)
  let nid = blake2b_224(cbor.serialise(seed))
  let tx = m_set_out(
    tx,
    0,
    fn(o) {
      m_datum(
        o,
        Vault {
          note_id: nid,
          terms: t_terms(),
          sold: 0,
          stage: Funding,
          pledges,
        },
      )
    },
  )
  let pledge = t_out(
    at,
    pledge_value |> assets.merge(assets.from_asset(t_own, pledge_name(nid), 1)),
    InlineDatum(Pledge { note_id: nid, pledger: t_key(t_issuer) }),
  )
  t_mint(
    CreateNote { seed, vault_out: 0 },
    Transaction {
      ..tx,
      outputs: list.concat(tx.outputs, [pledge]),
      mint: assets.merge(
        tx.mint,
        assets.from_asset(t_own, pledge_name(nid), minted),
      ),
    },
  )
}

test create_note_with_collateral() {
  m_create_pledged(1, 1, t_pledge_value())
}

test m_create_fails_miscounting_collateral() fail {
  m_create_pledged(0, 1, t_pledge_value())
}

test m_create_fails_with_a_misplaced_pledge() fail {
  // The pledge token must sit in a pledge next to the vault, not in a wallet.
  m_create_pledged_at(1, 1, t_pledge_value(), t_key(t_issuer))
}

test m_create_fails_minting_a_spare_pledge_token() fail {
  m_create_pledged(1, 2, t_pledge_value())
}

// ------------------------------------------- pledges sent without a token

fn m_loose_pledge(out: transaction.Output, redeemer: SpendAction) -> Bool {
  let loose = t_in(
    t_ref(30),
    t_out(
      t_script(),
      t_pledge_value(),
      InlineDatum(Pledge { note_id: t_nid, pledger: t_bob_base() }),
    ),
  )
  t_spend(
    Pledge { note_id: t_nid, pledger: t_bob_base() },
    redeemer,
    t_ref(30),
    t_tx([loose], [out], assets.zero, []),
  )
}

test a_pledge_sent_without_its_token_goes_back_to_its_sender() {
  m_loose_pledge(
    t_out(t_bob_base(), t_pledge_value(), transaction.NoDatum),
    Release { vault_out: 0 },
  )
}

test m_loose_pledge_fails_to_anyone_else() fail {
  m_loose_pledge(t_release_out(), Release { vault_out: 0 })
}

test m_loose_pledge_cannot_be_seized() fail {
  m_loose_pledge(
    t_out(t_bob_base(), t_pledge_value(), transaction.NoDatum),
    Seize { vault_out: 0 },
  )
}

test m_loose_pledge_fails_with_second_script_input() fail {
  let loose = t_in(
    t_ref(30),
    t_out(
      t_script(),
      t_pledge_value(),
      InlineDatum(Pledge { note_id: t_nid, pledger: t_bob_base() }),
    ),
  )
  t_spend(
    Pledge { note_id: t_nid, pledger: t_bob_base() },
    Release { vault_out: 0 },
    t_ref(30),
    t_tx(
      [loose, t_pledge_in(31)],
      [t_out(t_bob_base(), t_pledge_value(), transaction.NoDatum)],
      assets.zero,
      [],
    ),
  )
}

test m_loose_pledge_fails_minting_own_tokens() fail {
  let loose = t_in(
    t_ref(30),
    t_out(
      t_script(),
      t_pledge_value(),
      InlineDatum(Pledge { note_id: t_nid, pledger: t_bob_base() }),
    ),
  )
  t_spend(
    Pledge { note_id: t_nid, pledger: t_bob_base() },
    Release { vault_out: 0 },
    t_ref(30),
    m_own_mint(
      t_tx(
        [loose],
        [t_out(t_bob_base(), t_pledge_value(), transaction.NoDatum)],
        assets.zero,
        [],
      ),
    ),
  )
}

// ----------------------------------------------------------- ClosePosition

const m_repaid = Active { acc: t_acc, paid: 11000, raised: 10000 }

fn m_close_position_tx(stage: Stage, burned: Int, payout: Int) -> Transaction {
  t_tx(
    [
      t_in(t_ref(0), t_vault_out(10, stage, 1990)),
      t_in(t_ref(1), t_position(t_alice, 4, 0)),
    ],
    [
      t_vault_out(6, stage, 1990 - payout),
      t_out(
        t_key(t_alice),
        t_ada(2000000) |> assets.merge(t_stable_v(payout)),
        transaction.NoDatum,
      ),
    ],
    assets.from_asset(t_units, unit_name(t_nid), -burned),
    [t_alice],
  )
}

fn m_close_position(stage: Stage, tx: Transaction) -> Bool {
  t_spend(t_vault(10, stage), ClosePosition { vault_out: 0 }, t_ref(0), tx)
}

test close_position_after_repayment() {
  // alice holds 4 of 10 units, never claimed: 4 × 199 = 796, units burned.
  m_close_position(m_repaid, m_close_position_tx(m_repaid, 4, 796))
}

test m_close_position_fails_before_repayment() fail {
  let early = Active { acc: t_acc, paid: 10999, raised: 10000 }
  m_close_position(early, m_close_position_tx(early, 4, 796))
}

test m_close_position_fails_without_burning() fail {
  m_close_position(m_repaid, m_close_position_tx(m_repaid, 0, 796))
}

test m_close_position_fails_burning_part() fail {
  m_close_position(m_repaid, m_close_position_tx(m_repaid, 3, 796))
}

test m_close_position_fails_overpaying() fail {
  m_close_position(m_repaid, m_close_position_tx(m_repaid, 4, 797))
}

test m_close_position_fails_without_owner_signature() fail {
  m_close_position(
    m_repaid,
    m_signers(m_close_position_tx(m_repaid, 4, 796), [t_bob]),
  )
}

test m_close_position_fails_paying_someone_else() fail {
  m_close_position(
    m_repaid,
    m_set_out(
      m_close_position_tx(m_repaid, 4, 796),
      1,
      fn(o) { m_addr(o, t_key(t_bob)) },
    ),
  )
}

test m_close_position_fails_without_counting_the_units_out() fail {
  m_close_position(
    m_repaid,
    m_set_out(
      m_close_position_tx(m_repaid, 4, 796),
      0,
      fn(o) { m_datum(o, t_vault(10, m_repaid)) },
    ),
  )
}

test m_close_position_fails_with_second_script_input() fail {
  m_close_position(
    m_repaid,
    m_second_script_input(m_close_position_tx(m_repaid, 4, 796)),
  )
}

test m_close_position_fails_minting_own_tokens() fail {
  m_close_position(m_repaid, m_own_mint(m_close_position_tx(m_repaid, 4, 796)))
}

test m_close_position_fails_for_another_note() fail {
  m_close_position(
    m_repaid,
    m_set_in(
      m_close_position_tx(m_repaid, 4, 796),
      1,
      fn(o) {
        m_datum(
          o,
          Position { note_id: t_bob, owner: t_alice, units: 4, snapshot: 0 },
        )
      },
    ),
  )
}

test m_close_position_fails_with_junk_in_the_holding() fail {
  m_close_position(
    m_repaid,
    m_set_in(
      m_close_position_tx(m_repaid, 4, 796),
      1,
      fn(o) { m_add(o, m_junk()) },
    ),
  )
}

test m_close_position_fails_snapshot_ahead_of_acc() fail {
  // A negative payout would push stable into the vault: still rejected.
  m_close_position(
    m_repaid,
    m_set_in(
      m_close_position_tx(m_repaid, 4, -4),
      1,
      fn(o) {
        m_datum(
          o,
          Position {
            note_id: t_nid,
            owner: t_alice,
            units: 4,
            snapshot: t_acc + scale,
          },
        )
      },
    ),
  )
}

test close_position_after_claiming_needs_no_payment() {
  let tx = m_close_position_tx(m_repaid, 4, 0)
  let tx = m_set_in(
    tx,
    1,
    fn(o) {
      m_datum(
        o,
        Position { note_id: t_nid, owner: t_alice, units: 4, snapshot: t_acc },
      )
    },
  )
  m_close_position(
    m_repaid,
    Transaction { ..tx, outputs: list.take(tx.outputs, 1) },
  )
}

// -------------------------------------------------------------- CloseVault

fn m_close_vault_tx(
  stage: Stage,
  sold: Int,
  pledges: Int,
  from: Int,
) -> Transaction {
  Transaction {
    ..t_tx(
      [
        t_in(
          t_ref(0),
          t_out(
            t_script(),
            t_vault_value(3),
            InlineDatum(
              Vault { note_id: t_nid, terms: t_terms(), sold, stage, pledges },
            ),
          ),
        ),
      ],
      [
        t_out(
          t_key(t_issuer),
          t_ada(2000000) |> assets.merge(t_stable_v(3)),
          transaction.NoDatum,
        ),
      ],
      assets.from_asset(t_own, nft_name(t_nid), -1),
      [t_issuer],
    ),
    validity_range: interval.between(from, from + 100),
  }
}

fn m_close_vault(stage: Stage, sold: Int, pledges: Int, tx: Transaction) -> Bool {
  t_spend(
    Vault { note_id: t_nid, terms: t_terms(), sold, stage, pledges },
    CloseVault,
    t_ref(0),
    tx,
  )
}

test close_vault_of_a_repaid_note() {
  m_close_vault(m_repaid, 0, 0, m_close_vault_tx(m_repaid, 0, 0, t_now))
}

test close_vault_of_a_failed_raise() {
  m_close_vault(Funding, 0, 0, m_close_vault_tx(Funding, 0, 0, 600))
}

test m_close_vault_fails_during_the_raise() fail {
  m_close_vault(Funding, 0, 0, m_close_vault_tx(Funding, 0, 0, 599))
}

test m_close_vault_fails_before_repayment() fail {
  let early = Active { acc: t_acc, paid: 10999, raised: 10000 }
  m_close_vault(early, 0, 0, m_close_vault_tx(early, 0, 0, t_now))
}

test m_close_vault_fails_with_units_outstanding() fail {
  m_close_vault(m_repaid, 1, 0, m_close_vault_tx(m_repaid, 1, 0, t_now))
}

test m_close_vault_fails_with_a_pledge_outstanding() fail {
  // F-02 must not strand a guarantor's collateral: pledges come out first.
  m_close_vault(m_repaid, 0, 1, m_close_vault_tx(m_repaid, 0, 1, t_now))
}

test m_close_vault_fails_without_the_issuer() fail {
  m_close_vault(
    m_repaid,
    0,
    0,
    m_signers(m_close_vault_tx(m_repaid, 0, 0, t_now), [t_bob]),
  )
}

test m_close_vault_fails_keeping_the_nft() fail {
  m_close_vault(
    m_repaid,
    0,
    0,
    Transaction { ..m_close_vault_tx(m_repaid, 0, 0, t_now), mint: assets.zero },
  )
}

test m_close_vault_fails_minting_units() fail {
  m_close_vault(
    m_repaid,
    0,
    0,
    m_units_mint(m_close_vault_tx(m_repaid, 0, 0, t_now)),
  )
}

test m_close_vault_fails_with_second_script_input() fail {
  m_close_vault(
    m_repaid,
    0,
    0,
    m_second_script_input(m_close_vault_tx(m_repaid, 0, 0, t_now)),
  )
}

// -------------------------------------------------------------- Manage mint

test manage_mint_only_beside_a_meridian_spend() {
  let tx = m_close_vault_tx(m_repaid, 0, 0, t_now)
  and {
    t_mint(Manage, tx),
    !t_mint(Manage, Transaction { ..tx, inputs: [] }),
  }
}
