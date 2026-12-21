# Meridian — Revenue-Share Note Protocol Specification

> Status: Draft (hackathon) · Source of truth for `on-chain/validators/meridian.ak`
> and the off-chain builders. If code and spec disagree, the spec wins and the
> discrepancy is a bug.

## 1. Summary

A company (the **issuer**) sells a share of its future revenue as **notes**.
Investors buy note **units** with a stablecoin during a funding window. When
the issuer closes funding it receives the raise, minus a protocol fee and a
**reserve** that is locked in ContractsLibrary **linear vesting** with the
note's **vault** as beneficiary. From then on the issuer (or its customers, see
*Meridian Pay*) deposits revenue into the vault; every deposit is split
pro-rata across all units through a reward-per-unit accumulator, and each
investor claims whenever they want. The note is **repaid** once investors have
received `cap_bps / 10000 × raise` (1.10x by default); no further deposits are
accepted after that.

Protocol parameters (fees, treasury) live in a ContractsLibrary **Settings**
UTxO, read as a reference input. Fees are deposited into a ContractsLibrary
**Smart wallet** (M-of-N multisig treasury) in the same transaction.

## 2. Design choices

| Decision | Choice | Rationale |
|---|---|---|
| Script layout | One multi-validator `meridian` (mint + spend + withdraw + publish) | One script hash → one policy, one address, one stake registration for the whole protocol. |
| Note identity | One-shot **note NFT** `0x00 ‖ note_id`, `note_id = blake2b_224(cbor(seed))` | Unique per note by construction (spent seed UTxO). Avoids GH-001 (non-unique ids). |
| Units | Fungible token `0x01 ‖ note_id`, minted only on `Buy`, burned only on `Refund` | Exact asset name checked everywhere (avoids AST-002: "right policy, wrong token"). |
| Holder state | One **position** UTxO per purchase, holding the units + `snapshot` of the accumulator | No per-holder map in the vault; double-claiming is impossible because the snapshot advances. |
| Distribution | Reward-per-unit accumulator `acc` scaled by `10^12` | O(1) deposits regardless of the number of holders; rounding dust stays in the vault. |
| Reserve | Linear vesting (ContractsLibrary) with `beneficiary = Script(meridian)`, `locker = issuer`, at the vesting script address **tagged with `Script(note_id)` as stake credential** | Investors receive a guaranteed floor that streams into the vault until maturity; issuer can only recover the leftover after `recovery_time`. The tag binds each reserve to exactly one note without storing an output reference (a datum cannot reference the hash of its own transaction). |
| Fees | `issue_fee_bps` (half at close, half at repayment) + `payout_fee_bps` on every deposit, paid into the treasury Smart wallet | Matches the business model; treasury controlled by an M-of-N floor. |
| Compliance | Primary market: only allow-listed (KYC'd) investors can buy; the allow-list is a ContractsLibrary Settings UTxO. Units move between positions only through `Transfer`, to allow-listed investors (compliant secondary market). Units are CIP-113 programmable tokens with the same allow-list as their transfer rule. | Enforced on-chain for purchases and transfers; see `cip113.md`. |

## 3. Roles

- **Issuer** (`terms.issuer`, a key): creates the note, closes funding, is the vesting `locker`.
- **Investor**: buys units (signs as `owner` of the position), claims, closes their position.
- **Depositor**: anyone. Deposits are permissionless so customer payments can route revenue directly into the vault.
- **Treasury / trustee**: the Smart wallet identified by `(treasury_policy, treasury_name)` in Settings (a ContractsLibrary M-of-N wallet). Collects fees and, on default, receives the issuer's collateral to liquidate it and deposit the proceeds into the vault.
- **Settings authority**: the `apply_auth` / `propose_auth` of the Settings instance.

## 4. State

### 4.1 Settings (`current` field of the ContractsLibrary `SettingsDatum`)

`ProtocolSettings { treasury_policy, treasury_name, issue_fee_bps, payout_fee_bps, allowlist_policy, allowlist_name, units_policy, plb_hash }`

`units_policy` / `plb_hash`: the CIP-113 programmable-token policy of note units and the Programmable Logic Base they live at (see `spec/cip113.md`).

### 4.1b Investor allow-list (`current` of a second Settings UTxO)

`Allowlist { investors: List<VerificationKeyHash> }` — investors who passed KYC / qualified-investor checks. Changed through the Settings propose → apply flow by its `propose_auth` / `apply_auth` (a key today; any pluggable credential: multisig, DAO).

### 4.2 Vault datum

```
Vault {
  note_id: ByteArray,               -- 28 bytes
  terms: NoteTerms {
    issuer: VerificationKeyHash,
    stable_policy: PolicyId, stable_name: AssetName,
    unit_price: Int,                -- stable per unit, > 0
    max_units: Int,                 -- > 0
    cap_bps: Int,                   -- >= 10000 (11000 = 1.10x)
    reserve_bps: Int,               -- 0 <= reserve_bps < 10000
    maturity: Int,                  -- POSIX ms, > creation time
    recovery: Int,                  -- POSIX ms, > maturity
    funding_deadline: Int,          -- POSIX ms, creation < deadline <= maturity
  },
  sold: Int,
  stage: Funding
       | Active { acc: Int, paid: Int, raised: Int }
}
```

Value: the note NFT, min-ADA, and exactly the stablecoin balance tracked by the
stage (Funding: `sold × unit_price`; Active: undistributed + unclaimed revenue).

### 4.3 Position datum (a CIP-113 holding)

`Position { note_id, owner: VerificationKeyHash, units: Int, snapshot: Int }`
Lives at the Programmable Logic Base with `owner`'s key as stake credential.
Value: min-ADA + exactly `units` of `units_policy ‖ 0x01 ‖ note_id`.

### 4.4 Pledge datum (collateral)

`Pledge { note_id, pledger }` at the Meridian address, where `pledger` is the
full `Address` (payment and stake credential) the collateral goes back to. A
counted pledge also holds one **pledge token** `0x02 ‖ note_id` of the Meridian
policy, minted when the vault counts it (`CreateNote` or `AddPledge`) and burned
when it is released or seized; the vault datum's `pledges` is the number
outstanding, so the vault cannot close while any is (F-02). A UTxO with a
`Pledge` datum but no token was never counted: it only goes back to its pledger.
Value: any assets pledged (tokenized vehicles, stablecoin, ADA). Anyone may
pledge (the issuer or a third-party guarantor); a pledge is only ever returned
in full to its `pledger` or seized into the trustee. The off-chain builders
only write key addresses as `pledger`, so the collateral can always be received.

## 5. Actions

`SCALE = 10^12`, `cap = raised × cap_bps / 10000`, all divisions floor.

| Action | Script inputs | Rules |
|---|---|---|
| **CreateNote** (mint) | none | Spends `seed`; mints exactly 1 note NFT; vault output with valid terms, `sold = 0`, `Funding`, zero stable; issuer signs; `now < funding_deadline <= maturity < recovery`. Company data (name, sector, revenue, description) travels as transaction metadata (label 2026), not in the datum. |
| **Buy** `{units, vault_out, position_out}` | vault only | Stage `Funding`; **owner is on the allow-list** (reference input identified by the NFT named in Settings); tx valid only before `funding_deadline` (finite upper bound ≤ deadline); `units > 0`, `sold + units ≤ max_units`; vault stable `+= units × unit_price`; mints exactly `units` unit tokens; position output with `snapshot = 0`, owner signs. |
| **CloseFunding** `{vault_out, reserve_out}` | vault only | Issuer signs; valid only before `funding_deadline`; `sold > 0` (there is no minimum raise: the issuer may close below `max_units`); `raised = sold × unit_price`; reserve `R = raised × reserve_bps / 10000` locked at `reserve_address = (Script(vesting), stake: Script(note_id))` with `beneficiary = Script(meridian)`, `locker = issuer`, `start = tx lower bound`, `end = maturity`, `recovery = recovery`; treasury receives `≥ raised × issue_fee_bps / 20000`; vault keeps zero stable, stage `Active{0, 0, raised}`. |
| **Deposit** `{amount, vault_out}` | vault only | Stage `Active`, `paid < cap`; `fee = amount × payout_fee_bps / 10000`, `net = amount − fee`, `paid + net ≤ cap`; vault stable `+= net`; `acc += net × SCALE / sold`; treasury receives `≥ fee` (+ the second half of the issue fee when `paid + net = cap`). |
| **PullReserve** `{vault_out}` | vault (+ exactly one vesting UTxO, at this note's `reserve_address`) | Stage `Active`; `pulled = stable(vesting input) − Σ stable(outputs at reserve_address)`; `pulled > 0`; `paid + pulled ≤ cap`; vault stable `+= pulled`, `acc += pulled × SCALE / sold`. The withdraw-0 handler authorizes the vesting claim only alongside a vault `PullReserve`. |
| **Claim** `{vault_out, position_out}` | vault + exactly one position | Owner signs; `payout = units × (acc − snapshot) / SCALE`; vault stable `−= payout`; position continues with `snapshot = acc`; owner's key address receives `≥ payout`. |
| **Refund** `{vault_out, position_out = -1}` | vault + exactly one position | Stage still `Funding` and `now ≥ funding_deadline` (never closed); owner signs; burns exactly the position's `units`; vault pays `units × unit_price` to the owner's key, `sold −= units`. No funds can be stuck in an abandoned raise. |
| **Transfer** `{units, to, new_out, keep_out}` | position only | Owner signs; `0 < units ≤ position.units`; **`to` is on the allow-list**; new position `{note_id, to, units, snapshot}` (same snapshot: unclaimed revenue travels with the units); the rest, if any, stays with the owner at `keep_out`; no mint. Compliant secondary market. |
| **AddPledge** `{vault_out, pledge_out}` | vault only | Anyone. Vault continues unchanged except `pledges + 1`; mints exactly one pledge token into a counted pledge output next to the vault (this note, key-address pledger, no reference script). |
| **ClosePosition** `{vault_out}` | vault + exactly one holding | Stage `Active` with `paid ≥ cap`; owner signs; pays `units × (acc − snapshot) / SCALE` to the owner's key; burns exactly the holding's units; `sold −= units`. Frees the holding's min-ADA (F-02). |
| **CloseVault** | vault only | `sold = 0`, `pledges = 0`, and `Active` with `paid ≥ cap` or `Funding` with `now ≥ funding_deadline`; issuer signs; burns the NFT. The vault's min-ADA and rounding dust go to the issuer (F-02). |
| **Release** `{vault_out}` | exactly one pledge (+ its vault) | Vault of `note_id` spent alongside (found by its NFT), continuing with `pledges − 1` while the pledge token is burned; vault `Active` with `paid ≥ cap`, or still `Funding` with `now ≥ funding_deadline` (failed raise); an output at exactly the pledge's `pledger` address holds at least every asset of the pledge. No note units minted or burned. Permissionless: the collateral can only go back to whoever posted it. |
| **Seize** `{vault_out}` | exactly one pledge (+ its vault) | Vault as reference input is `Active`, `paid < cap` and `now ≥ recovery` (default); the trustee Smart wallet's continuing output gains at least the pledge's whole value (every asset). No note units minted or burned. Permissionless: anyone can trigger it, nobody can divert it. |

Every action fixes the exact number of `meridian` script inputs and the exact
`meridian` mint, so no two validations can be satisfied by the same output.

## 6. Invariants

- **I1** At most one note NFT per `note_id`; the vault UTxO always holds it.
- **I2** Units outstanding = `sold`; units exist only inside position UTxOs.
- **I3** `Σ payouts + vault stable = Σ net deposits + Σ pulled reserve` (no value created or lost, up to rounding dust that stays in the vault).
- **I4** A position can never claim the same accumulator range twice (`snapshot` only moves forward to `acc`).
- **I5** `paid ≤ cap` at all times.
- **I6** The reserve can only move into the vault (or back to the issuer after `recovery`, via vesting `Cancel`).

## 7. Threat model (checked by adversarial tests)

| Attack | Defence |
|---|---|
| Forge a note / reuse an id | One-shot NFT bound to a spent seed (I1). |
| Mint units without paying, or mint another note's units | The units policy mints or burns only alongside a vault `Buy` or `Refund`, which fix the exact units; every other action, pledges included, requires an empty units mint. |
| Fake position (wrong token, wrong amount) | Position must hold exactly `units` of `0x01 ‖ note_id`. |
| Double satisfaction (two vaults / two positions in one tx paying one output) | Exact own-input count per action. |
| Claim someone else's position | Owner signature required. |
| Divert the reserve, or pull another note's reserve into this vault | Withdraw handler requires a vault `PullReserve`; exactly one vesting input, at this note's tagged address; vault must gain exactly what left it. |
| Over-repay / under-pay the fee | `paid + net ≤ cap`; treasury delta checked against Settings. |
| Non-KYC'd buyer / forged allow-list | Buy requires the owner on the allow-list read from the Settings UTxO whose NFT the protocol Settings names. |
| Issuer never closes the raise (funds stuck) | `funding_deadline`: buys and close only before it, refunds only after it. |
| Selling units to a non-KYC'd wallet, or resetting a snapshot to claim twice | Transfer requires the recipient on the allow-list and copies the snapshot verbatim. |
| Junk tokens to bloat the vault | Vault output may only hold ADA, the NFT and the note's stablecoin. |
| Issuer stops paying | Reserve keeps streaming to investors until maturity; after `recovery` with the cap unpaid the collateral is seized into the trustee. |
| Issuer pulls collateral early | Release only with the cap repaid or after a failed raise. |
| Issuer keeps a guarantor's collateral | Release pays the whole pledge to the `pledger` recorded in its datum, nobody else. |
| Seize into an attacker's wallet, or one treasury top-up covering two pledges | Seize checks the trustee's NFT-identified output gains the full pledge; one pledge per tx. |

## 8. Out of scope / future

- Collateral as CIP-113 tokens (a tokenized fleet whose third-party logic is the trustee), so seizure needs no escrow UTxO.
- Allow-list scale: one Settings UTxO holds the whole list (~50 investors with 10 ADA of min-UTxO, since a proposal carries the current and next lists). Beyond that, a Merkle-Patricia-Forestry root or an on-chain linked list (Anastasia Labs design patterns) with membership proofs.
- Finer default detection (minimum revenue per 30 days) instead of the single `recovery` date.
- Meridian Pay (customer payment split in one transaction) — already possible because deposits are permissionless.
