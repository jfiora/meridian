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
| Units | Fungible token `0x01 ‖ note_id`, minted only on `Buy`, burned only on `ClosePosition` | Exact asset name checked everywhere (avoids AST-002: "right policy, wrong token"). |
| Holder state | One **position** UTxO per purchase, holding the units + `snapshot` of the accumulator | No per-holder map in the vault; double-claiming is impossible because the snapshot advances. |
| Distribution | Reward-per-unit accumulator `acc` scaled by `10^12` | O(1) deposits regardless of the number of holders; rounding dust stays in the vault. |
| Reserve | Linear vesting (ContractsLibrary) with `beneficiary = Script(meridian)`, `locker = issuer`, at the vesting script address **tagged with `Script(note_id)` as stake credential** | Investors receive a guaranteed floor that streams into the vault until maturity; issuer can only recover the leftover after `recovery_time`. The tag binds each reserve to exactly one note without storing an output reference (a datum cannot reference the hash of its own transaction). |
| Fees | `issue_fee_bps` (half at close, half at repayment) + `payout_fee_bps` on every deposit, paid into the treasury Smart wallet | Matches the business model; treasury controlled by an M-of-N floor. |
| Compliance | Stage 1: units never leave position UTxOs (no transfers). Stage 2: units become CIP-113 programmable tokens with an allow-list transfer rule. | Keeps the core verifiable first; see §8. |

## 3. Roles

- **Issuer** (`terms.issuer`, a key): creates the note, closes funding, is the vesting `locker`.
- **Investor**: buys units (signs as `owner` of the position), claims, closes their position.
- **Depositor**: anyone. Deposits are permissionless so customer payments can route revenue directly into the vault.
- **Treasury**: the Smart wallet identified by `(treasury_policy, treasury_name)` in Settings.
- **Settings authority**: the `apply_auth` / `propose_auth` of the Settings instance.

## 4. State

### 4.1 Settings (`current` field of the ContractsLibrary `SettingsDatum`)

`ProtocolSettings { treasury_policy, treasury_name, issue_fee_bps, payout_fee_bps }`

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
  },
  sold: Int,
  stage: Funding
       | Active { acc: Int, paid: Int, raised: Int }
}
```

Value: the note NFT, min-ADA, and exactly the stablecoin balance tracked by the
stage (Funding: `sold × unit_price`; Active: undistributed + unclaimed revenue).

### 4.3 Position datum

`Position { note_id, owner: VerificationKeyHash, units: Int, snapshot: Int }`
Value: min-ADA + exactly `units` of `0x01 ‖ note_id`.

## 5. Actions

`SCALE = 10^12`, `cap = raised × cap_bps / 10000`, all divisions floor.

| Action | Script inputs | Rules |
|---|---|---|
| **CreateNote** (mint) | none | Spends `seed`; mints exactly 1 note NFT; vault output with valid terms, `sold = 0`, `Funding`, zero stable; issuer signs; `maturity > now`, `recovery > maturity`. |
| **Buy** `{units, vault_out, position_out}` | vault only | Stage `Funding`; `units > 0`, `sold + units ≤ max_units`; vault stable `+= units × unit_price`; mints exactly `units` unit tokens; position output with `snapshot = 0`, owner signs. |
| **CloseFunding** `{vault_out, reserve_out}` | vault only | Issuer signs; `sold > 0`; `raised = sold × unit_price`; reserve `R = raised × reserve_bps / 10000` locked at `reserve_address = (Script(vesting), stake: Script(note_id))` with `beneficiary = Script(meridian)`, `locker = issuer`, `start = tx lower bound`, `end = maturity`, `recovery = recovery`; treasury receives `≥ raised × issue_fee_bps / 20000`; vault keeps zero stable, stage `Active{0, 0, raised}`. |
| **Deposit** `{amount, vault_out}` | vault only | Stage `Active`, `paid < cap`; `fee = amount × payout_fee_bps / 10000`, `net = amount − fee`, `paid + net ≤ cap`; vault stable `+= net`; `acc += net × SCALE / sold`; treasury receives `≥ fee` (+ the second half of the issue fee when `paid + net = cap`). |
| **PullReserve** `{vault_out}` | vault (+ exactly one vesting UTxO, at this note's `reserve_address`) | Stage `Active`; `pulled = stable(vesting input) − Σ stable(outputs at reserve_address)`; `pulled > 0`; `paid + pulled ≤ cap`; vault stable `+= pulled`, `acc += pulled × SCALE / sold`. The withdraw-0 handler authorizes the vesting claim only alongside a vault `PullReserve`. |
| **Claim** `{vault_out, position_out}` | vault + exactly one position | Owner signs; `payout = units × (acc − snapshot) / SCALE`; vault stable `−= payout`; position continues with `snapshot = acc`; owner's key address receives `≥ payout`. |
| **ClosePosition** | position only | Owner signs; vault (reference input) is `Active`, repaid (`paid = cap`) and `snapshot = acc`; burns exactly `units`. |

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
| Mint units without paying, or mint another note's units | Exact `tokens(mint, own_policy)` check on every action. |
| Fake position (wrong token, wrong amount) | Position must hold exactly `units` of `0x01 ‖ note_id`. |
| Double satisfaction (two vaults / two positions in one tx paying one output) | Exact own-input count per action. |
| Claim someone else's position | Owner signature required. |
| Divert the reserve, or pull another note's reserve into this vault | Withdraw handler requires a vault `PullReserve`; exactly one vesting input, at this note's tagged address; vault must gain exactly what left it. |
| Over-repay / under-pay the fee | `paid + net ≤ cap`; treasury delta checked against Settings. |
| Junk tokens to bloat the vault | Vault output may only hold ADA, the NFT and the note's stablecoin. |
| Issuer stops paying | Reserve keeps streaming to investors until maturity. (On-chain default detection is out of scope for stage 1.) |

## 8. Out of scope / future

- Stage 2: CIP-113 programmable units with allow-list transfers (secondary market between whitelisted wallets).
- On-chain default detection (minimum revenue per 30 days) and maturity enforcement.
- Meridian Pay (customer payment split in one transaction) — already possible because deposits are permissionless.
