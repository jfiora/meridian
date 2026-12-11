# Meridian — revenue-backed notes on Cardano

**A company sells a share of its future revenue as on-chain notes. Investors fund
it in a stablecoin, every revenue deposit is split pro-rata automatically, a
reserve held back at the raise streams to investors until maturity, and the
issuer's pledged collateral (e.g. tokenized vehicles) goes to a trustee if it
defaults. Note units are CIP-113 programmable tokens that only KYC'd investors
can hold.**

Built for the Cardano DevX Hackathon (Dec 2026) on **cardano-init** and
**ContractsLibrary**.

```
Issuer ──CreateNote──▶ Vault (note NFT, terms)
Issuer ──Pledge──────▶ collateral UTxO bound to the note (any assets)
Investors ──Buy──────▶ Vault + CIP-113 holdings (note units) — allow-listed (KYC'd) only,
                        before the funding deadline
Investors ──Refund───▶ raise never closed by the deadline → money back, units burned
Issuer ──CloseFunding─▶ raise − fee − reserve → issuer
                        reserve ─▶ ContractsLibrary Vesting (beneficiary = Meridian)
                        ½ issue fee ─▶ treasury (ContractsLibrary Smart wallet)
Anyone ──Deposit─────▶ revenue into the Vault, 0.5% fee → treasury,
                        accumulator += net / units
Holder ──Claim───────▶ units × (acc − snapshot), snapshot := acc
Anyone ──PullReserve─▶ vested reserve → Vault, distributed like revenue
Holder ──transfer────▶ units move only to allow-listed investors (CIP-113 transfer logic)
Issuer ──Release─────▶ collateral back once the cap is repaid (or the raise failed)
Anyone ──Seize───────▶ after `recovery` with the cap unpaid: collateral → trustee
                        (M-of-N Smart wallet), which liquidates and deposits for investors
```

Repayment stops at the cap (1.10× the raise by default). The full protocol is
specified in [`spec/meridian.md`](spec/meridian.md): state, actions,
invariants and threat model. **The spec is the source of truth.**

## ContractsLibrary composition

| Module | Used for |
|---|---|
| **Linear vesting** | The issuer's reserve. Beneficiary is the Meridian script (authorized by withdraw-0 only alongside a vault `PullReserve`), locker is the issuer, who can recover leftovers only after `recovery`. The reserve address is tagged with the note id as stake credential, binding each reserve to exactly one note. |
| **Settings** | Three instances: protocol parameters (`issue_fee_bps`, `payout_fee_bps`, treasury, allow-list) read as a reference input; the **investor allow-list** (KYC'd investors, changed via propose → apply); the treasury's M-of-N config. |
| **Smart wallet** | The treasury and default trustee: fees, and seized collateral on default, are added with the wallet's `Deposit` action in the same transaction; spending needs the M-of-N floor. |

Validators import `VestingDatum`/`VestedAsset` and `SettingsDatum` from
`contracts-library-aiken` v0.2.0; off-chain uses `@contracts-library/meshjs`
v0.2.0 (`vestingDatumToData`, `claimRedeemer`, `launchParts`,
`walletMintParts`, `walletDepositParts`, `registerWithdrawalScript`, …).

## Repository

```
on-chain/    Aiken: validators/meridian.ak (mint + spend + withdraw + publish), lib/meridian/
off-chain/   MeshJS: src/meridian.ts (builders), deploy.ts, demo.ts, e2e test
devnet/      Yaci DevKit: ephemeral devnet for `just test`
frontend/    Minimal web UI (CIP-30 wallet, preprod)
landing/     Marketing landing site (Vite, React, TypeScript)
spec/        Protocol specification
blueprint/   CIP-57 blueprint (built from on-chain)
brand/       Meridian brand kit: logos, design tokens, templates (see brand/README.md)
```

## Brand

Logos, colors, type and templates live in [`brand/`](brand/README.md). Use those files; never retype the wordmark.

## Build and test

Requirements: `cardano-init doctor` lists them (Aiken 1.1.24, Node 22+, just, yaci-devkit).

```bash
just build   # on-chain + off-chain
just test    # Aiken tests, off-chain unit tests, then a full-lifecycle e2e on a fresh Yaci devnet
```

- **On-chain:** 64 tests: 54 for the Meridian validator (happy paths for every
  action + adversarial cases: forged notes, wrong or extra units, double
  satisfaction, unsigned claims, cap overflow, junk tokens, foreign reserves,
  non-allow-listed buyers, forged allow-lists, buys/closes after the deadline,
  refund abuse, early collateral release, seizure before `recovery` or short to
  the trustee, two pledges in one tx), a property test of the accumulator (never
  overpays, dust < 3 base units), and 10 for the CIP-113 issuance and transfer
  logic.
- **E2E (devnet):** deploy the CIP-113 core and Meridian → create a note pledging
  two tokenized trucks → two investors buy (units minted as CIP-113 tokens) →
  close funding → deposit → both claim pro-rata → reserve streams into the vault
  → claim again → Bob sells units to Alice, a sale to a non-KYC'd wallet is
  rejected; then a non-allow-listed investor is rejected, added to the allow-list
  (Settings propose → apply), buys, is refunded after the deadline (units burned)
  and the issuer releases that note's collateral; finally, past `recovery`, the
  first note's trucks are seized into the trustee.

## Security model

| Risk | Defence (details in [spec §7](spec/meridian.md)) |
|---|---|
| Unverified investors | Buy requires the owner on the on-chain allow-list (Settings UTxO identified by the NFT the protocol Settings names) |
| Funds stuck in an abandoned raise | `funding_deadline`: buy/close only before it, `Refund` after it |
| Issuer stops paying | Reserve streams to investors until maturity (ContractsLibrary Vesting); after `recovery` the pledged collateral is seized into the M-of-N trustee, permissionlessly |
| Issuer takes the collateral back early | `Release` only with the cap repaid (or a failed raise) and the issuer's signature |
| Units sold to a non-KYC'd wallet | CIP-113 transfer logic: every move of units must land with an allow-listed key, snapshot unchanged |
| Forged notes / units, double satisfaction, foreign reserves | One-shot NFT, exact mint checks, exact script-input counts, reserve bound to the note by a tagged address |
| Fee evasion | Treasury (Smart wallet) delta checked against Settings on every close/deposit |

> If your shell exports `NODE_ENV=production`, prefix commands with `NODE_ENV=`
> so npm installs dev dependencies.

## Run the demo

```bash
cd off-chain
cp .env.example .env.local   # MNEMONIC + DEMETER_API_KEY (Blockfrost port) or BLOCKFROST_PROJECT_ID
just demo-setup              # once: funds accounts #1/#2, mints test USDCx, deploys the protocol
just demo                    # the $250k note story, with explorer links
```

One mnemonic drives three accounts (#0 issuer, #1 Alice, #2 Bob); only #0
needs tADA from the faucet. `npx tsx src/wallets.ts` shows them and their
balances. The same commands work against a local devnet started with
`just -f devnet/Justfile dev`.

## Frontend

```bash
cp frontend/.env.example frontend/.env.local   # set a Blockfrost project id, Demeter Blockfrost key or Koios token
just -f frontend/Justfile dev            # http://localhost:5173 — connect Lace/Eternl on preprod
```

## Preprod deployment

| | |
|---|---|
| Meridian script hash = **note NFT policy id** | `3cedb0d4fd820972681fba216e9344ba2a8f9b6bf48b516e843968b1` |
| Meridian address (vaults & collateral pledges) | `addr_test1wq7wmvx5lkpqjungr7azzm5ngjaz4rumd06gk5twssuk3vg6cqtnu` |
| Vesting script hash (ContractsLibrary v0.2.0) | `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1` |
| Settings policy id / token name | `c018c5f66233daeae65612f66770a2ff9b4c93877cd07b2a16d61a8d` / `73657474696e6773` |
| Settings address | `addr_test1wrqp330kvgea46hx2cf0vems5tleknynsa7dq7e2zmtp4rgqrqyd7` |
| Treasury / trustee (Smart wallet) policy id / token name | `80054e54b79ff6c6b9f21c19ca1710919a4f217557831dc0e9d5dbe2` / `7472656173757279` |
| Treasury / trustee address | `addr_test1wzqq2nj5k70ld34e7gwpnjshzzge5nepw4tcx8wqa82ahcswps3ar` |
| Investor allow-list (Settings) policy id / token name | `8a046424cffc6806da078795b84e1949eb898d53e1677d83aeffc5cb` / `73657474696e6773` |
| Investor allow-list address | `addr_test1wz9qgepyel7xspk6q7retwzwr9y7hzvd20skwlvr4mlutjc2zzz6j` |
| **Note units policy id (CIP-113 programmable token)** | `27d7bdc08b75ceebac5f52bca922abe47d5b7c3648b000e42349d38a` |
| CIP-113 Programmable Logic Base (holdings) | `a75776e693e83fec1796cde8260e32e5c8bee2207f19a1b3df138722` |
| CIP-113 registry node policy | `cc22922252bec66cf8262e2b6628b7ecd41f5f36e31751f03ec3b52f` |
| CIP-113 protocol params policy | `930a345576b87356d8b238610937c5516be01b5c64550e52a957e260` |
| Meridian units issuance / transfer logic | `94667e12109bda74413a43571d6229c57a267ffd62ae6c396e499164` / `b8d376c44aa0d0c3f5faf3f365fe5789133bbaf258e597d35c0e5a14` |
| Fees | issue 150 bps (½ at close, ½ at repayment) · payout 50 bps |
| Test USDCx policy id (demo) | `2495f84e83f9194282688bcd1293197c40dbd962cdbb85e340ed3e2d` |

Full deployment record: [`off-chain/deployment.preprod.json`](off-chain/deployment.preprod.json)
(regenerate this table with `npx tsx src/ids.ts preprod`).

Demo note on preprod: `11441738e95569040993b0379019f3078dee81bc61d48a049fa2d204` ("Acme Route Optimizer"; company profile in the creation tx metadata):

- [Issuer creates note 11441738e955… pledging 2 tokenized trucks as collateral](https://preprod.cardanoscan.io/transaction/7ba4996600e6cc91de0d3269e615c83ac1154cecdc023f1e699908cfbceba081)
- [Alice buys 1000 units (100,000 USDCx), minted as CIP-113 tokens](https://preprod.cardanoscan.io/transaction/ec2d9deac03f3845f55215c2ae8100a48953873d7086bc80884720421eb98c30)
- [Bob buys 1500 units (150,000 USDCx), minted as CIP-113 tokens](https://preprod.cardanoscan.io/transaction/f903034911b6d0b2c2714d9b407989de847f669086e719eb91d69e0b1d50995c)
- [Issuer closes the raise: $250k in, 5% reserve → Vesting, 0.75% fee → treasury](https://preprod.cardanoscan.io/transaction/03199b7793aabe69c52b97262f0dce600d777105c9df79654af460ffe999c99e)
- [Month 1 revenue: 12% of $250k MRR = 30,000 USDCx into the vault](https://preprod.cardanoscan.io/transaction/3f4cbeaff64f4b3a891230506ed686d2da4f06d145eb7ca2ae8868fd7a0e2d97)
- [Alice claims](https://preprod.cardanoscan.io/transaction/902f66a4a71982ff03c4951f17f535ae2835fe7c377cab740b958b34d1b4a948)
- [Bob claims](https://preprod.cardanoscan.io/transaction/86225dcbfed70af7a954546906ef7ca222d17e1fb54ef9cc0b1a040d6d92116c)
- [Anyone streams the vested reserve into the vault](https://preprod.cardanoscan.io/transaction/7d60ff93bf79e00452e5e294db28fed9cfcef09f49916fa6f8d4fd057ec5375a)
- [Bob sells 500 units to Alice (both KYC'd; the transfer logic checks the allow-list)](https://preprod.cardanoscan.io/transaction/d128262c39f7aef1b4b3a2275cb4388dbf510a2b8627d070e3594c12ce5f76de)

`npx tsx src/company.ts 11441738e955` reads the profile back from chain.

## Roadmap

- Collateral itself as CIP-113 tokens (a tokenized fleet whose third-party logic
  is the trustee), so seizure needs no escrow UTxO.
- Finer default detection (minimum revenue per 30 days) instead of a single
  `recovery` date.
- *Meridian Pay*: a customer payment split so the revenue share lands in the vault
  in the same transaction (deposits are already permissionless).

## Open-source code used

cardano-init (scaffold), ContractsLibrary (Aiken + MeshJS), Aiken stdlib,
MeshJS, Yaci DevKit, blakejs. All Apache-2.0 / MIT.

## License

Apache-2.0

## CIP-113 programmable units

Note units are CIP-113 programmable tokens (Cardano Foundation core:
programmable logic base, registry, issuance). Holdings live at the
Programmable Logic Base under each investor's key, so a normal wallet signs for
them. Meridian registers its own issuance logic (units are minted and burned
only alongside a vault `Buy` / `Refund`) and transfer logic (every move of units,
not just Meridian's own actions, must land with an allow-listed investor and
keep its revenue snapshot). The core and units scripts are published as
reference scripts so each transaction stays under 16 KB. See `spec/cip113.md`.
