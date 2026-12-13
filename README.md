# Meridian — revenue-backed notes on Cardano

[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![Aiken](https://img.shields.io/badge/Aiken-v1.1.24-6E56CF.svg)](https://aiken-lang.org)
[![Plutus V3](https://img.shields.io/badge/Plutus-V3-0033AD.svg)](https://docs.cardano.org)
[![CIP-113](https://img.shields.io/badge/CIP--113-programmable%20tokens-0033AD.svg)](spec/cip113.md)
[![Network: preprod](https://img.shields.io/badge/network-preprod-orange.svg)](#preprod-deployment)

**A company sells a share of its future revenue as on-chain notes.** Investors fund
it in a stablecoin; every revenue deposit is split pro-rata automatically; a reserve
held back at the raise streams to investors until maturity; and if the company
defaults, its pledged collateral (for example tokenized delivery trucks) goes to an
M-of-N trustee. Note units are **CIP-113 programmable tokens** that only verified
(KYC'd) investors can hold or receive.

Built for the Cardano DevX Hackathon (Dec 2026) on **cardano-init** and
**ContractsLibrary**.

| | |
|---|---|
| **App (preprod)** | [app.joinmeridian.xyz](https://app.joinmeridian.xyz) |
| **Landing** | [joinmeridian.xyz](https://joinmeridian.xyz) |
| **Protocol spec** (source of truth) | [`spec/meridian.md`](spec/meridian.md) · [`spec/cip113.md`](spec/cip113.md) |
| **Preprod addresses and policy IDs** | [below](#preprod-deployment) |

> [!WARNING]
> Testnet only (Cardano preprod, test stablecoin). The contracts are not audited.

**Contents:** [Try it](#try-it-in-two-minutes) · [How a note works](#how-a-note-works) ·
[Architecture](#architecture) · [Security model](#security-model) ·
[What is simulated](#what-is-simulated) ·
[Hackathon requirements](#hackathon-requirements) · [Build and test](#build-and-test) ·
[Run it yourself](#run-it-yourself) · [Preprod deployment](#preprod-deployment) ·
[Repository](#repository) · [Roadmap](#roadmap)

## Try it in two minutes

1. Install [Lace](https://www.lace.io) or Eternl and switch it to **preprod**. Get test ADA from the [Cardano faucet](https://docs.cardano.org/cardano-testnets/tools/faucet).
2. Open [app.joinmeridian.xyz](https://app.joinmeridian.xyz) and connect the wallet.
3. In the wallet menu, press **Verify my test wallet**. The app plays the KYC provider and adds your key to the on-chain allow-list (about two minutes).
4. Press **Mint 10,000 test tUSDCx**, then buy units of a note, or create your own note (you become the issuer) and close, deposit revenue and claim.

The example story: Acme sells **12% of revenue until investors get 1.10×** what they put in
($250k raised → $275k repaid), with a 5% reserve and two tokenized trucks as collateral.

---

## How a note works

```mermaid
stateDiagram-v2
    direction LR
    Funding : Funding
    Funding : Buy (KYC'd investors)
    Active : Active
    Active : Deposit · Claim · PullReserve · transfer
    [*] --> Funding : CreateNote + Pledge
    Funding --> Active : CloseFunding
    Funding --> Refundable : deadline, never closed
    Active --> Repaid : cap reached
    Active --> Defaulted : recovery, cap unpaid
    Refundable --> [*] : Refund + Release
    Repaid --> [*] : Release
    Defaulted --> [*] : Seize
```

| Action | Who | What the contract enforces |
|---|---|---|
| `CreateNote` | Issuer | One-shot note NFT bound to a spent seed; valid terms; company profile in tx metadata |
| `Pledge` | Issuer (anyone may add) | Collateral UTxO bound to the note (any assets) |
| `Buy` | Investor | On the allow-list, before `funding_deadline`, ≤ max units; pays `units × price`; units minted as CIP-113 tokens into a holding under the buyer's key |
| `CloseFunding` | Issuer | Before the deadline; reserve locked in ContractsLibrary Vesting (beneficiary = Meridian); ½ issue fee to the treasury |
| `Deposit` | Anyone | 0.5% fee to the treasury; `acc += net / units`; never past the cap |
| `Claim` | Holder | Pays `units × (acc − snapshot)`; snapshot moves to `acc` |
| `PullReserve` | Anyone | The vested part of the reserve enters the vault and is distributed like revenue |
| transfer | Holder | CIP-113 transfer logic: units only reach allow-listed keys, snapshot unchanged |
| `Refund` | Investor | Raise never closed and deadline passed: money back, units burned |
| `Release` | Issuer | Collateral back once the cap is repaid (or the raise failed) |
| `Seize` | Anyone | Past `recovery` with the cap unpaid: the whole pledge goes to the trustee, which liquidates it and deposits the proceeds |

### Life of a note

```mermaid
sequenceDiagram
    autonumber
    actor Issuer
    actor Investor
    participant Vault as Meridian vault
    participant Units as CIP-113 units
    participant Vesting as Vesting (reserve)
    participant Treasury as Treasury / trustee
    Issuer->>Vault: CreateNote: terms, note NFT, pledge 2 trucks
    Investor->>Vault: Buy: pay units × price (allow-listed only)
    Vault->>Units: mint units into the investor's holding
    Issuer->>Vault: CloseFunding
    Vault-->>Issuer: raise − 5% reserve − ½ issue fee
    Vault->>Vesting: lock the 5% reserve
    Vault->>Treasury: ½ issue fee
    Issuer->>Vault: Deposit revenue (12% of MRR)
    Vault->>Treasury: 0.5% payout fee
    Investor->>Vault: Claim
    Vault-->>Investor: units × (acc − snapshot)
    Vesting->>Vault: PullReserve: the vested part, distributed like revenue
    Investor->>Units: transfer to another allow-listed investor
    alt cap repaid (1.10×)
        Vault-->>Issuer: Release: the trucks come back
    else recovery date passes, cap unpaid
        Vault->>Treasury: Seize: the trucks go to the M-of-N trustee
        Note over Treasury,Vault: the trustee sells them and deposits the proceeds for investors
    end
```

---

## Architecture

| Component | Stack | What it does |
|---|---|---|
| [`on-chain/`](on-chain) | Aiken v1.1.24, Plutus V3, ContractsLibrary | Meridian validator and the CIP-113 issuance and transfer logic, with 68 tests |
| [`off-chain/`](off-chain) | TypeScript, MeshJS v2, `@contracts-library/meshjs` | Transaction builders and queries shared by the app, the scripts and the tests; deploy, demo, devnet e2e |
| [`frontend/`](frontend) | Vite, TypeScript, CIP-30, Vercel functions | The web app, a Blockfrost proxy that keeps the key server-side, and testnet self-serve KYC |
| [`landing/`](landing) | Vite, React, Three.js | Marketing site at joinmeridian.xyz |
| [`mobile/`](mobile) | Expo, React Native | iOS investor app: the key is created on the phone and signs behind Face ID |
| [`backend/`](backend) | Hono, SQLite, TypeScript | API for the mobile app: company profiles, portfolio, unsigned transactions, testnet onboarding |
| [`devnet/`](devnet) | Yaci DevKit | Ephemeral local chain for `just test` |
| [`spec/`](spec) | Markdown | Protocol specification: state, actions, invariants, threat model |

```mermaid
flowchart TB
    subgraph build["Build time"]
        aiken["on-chain/ · aiken build"] --> bp["blueprint/plutus.json"]
    end
    bp -- "bundled into" --> builders
    subgraph users["Users"]
        wallet["Investor / issuer<br/>Lace or Eternl (CIP-30)"]
    end

    subgraph vercel["Vercel"]
        landing["Landing<br/>joinmeridian.xyz"]
        app["Web app (Vite + TS)<br/>app.joinmeridian.xyz"]
        proxy["/api/blockfrost<br/>read proxy, key server-side"]
        kyc["/api/kyc<br/>testnet KYC: allow-list propose → apply"]
    end

    subgraph offchain["Off-chain library (MeshJS, shared)"]
        builders["Tx builders · queries<br/>off-chain/src"]
        scripts["deploy · demo · e2e tests"]
    end

    provider["Demeter Blockfrost (preprod)<br/>Yaci DevKit (local devnet)"]

    subgraph chain["Cardano preprod · Plutus V3"]
        meridian["Meridian validator (Aiken)<br/>vault · NFT · accumulator · pledges"]
        subgraph cip113["CIP-113 programmable tokens"]
            plb["Programmable Logic Base<br/>holdings per investor key"]
            reg["Registry + Meridian issuance / transfer logic"]
        end
        subgraph cl["ContractsLibrary v0.2.0"]
            vesting["Linear Vesting<br/>5% reserve"]
            settings["Settings ×3<br/>fees · allow-list · multisig config"]
            smart["Smart wallet<br/>treasury and trustee (M-of-N)"]
        end
    end

    landing -- "Launch app" --> app
    wallet -- "signs txs" --> app
    app --> builders
    app --> proxy
    app -- "Verify my test wallet" --> kyc
    kyc --> builders
    scripts --> builders
    proxy --> provider
    builders --> provider
    provider --> chain
    meridian -- "mints / burns units" --> reg
    reg --> plb
    meridian -- "reserve" --> vesting
    meridian -- "reads fees, allow-list" --> settings
    meridian -- "fees, seized collateral" --> smart
```

- **Meridian** is the only contract written from scratch: one Aiken multi-validator
  (mint, spend, withdraw, publish) that holds each note's vault, its accounting and
  its collateral.
- **CIP-113** makes the units restrictable: a plain native token can be sent to anyone,
  a security cannot. Holdings live at the Programmable Logic Base under each investor's
  key, so a normal wallet signs for them. The core and units scripts are published as
  reference scripts so every transaction stays under 16 KB.
- **ContractsLibrary** provides the audited pieces: Vesting for the reserve, Settings for
  parameters and the allow-list, Smart wallet for the treasury and default trustee.
- **The web app holds no state and no keys of its users.** It builds transactions with the
  same library the tests use and the user's wallet signs them. The provider key and the
  testnet admin key stay in Vercel functions.

### ContractsLibrary composition

| Module | Used for |
|---|---|
| **Linear vesting** | The issuer's reserve. Beneficiary is the Meridian script (authorized by withdraw-0 only alongside a vault `PullReserve`), locker is the issuer, who can recover leftovers only after `recovery`. The reserve address carries the note id as stake credential, binding each reserve to exactly one note. |
| **Settings** | Three instances: protocol parameters (fees, treasury, allow-list, units policy) read as a reference input; the **investor allow-list** (changed via propose → apply); the treasury's M-of-N config. |
| **Smart wallet** | The treasury and default trustee: fees, and seized collateral on default, enter with the wallet's `Deposit` action in the same transaction; spending needs the M-of-N floor. |

Validators import `VestingDatum`/`VestedAsset` and `SettingsDatum` from
`contracts-library-aiken` v0.2.0; off-chain uses `@contracts-library/meshjs` v0.2.0
(`vestingDatumToData`, `claimRedeemer`, `launchParts`, `proposeParts`, `applyParts`,
`walletMintParts`, `walletDepositParts`, `registerWithdrawalScript`, the CIP-113 core
helpers, …).

### KYC

The allow-list is a ContractsLibrary Settings UTxO that `Buy` and the CIP-113 transfer
logic read as a reference input. On preprod, **Verify my test wallet** calls a Vercel function that
adds the caller's payment key with the testnet admin key, so anyone can test without
asking us. In production the list is replaced by **signed KYC attestations**: the KYC
provider signs "this key is verified until date X" off-chain, Settings stores only the
provider's public key, and the contracts check the signature, with no list size limit and
no transaction per investor.

---

## Security model

| Risk | Defence (details in [spec §7](spec/meridian.md)) |
|---|---|
| Unverified investors | `Buy` requires the owner on the on-chain allow-list (Settings UTxO identified by the NFT the protocol Settings names) |
| Units sold to a non-KYC'd wallet | CIP-113 transfer logic: every move of units must land with an allow-listed key, snapshot unchanged |
| Funds stuck in an abandoned raise | `funding_deadline`: buy and close only before it, `Refund` after it |
| Issuer stops paying | Reserve streams to investors until maturity; after `recovery` the pledged collateral is seized into the M-of-N trustee, permissionlessly |
| Issuer takes the collateral back early | `Release` only with the cap repaid (or a failed raise) and the issuer's signature |
| Collateral diverted on seizure | `Seize` checks that the trustee's NFT-identified output gains the whole pledge; one pledge per tx |
| Claiming the same revenue twice | Snapshot only moves forward; transfers copy it verbatim |
| Forged notes or units, double satisfaction, foreign reserves | One-shot NFT, exact mint checks, exact script-input counts, reserve bound to the note by a tagged address |
| Fee evasion, over-repayment | Treasury delta checked against Settings on every close and deposit; `paid ≤ cap` |
| Leaked provider key | The hosted app reaches Blockfrost through a server-side proxy that only allows reads and tx submit/evaluate |

---

## What is simulated

The notes, units, vaults, reserve, allow-list and collateral are real transactions on
Cardano preprod. These parts stand in for services a testnet demo cannot have:

| Part | In the demo | In production |
|---|---|---|
| Stablecoin | Test USDCx that anyone can mint | USDCx or another regulated stablecoin |
| KYC | No identity is checked. The web app and the mobile backend add the wallet to the on-chain allow-list with a testnet admin key | A KYC provider signs attestations |
| Mobile ID photos and face scan | The screens are paced by time; nothing is verified | The KYC provider's SDK |
| Mobile companies | Sample profiles and figures. The ones raising are linked to real preprod notes; the rest are display only | Profiles supplied by verified issuers |
| Mobile demo payouts | `npm run demo-payout` (backend) records a payment that is collected as freshly minted test dollars, because those notes are still raising. Real claims go through the vault | Vault claims only |
| Withdraw to Apple Wallet | The test dollars go back to Meridian's test wallet | A card off-ramp |

---

## Hackathon requirements

| Requirement | Where |
|---|---|
| Public repo started with cardano-init | First commit of this repo |
| `just build` and `just test` green, incl. devnet e2e and validator tests | [Build and test](#build-and-test) |
| Validators on preprod, addresses and policy IDs listed | [Preprod deployment](#preprod-deployment) |
| Frontend that starts with one command, `.env.example`, Blockfrost or Koios key | [`frontend/`](frontend) · `just -f frontend/Justfile dev` |
| Uses cardano-init and ContractsLibrary | Vesting, Settings, Smart wallet, CIP-113 core |

---

## Build and test

Requirements: `cardano-init doctor` lists them (Aiken 1.1.24, Node 22+, just, yaci-devkit).

```bash
just build   # on-chain + off-chain
just test    # Aiken tests, off-chain unit tests, then a full-lifecycle e2e on a fresh Yaci devnet
```

- **On-chain: 68 tests.** 56 for the Meridian validator (happy paths for every action and
  adversarial cases: forged notes, wrong or extra units, double satisfaction, unsigned
  claims, cap overflow, junk tokens, foreign reserves, non-allow-listed buyers, forged
  allow-lists, buys and closes after the deadline, refund abuse, early collateral release,
  seizure before `recovery` or short to the trustee, two pledges in one tx), including a
  property test of the accumulator (never overpays, dust < 3 base units); 12 for the
  CIP-113 issuance and transfer logic.
- **E2E (devnet):** deploy the CIP-113 core and Meridian → create a note pledging two
  tokenized trucks → two investors buy (units minted as CIP-113 tokens) → close funding →
  deposit → both claim pro-rata → reserve streams into the vault → claim again → Bob sells
  units to Alice, a sale to a non-KYC'd wallet is rejected → a non-allow-listed investor is
  rejected, added to the allow-list (propose → apply), buys, and is refunded after the
  deadline (units burned) → the issuer releases that note's collateral → past `recovery`,
  the first note's trucks are seized into the trustee.

> Without `yaci-devkit` on the PATH, `just test` skips the devnet e2e and still passes. Set
> `CARDANO_INIT_REQUIRE_DEVNET=1` to fail instead. The e2e takes several minutes: it waits
> for real deadlines.

> If your shell exports `NODE_ENV=production`, prefix commands with `NODE_ENV=` so npm
> installs dev dependencies.

---

## Run it yourself

**Scripted demo on preprod** (the $250k Acme story, with explorer links):

```bash
cd off-chain
cp .env.example .env.local   # MNEMONIC + a Demeter Blockfrost key or BLOCKFROST_PROJECT_ID
just demo-setup              # once: funds accounts #1/#2, mints test USDCx and trucks, deploys the protocol
just demo                    # issue → buy → close → revenue → claim → reserve → secondary sale
```

One mnemonic drives three accounts (#0 issuer and admin, #1 Alice, #2 Bob); only #0 needs
tADA from the faucet. `npx tsx src/wallets.ts` shows them and their balances. The same
commands work against a local devnet started with `just -f devnet/Justfile dev`.

**Web app locally:**

```bash
cp frontend/.env.example frontend/.env.local   # a Blockfrost project id, Demeter Blockfrost key or Koios token
just -f frontend/Justfile dev                  # http://localhost:5173, connect Lace/Eternl on preprod
```

**iOS app:** start the API, then the app; see [`backend/README.md`](backend/README.md) and
[`mobile/README.md`](mobile/README.md).

```bash
cp backend/.env.example backend/.env.local     # a chain provider and the testnet admin mnemonic
just -f backend/Justfile install
just -f backend/Justfile dev                   # http://localhost:8787
just -f mobile/Justfile web                    # browser preview at http://localhost:8081
```

**Hosting (Vercel):** `frontend/` and `landing/` are two Vercel projects deployed from
`main`. The app needs two server-side env vars: `DEMETER_BLOCKFROST_KEY` (or
`BLOCKFROST_PROJECT_ID`) for the proxy, and `MERIDIAN_ADMIN_MNEMONIC` (testnet only) for
self-serve KYC.

---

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

---

## Repository

```
on-chain/    Aiken: validators/meridian.ak (Meridian), validators/meridian_units.ak (CIP-113 issuance and transfer logic), lib/meridian/
off-chain/   MeshJS: src/meridian.ts (builders and queries), src/cip113/ (CIP-113 core and units), deploy.ts, demo.ts, e2e test
frontend/    Web app (Vite, TypeScript, CIP-30 wallets) + Vercel functions in api/ (Blockfrost proxy, testnet KYC)
landing/     Marketing site (Vite, React, Three.js)
mobile/      iOS investor app (Expo, React Native)
backend/     API for the mobile app (Hono, SQLite)
devnet/      Yaci DevKit: ephemeral devnet for `just test`
spec/        Protocol specification (source of truth)
blueprint/   CIP-57 blueprint (built from on-chain)
deck/        Pitch deck (serve the repo root and open /deck/)
brand/       Brand kit: logos, design tokens, templates (see brand/README.md; never retype the wordmark)
```

---

## Roadmap

- Signed KYC attestations instead of the on-chain list (no size limit, instant onboarding).
- Collateral itself as CIP-113 tokens (a tokenized fleet whose third-party logic is the
  trustee), so seizure needs no escrow UTxO.
- Finer default detection (minimum revenue per 30 days) instead of a single `recovery` date.
- *Meridian Pay*: a customer payment split so the revenue share lands in the vault in the
  same transaction (deposits are already permissionless).

---

## Open-source code used

cardano-init (scaffold), ContractsLibrary (Aiken + MeshJS, including the CIP-113 core),
Aiken stdlib, MeshJS, Yaci DevKit, blakejs. All Apache-2.0 / MIT.

---

## License

[Apache-2.0](LICENSE)
