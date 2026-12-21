# Meridian — revenue-backed notes on Cardano

[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![Aiken](https://img.shields.io/badge/Aiken-v1.1.24-6E56CF.svg)](https://aiken-lang.org)
[![Plutus V3](https://img.shields.io/badge/Plutus-V3-0033AD.svg)](https://docs.cardano.org)
[![CIP-113](https://img.shields.io/badge/CIP--113-programmable%20tokens-0033AD.svg)](spec/cip113.md)
[![Network: preprod](https://img.shields.io/badge/network-preprod-orange.svg)](#preprod-deployment)

**A business sells a share of its future revenue as on-chain notes.** It can be a coffee
shop, a clothing store or a software company raising $5k to $250k. Investors fund it in a
stablecoin, from $100; every revenue deposit is split pro-rata automatically; a reserve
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
| **Pitch deck** | [joinmeridian.xyz/deck](https://joinmeridian.xyz/deck/) |
| **Economic paper** | [PDF](https://joinmeridian.xyz/meridian-paper.pdf) · [LaTeX](paper/meridian.tex) |
| **Protocol spec** (source of truth) | [`spec/meridian.md`](spec/meridian.md) · [`spec/cip113.md`](spec/cip113.md) |
| **Verification** | [Attack catalogue](spec/attacks.md) · [Security review](spec/audit.md) · [how it is checked](#verification) |
| **Preprod addresses and policy IDs** | [below](#preprod-deployment) |

> [!WARNING]
> Testnet only (Cardano preprod, test stablecoin). The contracts have an internal
> [security review](spec/audit.md) but no independent audit.

**Contents:** [Try it](#try-it-in-two-minutes) · [How a note works](#how-a-note-works) ·
[Architecture](#architecture) · [Security model](#security-model) ·
[Verification](#verification) ·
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
($250k raised → $275k repaid), with a 7.5% reserve and two tokenized trucks as collateral.
The Acme note already on preprod was issued earlier, with a 5% reserve.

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
    Vault-->>Issuer: raise − 7.5% reserve − ½ issue fee
    Vault->>Vesting: lock the 7.5% reserve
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
            vesting["Linear Vesting<br/>7.5% reserve"]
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
| Issuer takes the collateral back early | `Release` only with the cap repaid (or a failed raise) |
| Issuer keeps a guarantor's collateral | A pledge records its `pledger`; `Release` pays the whole pledge back to exactly that address (permissionless) |
| Collateral diverted on seizure | `Seize` checks that the trustee's NFT-identified output gains the whole pledge; one pledge per tx |
| Claiming the same revenue twice | Snapshot only moves forward; transfers copy it verbatim |
| Forged notes or units, double satisfaction, foreign reserves | One-shot NFT, exact mint checks, exact script-input counts, reserve bound to the note by a tagged address |
| Fee evasion, over-repayment | Treasury delta checked against Settings on every close and deposit; `paid ≤ cap` |
| Leaked provider key | The hosted app reaches Blockfrost through a server-side proxy that only allows reads and tx submit/evaluate |

Every on-chain defence is tested; the full list of 36 attacks and their tests is in
[`spec/attacks.md`](spec/attacks.md).

---

## Verification

Tests show the contracts accept the right transactions. These layers check that a
missing or weakened rule would be noticed, and that the protocol stays sound over any
sequence of actions.

| Layer | What it checks | Where | Runs |
|---|---|---|---|
| **Adversarial tests** | 174 on-chain tests. Each action has a valid transaction; the negative tests break exactly one thing in it (signature, amount, address, datum field, mint, time bound, extra input) and must be rejected. Positive tests sit exactly on each boundary (`>=` vs `>`) | `on-chain/validators/*.ak` | every push |
| **Attack catalogue** | 36 attacks (forged notes, double satisfaction, withdraw-zero, datum hijacking, fee evasion, junk tokens, time-range abuse, collateral theft…), each mapped to the rule that stops it and its tests. CI fails if an attack loses its test or a negative test is uncatalogued | [`spec/attacks.md`](spec/attacks.md) · `verification/check-attacks.mjs` | every push |
| **Mutation testing** | Every comparison, boolean, condition, ±1 bound and arithmetic operator in the validator logic is flipped one at a time (360 mutants); the test suite must reject each. **352 killed, 8 equivalent** (each explained in `allow.txt`): every mutant that can be distinguished is caught. Started at 61.3% | `verification/mutate.mjs` · `verification/allow.txt` | nightly |
| **Formal model** | A [Quint](https://quint-lang.org) state machine of a note (vault, reserve, treasury, investors), each action guarded like its validator rule. Over thousands of random traces: value is conserved, `paid ≤ cap`, units = sold, the vault can always pay what it owes, an unclosed raise can always be refunded, snapshots never pass the accumulator, only allow-listed investors hold units. Reachability checks (a repaid note, a claim, a reserve pull) prove none of this holds vacuously | `on-chain/formal/meridian.qnt` · `verification/formal.mjs` | nightly |
| **Differential fuzzing** | The real off-chain builders against the compiled scripts. fast-check generates random notes and action sequences (buys, close, deposits, reserve pulls, claims, transfers, refunds, time passing), valid and invalid. An independent model says what must happen; the builders build it; an in-memory ledger runs the real scripts on it (inputs, validity interval, signatures, Plutus evaluation). Verdicts and the whole state (vault, holdings, reserve, treasury, every wallet) must agree, and stablecoin supply is conserved. A second suite lies to the builders (forged price, inflated accumulator, stale `paid`, no fee, reset snapshot) and checks the scripts reject it. A deliberate rounding bug in the fee is caught in the first run | `off-chain/src/differential.test.ts` · `src/testing/memory-chain.ts` | every push (20 runs), nightly (300 × 30) |
| **Budget snapshot** | cpu/mem per action and script size, ±5%. The heaviest action (`CloseFunding`) uses ~1.17M of the 14M mem per-transaction limit | `verification/budgets.mjs` · `budgets.json` | every push |
| **Blueprint check** | The committed `plutus.json` matches the sources | `.github/workflows/ci.yml` | every push |
| **Security review** | The 33 classes of the Cardano Foundation eUTxO checklist plus 5 design risks, each marked handled/partial/N/A with its tests; findings with severity and status | [`spec/audit.md`](spec/audit.md) | — |

```bash
cd on-chain
just verify        # tests + attack catalogue + budgets (seconds)
just verify-deep   # Quint model + mutation testing (~40 min)
cd ../off-chain
npx vitest run src/differential.test.ts                 # differential fuzzing (~30 s)
DIFF_RUNS=300 DIFF_STEPS=30 npx vitest run src/differential.test.ts   # nightly depth
```

**Review findings** (no critical or high; details in [`spec/audit.md`](spec/audit.md)):

| ID | Severity | Finding | Status |
|---|---|---|---|
| F-01 | Medium | A pledge did not record who posted it, so `Release` let the issuer take a third-party guarantor's collateral | **Fixed** in the contracts: `Pledge { note_id, pledger }`, `Release` pays the pledger. Live on preprod after the next redeploy |
| F-02 | Low | After repayment the vault (NFT, ~2 ADA, rounding dust) and each holding's min-ADA stay locked | Open: `ClosePosition` / `CloseVault` (needs a redeploy) |
| F-03 | Low | One vault UTxO per note serialises buys and claims | Accepted for the pilot |
| F-04 | Low | `Buy` cost grows with the allow-list | Accepted; scaling plan in spec §8 |
| F-05, F-06 | Info | Issuer picks the vault's stake credential; rounding dust stays in the vault | Accepted |

The F-01 fix changes the Meridian validator (new script hash), so it needs a new
preprod deployment; until then the v6 addresses below run the previous version.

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

- **On-chain: 174 tests.** 160 for the Meridian validator (happy paths for every action and
  adversarial cases: forged notes, wrong or extra units, double satisfaction, unsigned
  claims, cap overflow, junk tokens, foreign reserves, non-allow-listed buyers, forged
  allow-lists, buys and closes after the deadline, refund abuse, early collateral release,
  seizure before `recovery` or short to the trustee, two pledges in one tx), including a
  property test of the accumulator (never overpays, dust < 3 base units), plus the
  mutation-driven tests (`m_*`, see [Verification](#verification)); 14 for the CIP-113
  issuance and transfer logic.
- **Differential (in memory):** random note lifecycles built by the off-chain library and
  run through the compiled scripts on an in-memory ledger, no devnet needed (see
  [Verification](#verification)).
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
| Meridian script hash = **note NFT policy id** | `91a315daae101159e34ebf4f7a1694c92e260efcb41b996de999796e` |
| Meridian address (vaults & collateral pledges) | `addr_test1wzg6x9w64cgpzk0rf6l577skjnyjufswlj6phxtdaxvhjmsfgpwcq` |
| Vesting script hash (ContractsLibrary v0.2.0) | `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1` |
| Settings policy id / token name | `47f023aac382e4e67fe43f8ddc57e58832aaf04093cde18caf7fc037` / `73657474696e6773` |
| Settings address | `addr_test1wprlqga2cwpwfenluslcmhzhukyr92hsgzfumcvv4aluqdc42l6j2` |
| Treasury / trustee (Smart wallet) policy id / token name | `58aee05b137995003cfef9d6fc55166a72bed73cf7767afc2b97ed90` / `7472656173757279` |
| Treasury / trustee address | `addr_test1wpv2aczmzdue2qpulmuadlz4ze4890kh8nmhv7hu9wt7myqsyp8u8` |
| Investor allow-list (Settings) policy id / token name | `9d67e3bfbaa5587b4afb33bce65e2934788feab8c6d3285326e780ed` / `73657474696e6773` |
| Investor allow-list address | `addr_test1wzwk0calh2j4s762lvemeej79y683rl2hrrdx2znymncpmgvhuea6` |
| **Note units policy id (CIP-113 programmable token)** | `f709793ede31a85e35da90c664c51e83f19230bfd5feb1537ce6a045` |
| CIP-113 Programmable Logic Base (holdings) | `f4bb46df2868c2fdb08168de848b0d9a543a87b4a5dbaa23657e1963` |
| CIP-113 registry node policy | `605a9d10111eb893f1334f1bb1d40dfd23f701439786bd868a7b1be5` |
| CIP-113 protocol params policy | `405f712cdfe0270099632b46a5744edbbdb390abddd33ece9d2ac22d` |
| Meridian units issuance / transfer logic | `5e80961d1c9f2617a5879fff2f8abf721002d173526648d6f204df1a` / `d8a0476e9cc4c177e09e27d85ab12d94be3ef41cffd36d322f08cdb4` |
| Fees | issue 150 bps (½ at close, ½ at repayment) · payout 50 bps |
| Test USDCx policy id (demo) | `2495f84e83f9194282688bcd1293197c40dbd962cdbb85e340ed3e2d` |

Full deployment record: [`off-chain/deployment.preprod.json`](off-chain/deployment.preprod.json)
(regenerate this table with `npx tsx src/ids.ts preprod`).

Demo note on preprod: `ebaf410927058d8b1a24fe086573c3429caab518b804bf83ce7c724c` ("Acme Route Optimizer"; company profile in the creation tx metadata):

- [Issuer creates note ebaf41092705… pledging 2 tokenized trucks as collateral](https://preprod.cardanoscan.io/transaction/c4e7b236fcbc37f0f09bc0a051887f3d73fc604123ed7f23ca8c0ea16c9e2589)
- [Alice buys 1000 units (100,000 USDCx), minted as CIP-113 tokens](https://preprod.cardanoscan.io/transaction/e43655abd94996db88d8dc7c0b85dfbc3c2759e81ba7601c6a90020538fd986e)
- [Bob buys 1500 units (150,000 USDCx), minted as CIP-113 tokens](https://preprod.cardanoscan.io/transaction/ba0c884040ac322d33c9852f78ef87dde9980a5629ae3830c75f4a7632eaab0e)
- [Issuer closes the raise: $250k in, 5% reserve → Vesting, 0.75% fee → treasury](https://preprod.cardanoscan.io/transaction/e4fd3062ab7c02407230df173ee72cdf51423e7227bbb4b94cd1fefbe9036cf9)
- [Month 1 revenue: 12% of $250k MRR = 30,000 USDCx into the vault](https://preprod.cardanoscan.io/transaction/5241adcb936c5459f31a10365a881d0fcedceb63f7216aeb06c594150ad659f8)
- [Alice claims](https://preprod.cardanoscan.io/transaction/4ff92b322105d50106fcc214fa70eb1ff39a273c4fcbc29730ac2c49c68bba87)
- [Bob claims](https://preprod.cardanoscan.io/transaction/26d8c47eca3d66ae487ba67027131f06c3541325964e0be0fdb5f4111a8d32ac)
- [Anyone streams the vested reserve into the vault](https://preprod.cardanoscan.io/transaction/0f0a2fe347c653043659bf25c776ed2bced4c308ad03e6f7501fb2c8f9850d9a)
- [Bob sells 500 units to Alice (both KYC'd; the transfer logic checks the allow-list)](https://preprod.cardanoscan.io/transaction/c3ebaab8659b0b5bc47a41648fb96981647b3482e191397ff27a0772293fac13)

`npx tsx src/company.ts ebaf41092705` reads the profile back from chain.

---

## Repository

```
on-chain/    Aiken: validators/meridian.ak (Meridian), validators/meridian_units.ak (CIP-113 issuance and transfer logic), lib/meridian/
             formal/ (Quint model), verification/ (mutation testing, attack checker, budgets)
off-chain/   MeshJS: src/meridian.ts (builders and queries), src/cip113/ (CIP-113 core and units), deploy.ts, demo.ts, e2e test,
             differential tests, src/testing/ (in-memory ledger)
frontend/    Web app (Vite, TypeScript, CIP-30 wallets) + Vercel functions in api/ (Blockfrost proxy, testnet KYC)
landing/     Marketing site (Vite, React, Three.js)
mobile/      iOS investor app (Expo, React Native)
backend/     API for the mobile app (Hono, SQLite)
devnet/      Yaci DevKit: ephemeral devnet for `just test`
spec/        Protocol specification (source of truth), attack catalogue, security review
blueprint/   CIP-57 blueprint (built from on-chain)
deck/        Pitch deck (serve the repo root and open /deck/)
brand/       Brand kit: logos, design tokens, templates (see brand/README.md; never retype the wordmark)
```

---

## Roadmap

- Fix review finding F-02 (close repaid positions and vaults).
- An independent audit before mainnet.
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
