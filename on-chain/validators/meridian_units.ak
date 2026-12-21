//// Meridian's CIP-113 module: note units are programmable tokens governed by
//// the Cardano Foundation CIP-113 core. These two withdraw-0 validators are
//// the credentials Meridian registers in its registry node (spec/cip113.md):
////
////   units_issuance — minting_logic_script and third_party_logic_script
////   units_transfer — transfer_logic_script (the investor allow-list)

use aiken/collection/dict
use aiken/collection/list
use aiken/crypto.{ScriptHash, VerificationKeyHash}
use cardano/address.{Credential, Script}
use cardano/assets.{AssetName, PolicyId}
use cardano/certificate.{Certificate, RegisterCredential}
use cardano/transaction.{InlineDatum, Spend, Transaction, find_input}
use contracts_library/settings/types as settings_types
use meridian/checks.{
  allowlisted, holding_ok, read_settings, signed, unit_inputs,
}
use meridian/types.{
  Admin, Buy, Claim, ClosePosition, IssuanceAction, MeridianDatum, MintBurn,
  Position, Refund, SpendAction,
}

/// Issuance / lifecycle authority of the units policy.
///
/// CIP-113 calls this credential on every mint and burn, on registration, on
/// registry-node updates and (registered as third_party_logic_script) on
/// third-party actions. It must tell those contexts apart: a mint/burn is only
/// allowed alongside a Meridian `Buy` or `Refund` (the vault fixes the exact
/// units; no other Meridian action, nor a pledge, may move the supply) and never in a transaction that touches the registry; everything else needs the
/// protocol admin's signature.
validator units_issuance(
  admin: VerificationKeyHash,
  meridian_hash: ScriptHash,
  registry_cs: PolicyId,
) {
  withdraw(redeemer: IssuanceAction, _credential: Credential, tx: Transaction) {
    when redeemer is {
      Admin -> signed(tx, admin)
      MintBurn -> and {
          meridian_spend(tx, meridian_hash, changes_supply),
          dict.is_empty(assets.tokens(tx.mint, registry_cs)),
          !list.any(
            tx.inputs,
            fn(i) { dict.size(assets.tokens(i.output.value, registry_cs)) > 0 },
          ),
        }
    }
  }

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

/// Transfer logic of the units policy: the compliant secondary market.
///
/// An owner-initiated CIP-113 transfer of note units is allowed when the single
/// holding spent is re-split into holdings that all carry the same note and
/// accumulator snapshot (no double claims) and are each owned by an
/// allow-listed (KYC'd) investor. When a Meridian vault is settling the holding
/// (Claim advances its snapshot, Refund burns it), the vault validates it.
validator units_transfer(
  settings_policy: PolicyId,
  settings_name: AssetName,
  meridian_hash: ScriptHash,
) {
  withdraw(_redeemer: Data, _credential: Credential, tx: Transaction) {
    let settings = read_settings(tx, settings_policy, settings_name)
    if meridian_spend(tx, meridian_hash, settles_holding) {
      True
    } else {
      expect [input] = unit_inputs(tx, settings)
      expect InlineDatum(raw) = input.output.datum
      expect Position { note_id, snapshot, .. }: MeridianDatum = raw
      list.all(
        tx.outputs,
        fn(o) {
          if dict.size(assets.tokens(o.value, settings.units_policy)) == 0 {
            True
          } else {
            expect InlineDatum(out_raw) = o.datum
            expect  
                Position { note_id: n, owner, units, snapshot: s }: MeridianDatum
              = out_raw
            and {
              n == note_id,
              s == snapshot,
              allowlisted(tx, settings, owner),
              holding_ok(o, settings, note_id, owner, units),
            }
          }
        },
      )
    }
  }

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

/// The vault actions that mint (Buy) or burn (Refund, ClosePosition) note units.
fn changes_supply(action: SpendAction) -> Bool {
  when action is {
    Buy { .. } | Refund { .. } | ClosePosition { .. } -> True
    _ -> False
  }
}

/// The vault actions that settle a holding: Claim, Refund or ClosePosition.
fn settles_holding(action: SpendAction) -> Bool {
  when action is {
    Claim { .. } | Refund { .. } | ClosePosition { .. } -> True
    _ -> False
  }
}

/// A Meridian UTxO is spent in this transaction with an action that `allowed`
/// accepts. Meridian itself rejects vault actions on a pledge.
fn meridian_spend(
  tx: Transaction,
  meridian_hash: ScriptHash,
  allowed: fn(SpendAction) -> Bool,
) -> Bool {
  list.any(
    tx.redeemers,
    fn(Pair(purpose, raw)) {
      when purpose is {
        Spend(ref) ->
          when find_input(tx.inputs, ref) is {
            Some(input) ->
              if input.output.address.payment_credential == Script(
                meridian_hash,
              ) {
                expect action: SpendAction = raw
                allowed(action)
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

// ====================================================================== TESTS

const u_admin = #"99999999999999999999999999999999999999999999999999999999"

const u_meridian = #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const u_registry = #"e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5e5"

const u_settings = #"c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1"

const u_allow = #"a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1"

const u_units = #"c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7c7"

const u_plb = #"b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7b7"

const u_name = "settings"

const u_alice = #"22222222222222222222222222222222222222222222222222222222"

const u_bob = #"33333333333333333333333333333333333333333333333333333333"

const u_note = #"44444444444444444444444444444444444444444444444444444444"

const u_other_note = #"45454545454545454545454545454545454545454545454545454545"

fn u_ref(i: Int) -> transaction.OutputReference {
  transaction.OutputReference {
    transaction_id: #"0000000000000000000000000000000000000000000000000000000000000000",
    output_index: i,
  }
}

fn u_out(addr: address.Address, value: assets.Assets, datum: transaction.Datum) {
  transaction.Output { address: addr, value, datum, reference_script: None }
}

fn u_in(i: Int, o: transaction.Output) -> transaction.Input {
  transaction.Input { output_reference: u_ref(i), output: o }
}

fn u_settings_inputs(investors: List<ByteArray>) -> List<transaction.Input> {
  let settings: Data = types.ProtocolSettings {
    treasury_policy: #"d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1",
    treasury_name: "treasury",
    issue_fee_bps: 150,
    payout_fee_bps: 50,
    allowlist_policy: u_allow,
    allowlist_name: u_name,
    units_policy: u_units,
    plb_hash: u_plb,
  }
  let list_value: Data = types.Allowlist { investors }
  let wrap = fn(current: Data) {
    let d: Data = settings_types.SettingsDatum {
      current,
      next: None,
      next_apply: None,
    }
    d
  }
  [
    u_in(
      50,
      u_out(
        address.from_script(u_settings),
        assets.from_asset(u_settings, u_name, 1),
        InlineDatum(wrap(settings)),
      ),
    ),
    u_in(
      51,
      u_out(
        address.from_script(u_allow),
        assets.from_asset(u_allow, u_name, 1),
        InlineDatum(wrap(list_value)),
      ),
    ),
  ]
}

fn u_plb_address(owner: ByteArray) -> address.Address {
  address.Address {
    payment_credential: Script(u_plb),
    stake_credential: Some(address.Inline(address.VerificationKey(owner))),
  }
}

fn u_holding(note: ByteArray, owner: ByteArray, units: Int, snapshot: Int) {
  u_out(
    u_plb_address(owner),
    assets.from_lovelace(2000000)
      |> assets.merge(assets.from_asset(u_units, types.unit_name(note), units)),
    InlineDatum(Position { note_id: note, owner, units, snapshot }),
  )
}

fn u_tx(
  inputs: List<transaction.Input>,
  outputs: List<transaction.Output>,
  investors: List<ByteArray>,
) -> Transaction {
  Transaction {
    ..transaction.placeholder,
    inputs,
    outputs,
    reference_inputs: u_settings_inputs(investors),
    extra_signatories: [u_alice],
  }
}

fn u_transfer(tx: Transaction) -> Bool {
  units_transfer.withdraw(
    u_settings,
    u_name,
    u_meridian,
    Void,
    Script(u_meridian),
    tx,
  )
}

fn u_issue(redeemer: IssuanceAction, tx: Transaction) -> Bool {
  units_issuance.withdraw(
    u_admin,
    u_meridian,
    u_registry,
    redeemer,
    Script(u_meridian),
    tx,
  )
}

// ------------------------------------------------------------- units_issuance

test issuance_admin_actions_need_the_admin() {
  let tx = u_tx([], [], [])
  and {
    !u_issue(Admin, tx),
    u_issue(Admin, Transaction { ..tx, extra_signatories: [u_admin] }),
  }
}

/// A transaction spending one Meridian UTxO with `action`.
fn u_vault_tx(action: SpendAction) -> Transaction {
  let vault = u_in(
    0,
    u_out(
      address.from_script(u_meridian),
      assets.from_lovelace(3000000),
      transaction.NoDatum,
    ),
  )
  let raw: Data = action
  Transaction {
    ..u_tx([vault], [], []),
    redeemers: [Pair(Spend(u_ref(0)), raw)],
  }
}

const u_buy = Buy { units: 1, vault_out: 0, position_out: 1 }

test issuance_mint_burn_alongside_buy_or_refund() {
  and {
    u_issue(MintBurn, u_vault_tx(u_buy)),
    u_issue(MintBurn, u_vault_tx(Refund { vault_out: 0, position_out: -1 })),
  }
}

test issuance_mint_burn_needs_a_meridian_action() {
  !u_issue(MintBurn, u_tx([], [], []))
}

test issuance_mint_burn_not_alongside_other_actions() {
  let rejected = fn(action) { !u_issue(MintBurn, u_vault_tx(action)) }
  and {
    rejected(types.Release { vault_out: 0 }),
    rejected(types.Seize { vault_out: 0 }),
    rejected(types.AddPledge { vault_out: 0, pledge_out: 1 }),
    rejected(types.CloseVault),
    rejected(types.CloseFunding { vault_out: 0, reserve_out: 1 }),
    rejected(types.Deposit { amount: 1, vault_out: 0 }),
    rejected(types.PullReserve { vault_out: 0 }),
    rejected(Claim { vault_out: 0, position_out: 1 }),
  }
}

test issuance_mint_burn_never_touches_the_registry() {
  // A registry-node update (which could swap the transfer logic) piggybacking
  // on a legit vault action must need the admin.
  let tx = u_vault_tx(u_buy)
  let node = u_in(
    1,
    u_out(
      address.from_script(u_registry),
      assets.from_asset(u_registry, u_units, 1),
      transaction.NoDatum,
    ),
  )
  and {
    !u_issue(MintBurn, Transaction { ..tx, inputs: [node, ..tx.inputs] }),
    !u_issue(
      MintBurn,
      Transaction { ..tx, mint: assets.from_asset(u_registry, u_units, 1) },
    ),
  }
}

// ------------------------------------------------------------- units_transfer

test transfer_to_allowlisted_investors_with_split() {
  // Alice (KYC'd) moves 1 of her 4 units to herself at another holding: allowed.
  u_transfer(
    u_tx(
      [u_in(1, u_holding(u_note, u_alice, 4, 7))],
      [u_holding(u_note, u_alice, 3, 7), u_holding(u_note, u_alice, 1, 7)],
      [u_alice],
    ),
  )
}

test transfer_fails_to_a_non_allowlisted_wallet() {
  !u_transfer(
    u_tx(
      [u_in(1, u_holding(u_note, u_alice, 4, 7))],
      [u_holding(u_note, u_bob, 4, 7)],
      [u_alice],
    ),
  )
}

test transfer_fails_resetting_the_snapshot() {
  !u_transfer(
    u_tx(
      [u_in(1, u_holding(u_note, u_alice, 4, 7))],
      [u_holding(u_note, u_alice, 4, 0)],
      [u_alice],
    ),
  )
}

test transfer_fails_relabelling_the_note() {
  !u_transfer(
    u_tx(
      [u_in(1, u_holding(u_note, u_alice, 4, 7))],
      [u_holding(u_other_note, u_alice, 4, 7)],
      [u_alice],
    ),
  )
}

test transfer_fails_with_a_holding_owned_by_another_key() {
  // Datum says Alice, but the PLB address (CIP-113 owner) is Bob's.
  let o = u_holding(u_note, u_alice, 4, 7)
  !u_transfer(
    u_tx(
      [u_in(1, u_holding(u_note, u_alice, 4, 7))],
      [transaction.Output { ..o, address: u_plb_address(u_bob) }],
      [u_alice, u_bob],
    ),
  )
}

test transfer_fails_merging_two_holdings() fail {
  u_transfer(
    u_tx(
      [
        u_in(1, u_holding(u_note, u_alice, 4, 7)),
        u_in(2, u_holding(u_note, u_alice, 2, 0)),
      ],
      [u_holding(u_note, u_alice, 6, 7)],
      [u_alice],
    ),
  )
}

test transfer_defers_to_a_vault_claim() {
  // During a Claim the vault validates the snapshot advance and the payout.
  let vault = u_in(
    0,
    u_out(
      address.from_script(u_meridian),
      assets.from_lovelace(3000000),
      transaction.NoDatum,
    ),
  )
  let claim: Data = Claim { vault_out: 0, position_out: 1 }
  let tx = u_tx(
    [vault, u_in(1, u_holding(u_note, u_alice, 4, 0))],
    [u_holding(u_note, u_alice, 4, 7)],
    [u_alice],
  )
  u_transfer(Transaction { ..tx, redeemers: [Pair(Spend(u_ref(0)), claim)] })
}

// ------------------------------------------------------- mutation killers

test m_transfer_with_a_plain_change_output() {
  // Outputs without units (change) are not holdings and need no datum.
  u_transfer(
    u_tx(
      [u_in(1, u_holding(u_note, u_alice, 4, 7))],
      [
        u_holding(u_note, u_alice, 4, 7),
        u_out(
          address.from_verification_key(u_alice),
          assets.from_lovelace(1000000),
          transaction.NoDatum,
        ),
      ],
      [u_alice],
    ),
  )
}

test m_transfer_fails_relabelling_the_note() fail {
  // Same tokens, but the holding's datum claims another note.
  u_transfer(
    u_tx(
      [u_in(1, u_holding(u_note, u_alice, 4, 7))],
      [
        u_out(
          u_plb_address(u_alice),
          assets.from_lovelace(2000000)
            |> assets.merge(
                assets.from_asset(u_units, types.unit_name(u_note), 4),
              ),
          InlineDatum(
            Position {
              note_id: u_other_note,
              owner: u_alice,
              units: 4,
              snapshot: 7,
            },
          ),
        ),
      ],
      [u_alice],
    ),
  )
}
