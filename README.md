# Meridian — revenue-backed notes on Cardano

**A company sells a share of its future revenue as on-chain notes. Investors fund
it in a stablecoin, every revenue deposit is split pro-rata automatically, and a
reserve held back at the raise streams to investors until maturity.**

Built for the Cardano DevX Hackathon (Dec 2026) on **cardano-init** and
**ContractsLibrary**.

```
Issuer ──CreateNote──▶ Vault (note NFT, terms)
Investors ──Buy──────▶ Vault + Position UTxOs (note units)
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
| **Settings** | Protocol parameters (`issue_fee_bps`, `payout_fee_bps`, treasury) read as a reference input. A second Settings instance holds the treasury's M-of-N config. |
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
landing/     Web app (Vite, React, TypeScript): the site and the preprod app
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

- **On-chain:** 37 unit tests (happy paths for every action + adversarial cases:
  forged notes, extra or wrongly named units, double satisfaction, unsigned
  claims, cap overflow, junk tokens, foreign reserves) and a property test of
  the accumulator (never overpays, dust < 3 base units).
- **E2E (devnet):** deploy → create note → two investors buy → close funding →
  deposit → both claim pro-rata → reserve streams into the vault → claim again.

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

## Landing

```bash
cp landing/.env.example landing/.env.local   # only the preprod app needs a provider key
just -f landing/Justfile dev                 # http://localhost:5173
```

- `/` — landing
- `/app.html` — connect Lace or Eternl on preprod

## Preprod deployment

| | |
|---|---|
| Meridian script hash = **note policy id** | `c32d6f8f854e9418e17c72c5944f5d72a698cacb66eb55821aadd493` |
| Meridian address (vaults & positions) | `addr_test1wrpj6mu0s48fgx8p03evt9z0t4e2dxx2ednwk4vzr2kafycg7pl98` |
| Vesting script hash (ContractsLibrary v0.2.0) | `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1` |
| Settings policy id / token name | `678975dc83463b10bf73de6c785a222dabefb7f31ef0a444a45f5dbd` / `73657474696e6773` |
| Settings address | `addr_test1wpncjawusdrrky9lw00xc7z6ygk6hmah7v00pfzy5304m0gdegk5e` |
| Treasury (Smart wallet) policy id / token name | `649ebc935668280ca6913535b6a8981e284887c37d3d0515bcd543c4` / `7472656173757279` |
| Treasury address | `addr_test1wpjfa0yn2e5zsr9xjy6ntd4gnq0zsjy8cd7n6pg4hn2583qeh5cak` |
| Fees | issue 150 bps (½ at close, ½ at repayment) · payout 50 bps |
| Test USDCx policy id (demo) | `2495f84e83f9194282688bcd1293197c40dbd962cdbb85e340ed3e2d` |

Full deployment record: [`off-chain/deployment.preprod.json`](off-chain/deployment.preprod.json)
(regenerate this table with `npx tsx src/ids.ts preprod`).

Demo note on preprod: `8e391efeeadd26aad0ab443b1458dffaec83db4f6d1449b98a21ae1b`
— e.g. [close funding](https://preprod.cardanoscan.io/transaction/50c53665336f1bdad454a760baa3b36a9f17a8362ddafdf12e99a2bfe61de63b),
[revenue deposit](https://preprod.cardanoscan.io/transaction/570194c23f9cfecb4e4c14247bc7054454ee07ffece00d452281a97ad8614223),
[claim](https://preprod.cardanoscan.io/transaction/515c4004953e8ec843bbe36be9e980016eb6a654ca3d9610982599601113b5a3),
[reserve pull](https://preprod.cardanoscan.io/transaction/43acff70988d19b5bfbb96e7ce9b8b789e0edbba991ce071367565a3415d12d8).

## Roadmap

- **Stage 2:** note units as CIP-113 programmable tokens with an allow-list
  transfer rule (compliant secondary market between whitelisted wallets).
- On-chain default detection (minimum revenue per 30 days) and maturity enforcement.
- *Meridian Pay*: a customer payment split so the revenue share lands in the vault
  in the same transaction (deposits are already permissionless).

## Open-source code used

cardano-init (scaffold), ContractsLibrary (Aiken + MeshJS), Aiken stdlib,
MeshJS, Yaci DevKit, blakejs. All Apache-2.0 / MIT.

## License

Apache-2.0
