//// Meridian on-chain types. See spec/meridian.md §4–§5.

use aiken/crypto.{VerificationKeyHash}
use aiken/primitive/bytearray
use cardano/address.{Address, Inline, Script}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{OutputReference}

/// Fixed-point scale of the reward-per-unit accumulator.
pub const scale = 1000000000000

/// Basis-point denominator.
pub const bps = 10000

/// Max distance between a reserve's vesting start and the tx lower bound.
pub const max_start_skew = 3600000

/// The `current` value of the protocol's ContractsLibrary Settings UTxO.
pub type ProtocolSettings {
  treasury_policy: PolicyId,
  treasury_name: AssetName,
  issue_fee_bps: Int,
  payout_fee_bps: Int,
  /// The Settings instance holding the investor allow-list (KYC'd investors).
  allowlist_policy: PolicyId,
  allowlist_name: AssetName,
  /// CIP-113: the programmable policy of note units (issuance_mint applied
  /// with Meridian's issuance logic) and the Programmable Logic Base hash.
  units_policy: PolicyId,
  plb_hash: ByteArray,
}

/// The `current` value of the allow-list Settings UTxO: investors who passed
/// KYC / qualified-investor checks. Only they can buy note units.
pub type Allowlist {
  investors: List<VerificationKeyHash>,
}

pub type NoteTerms {
  issuer: VerificationKeyHash,
  stable_policy: PolicyId,
  stable_name: AssetName,
  unit_price: Int,
  max_units: Int,
  cap_bps: Int,
  reserve_bps: Int,
  maturity: Int,
  recovery: Int,
  /// Buys and CloseFunding must happen before this; after it, a note still
  /// in Funding can be refunded by its investors (no funds stuck forever).
  funding_deadline: Int,
}

pub type Stage {
  Funding
  Active { acc: Int, paid: Int, raised: Int }
}

pub type MeridianDatum {
  /// `pledges`: collateral pledges outstanding (each holds one pledge token);
  /// the vault can only be closed once none is left.
  Vault {
    note_id: ByteArray,
    terms: NoteTerms,
    sold: Int,
    stage: Stage,
    pledges: Int,
  }
  Position {
    note_id: ByteArray,
    owner: VerificationKeyHash,
    units: Int,
    snapshot: Int,
  }
  /// Collateral pledged for a note (any assets, e.g. tokenized fleet
  /// vehicles), by the issuer or a third-party guarantor. Returned to
  /// `pledger` once the note is repaid (or its raise failed); seized into the
  /// trustee (treasury M-of-N) after `recovery` if the note is in default.
  Pledge { note_id: ByteArray, pledger: Address }
}

pub type SpendAction {
  Buy { units: Int, vault_out: Int, position_out: Int }
  CloseFunding { vault_out: Int, reserve_out: Int }
  Deposit { amount: Int, vault_out: Int }
  PullReserve { vault_out: Int }
  Claim { vault_out: Int, position_out: Int }
  /// After full repayment: pay what is owed and burn the holding's units,
  /// freeing its min-ADA (F-02).
  ClosePosition { vault_out: Int }
  Refund { vault_out: Int, position_out: Int }
  /// Move `units` of a position to `to` (an allow-listed investor). The rest,
  /// if any, stays with the owner at `keep_out`.
  Transfer {
    units: Int,
    to: VerificationKeyHash,
    new_out: Int,
    keep_out: Option<Int>,
  }
  /// Pledge: back to its pledger after full repayment (or a raise that failed).
  /// The vault is spent alongside (`vault_out`), its pledge count decremented.
  Release { vault_out: Int }
  /// Pledge: into the trustee after `recovery` with the cap unpaid (default).
  Seize { vault_out: Int }
  /// Vault: add a counted pledge (mints its pledge token).
  AddPledge { vault_out: Int, pledge_out: Int }
  /// Vault: a finished note with no units and no pledges left; burns the NFT
  /// and frees the vault's min-ADA and rounding dust to the issuer (F-02).
  CloseVault
}

pub type MintAction {
  CreateNote { seed: OutputReference, vault_out: Int }
  Units
  /// Mint or burn pledge tokens, or burn a note NFT: only alongside a spend of
  /// a Meridian UTxO, whose validator fixes the exact `meridian` mint.
  Manage
}

/// Redeemer of Meridian's CIP-113 issuance logic (withdraw-0).
pub type IssuanceAction {
  /// Registry insert / node update / third-party action: the admin signs.
  Admin
  /// Mint or burn note units alongside a Meridian vault action.
  MintBurn
}

/// Asset name of a note's NFT: 0x00 ‖ note_id.
pub fn nft_name(note_id: ByteArray) -> AssetName {
  bytearray.push(note_id, 0)
}

/// Asset name of a note's fungible units: 0x01 ‖ note_id.
pub fn unit_name(note_id: ByteArray) -> AssetName {
  bytearray.push(note_id, 1)
}

/// Asset name of a note's pledge token: 0x02 ‖ note_id. One in each counted
/// pledge, so the vault knows how many are outstanding.
pub fn pledge_name(note_id: ByteArray) -> AssetName {
  bytearray.push(note_id, 2)
}

/// Investors' repayment target.
pub fn cap_of(terms: NoteTerms, raised: Int) -> Int {
  raised * terms.cap_bps / bps
}

/// The address of a note's reserve: the ContractsLibrary vesting script,
/// tagged with the note id as its stake credential so it is bound to exactly
/// one note (spec §5).
pub fn reserve_address(vesting_hash: ByteArray, note_id: ByteArray) -> Address {
  Address {
    payment_credential: Script(vesting_hash),
    stake_credential: Some(Inline(Script(note_id))),
  }
}
