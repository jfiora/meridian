# Meridian — revenue-backed notes on Cardano

**A company sells a share of its future revenue as on-chain notes. Investors fund
it in a stablecoin, every revenue deposit is split pro-rata automatically, and a
reserve held back at the raise streams to investors until maturity.**

Built for the Cardano DevX Hackathon (Dec 2026) on **cardano-init** and
**ContractsLibrary**.

```
Issuer ──CreateNote──▶ Vault (note NFT, terms)
Investors ──Buy──────▶ Vault + Position UTxOs (note units) — allow-listed (KYC'd) only,
                        before the funding deadline
Investors ──Refund───▶ raise never closed by the deadline → money back, units burned
Issuer ──CloseFunding─▶ raise − fee − reserve → issuer
                        reserve ─▶ ContractsLibrary Vesting (beneficiary = Meridian)
                        ½ issue fee ─▶ treasury (ContractsLibrary Smart wallet)
Anyone ──Deposit─────▶ revenue into the Vault, 0.5% fee → treasury,
                        accumulator += net / units
Holder ──Claim───────▶ units × (acc − snapshot), snapshot := acc
Anyone ──PullReserve─▶ vested reserve → Vault, distributed like revenue
```

Repayment stops at the cap (1.10× the raise by default). The full protocol is
specified in [`spec/meridian.md`](spec/meridian.md): state, actions,
invariants and threat model. **The spec is the source of truth.**

## ContractsLibrary composition

| Module | Used for |
|---|---|
| **Linear vesting** | The issuer's reserve. Beneficiary is the Meridian script (authorized by withdraw-0 only alongside a vault `PullReserve`), locker is the issuer, who can recover leftovers only after `recovery`. The reserve address is tagged with the note id as stake credential, binding each reserve to exactly one note. |
| **Settings** | Three instances: protocol parameters (`issue_fee_bps`, `payout_fee_bps`, treasury, allow-list) read as a reference input; the **investor allow-list** (KYC'd investors, changed via propose → apply); the treasury's M-of-N config. |
| **Smart wallet** | The treasury: fees are added with the wallet's `Deposit` action in the same transaction; spending needs the M-of-N floor. |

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

- **On-chain:** 42 unit tests (happy paths for every action + adversarial cases:
  forged notes, extra or wrongly named units, double satisfaction, unsigned
  claims, cap overflow, junk tokens, foreign reserves, non-allow-listed buyers,
  forged allow-lists, buys/closes after the deadline, refund abuse) and a
  property test of the accumulator (never overpays, dust < 3 base units).
- **E2E (devnet):** deploy → create note → two investors buy → close funding →
  deposit → both claim pro-rata → reserve streams into the vault → claim again;
  then a non-allow-listed investor is rejected, added to the allow-list
  (Settings propose → apply), buys, and is refunded after the deadline.

## Security model

| Risk | Defence (details in [spec §7](spec/meridian.md)) |
|---|---|
| Unverified investors | Buy requires the owner on the on-chain allow-list (Settings UTxO identified by the NFT the protocol Settings names) |
| Funds stuck in an abandoned raise | `funding_deadline`: buy/close only before it, `Refund` after it |
| Issuer stops paying | Reserve streams to investors until maturity (ContractsLibrary Vesting) |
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
| Meridian script hash = **note NFT policy id** | `ff82949ed28b82b5be229650e9ab0596b7912d2f8605bdaa01e22b5e` |
| Meridian address (vaults & collateral pledges) | `addr_test1wrlc99y7629c9dd7y2t9p6dtqktt0yfd97rqt0d2q83zkhs2d6v3t` |
| Vesting script hash (ContractsLibrary v0.2.0) | `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1` |
| Settings policy id / token name | `e10fbdfa5f6fd96db158ef237de96c025cafa7b4cdb3d4182ad37be7` / `73657474696e6773` |
| Settings address | `addr_test1wrssl006tahajmd3trhjxl0fdsp9eta8knxm84qc9tfhheczuegdt` |
| Treasury / trustee (Smart wallet) policy id / token name | `cc411603b038f799a4e6cbcca74955cd39e224d79cf3be0a8d40724d` / `7472656173757279` |
| Treasury / trustee address | `addr_test1wrxyz9srkqu00xdyum9uef6f2hxnnc3y67w080s234q8yngjughqc` |
| Investor allow-list (Settings) policy id / token name | `3aa8ed0fcc7b756e637c05471bd78408d0063a941dfff45c62e1678c` / `73657474696e6773` |
| Investor allow-list address | `addr_test1wqa23mg0e3ah2mnr0sz5wx7hssydqp36jswllazuvtsk0rqsxzmfv` |
| **Note units policy id (CIP-113 programmable token)** | `a557c736e1a23eedc4fdc9602f1e464c5d03e35262c15f1461254d25` |
| CIP-113 Programmable Logic Base (holdings) | `2d9ed0edf993c41d7086050dab90cf099c5391a951890a9b1128626c` |
| CIP-113 registry node policy | `cce8f21e62881118bd49ffbc2c90b6a53ba481b55e985bfef09737b1` |
| CIP-113 protocol params policy | `38e4da26991914451bddba78f0b6e91e637ba8b5c27f56e34e084007` |
| Meridian units issuance / transfer logic | `f635187dd6600b485f13cb4beea57a78d6f6fea662e0ac86147b1275` / `b2414afdbccc02882e3fd72e0cd5fa858d3dbe5525360e64b74a3c19` |
| Fees | issue 150 bps (½ at close, ½ at repayment) · payout 50 bps |
| Test USDCx policy id (demo) | `2495f84e83f9194282688bcd1293197c40dbd962cdbb85e340ed3e2d` |

Full deployment record: [`off-chain/deployment.preprod.json`](off-chain/deployment.preprod.json)
(regenerate this table with `npx tsx src/ids.ts preprod`).

Demo note on preprod: `1a7973fa589dc4fec24fef7a9c7eec8e3e9a0538857c6bd81fb32d19` ("Acme Route Optimizer"; company profile in the creation tx metadata):

- [Issuer creates note 1a7973fa589d…](https://preprod.cardanoscan.io/transaction/6415a5b352404c096fb23ed8378d0cad7d5caf2dc04983400ed50de8bf0e8abf)
- [Alice buys 1000 units (100,000 USDCx), minted as CIP-113 tokens](https://preprod.cardanoscan.io/transaction/9f049bafcf5832ebbc67d48af88a563c7d9fc8515c5550aef4b382e32f90dbe2)
- [Bob buys 1500 units (150,000 USDCx), minted as CIP-113 tokens](https://preprod.cardanoscan.io/transaction/8baddea4cef9e42a45d840a615d70e15ea07c2b2760cd8bc29f0da4dd81b8d24)
- [Issuer closes the raise: $250k in, 5% reserve → Vesting, 0.75% fee → treasury](https://preprod.cardanoscan.io/transaction/de8c309f6b69fdc724baa4c16a107465ab6d27255b04853c03ab51455e95a022)
- [Month 1 revenue: 12% of $250k MRR = 30,000 USDCx into the vault](https://preprod.cardanoscan.io/transaction/a15f2db681399e99efbc0a54f004ec10d318cf98566e4cff983a1ac29859baca)
- [Alice claims](https://preprod.cardanoscan.io/transaction/d12fdcfed5978db62daeca4d103acbfbbfd885ee06209746d979d75c307697bc)
- [Bob claims](https://preprod.cardanoscan.io/transaction/0a861594dbc67803053888a302507c37f62899e553e54cdf68fd23f2ea257a48)
- [Anyone streams the vested reserve into the vault](https://preprod.cardanoscan.io/transaction/c5803fda73b832d3bed3a8bbffe11d7e038dcef4e93737c8c8a7cb450a7a9651)
- [Bob sells 500 units to Alice (both KYC'd; the transfer logic checks the allow-list)](https://preprod.cardanoscan.io/transaction/cd632d847d4eef9517dbc799809c94ae0bebdcc2bb0be01b2c10924a392d4d79)

`npx tsx src/company.ts 1a7973fa589d` reads the profile back from chain.

## Roadmap

- **Stage 2:** note units as CIP-113 programmable tokens whose transfer rule
  reuses the investor allow-list (compliant secondary market).
- On-chain default detection (minimum revenue per 30 days) and maturity enforcement.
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
