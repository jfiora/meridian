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
| Meridian script hash = **note policy id** | `70f93a3bb5f5358854f7a6e25ba46a615da118585c585883dce244b7` |
| Meridian address (vaults & positions) | `addr_test1wpc0jw3mkh6ntzz577nwykaydfs4mggctpw9skyrmn3yfdcm43wzr` |
| Vesting script hash (ContractsLibrary v0.2.0) | `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1` |
| Settings policy id / token name | `bf91ac5680a92046162d35aa3c3cbd9fe910e6a0a93fd3410be59192` / `73657474696e6773` |
| Settings address | `addr_test1wzlertzksz5jq3sk956650puhk07jy8x5z5nl56pp0jeryscsyud9` |
| Treasury (Smart wallet) policy id / token name | `2cad1a8186bf47a3e455964da2eaeb045268824870f3e3789864ddab` / `7472656173757279` |
| Treasury address | `addr_test1wqk26x5ps6l50gly2ktymgh2avz9y6yzfpc08cmcnpjdm2c4ff49z` |
| Investor allow-list (Settings) policy id / token name | `fab8890ff80c72b70b3c6eecd97f8da378c820c7676bb53bc730908d` / `73657474696e6773` |
| Investor allow-list address | `addr_test1wrat3zg0lqx89dct83hwektl3k3h3jpqcankhdfmcucfprg9ghylh` |
| Fees | issue 150 bps (½ at close, ½ at repayment) · payout 50 bps |
| Test USDCx policy id (demo) | `2495f84e83f9194282688bcd1293197c40dbd962cdbb85e340ed3e2d` |

Full deployment record: [`off-chain/deployment.preprod.json`](off-chain/deployment.preprod.json)
(regenerate this table with `npx tsx src/ids.ts preprod`).

Demo note on preprod: `def892eed13bba1bf0b2efba12166b1e73d71bbcd73bc1128cf9f773`
("Acme Route Optimizer", company profile in the [creation tx metadata](https://preprod.cardanoscan.io/transaction/3ae5c0165c3903453fcec9ab7f838e1a378150f4c97f560d75c5de4d6e21cac5)) —
[buy](https://preprod.cardanoscan.io/transaction/5c1a1557540e6cbd4c915bd9c6985ff223d211295c9cb7d6342fcbfe99c009c1),
[close funding](https://preprod.cardanoscan.io/transaction/4171e781065f19d90afeeaca629f82b9f22ed4176ef9f917c08a74950ea4459f),
[revenue deposit](https://preprod.cardanoscan.io/transaction/2e77686c6503c0611a414110629bad5948472a611cd45f5863f8443f0924652b),
[claim](https://preprod.cardanoscan.io/transaction/7e8b4a81686bf3470765faec7b4bbd887d474695ea83341f28728d6bc0165610),
[reserve pull](https://preprod.cardanoscan.io/transaction/d9e9f2408b7642de4830a924aeff7f18a4748ac8794a2ea05f8b9f0292bcf67a).
`npx tsx src/company.ts def892eed13b` reads the profile back from chain.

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
