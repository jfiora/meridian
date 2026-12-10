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
| Meridian script hash = **note policy id** | `99dd3702fa32524db80eb386e819646b53743bf37cb9929d38fd35a9` |
| Meridian address (vaults & positions) | `addr_test1wzva6dczlge9yndcp6ecd6qev344xapm7d7tny5a8r7nt2ght5jcs` |
| Vesting script hash (ContractsLibrary v0.2.0) | `22de5b9b3db7c2e9f7cef943d5c8a6e667193114328c9676276a8bb1` |
| Settings policy id / token name | `80f942c69b924352756afe3fb1ab05aace30efe05c7ef2be73243473` / `73657474696e6773` |
| Settings address | `addr_test1wzq0jskxnwfyx5n4dtlrlvdtqk4vuv80upw8au47wvjrguc2lagce` |
| Treasury (Smart wallet) policy id / token name | `15606fce5be9e644abd2bfe2a7f8acc024739fba2adc0d4e090daaf5` / `7472656173757279` |
| Treasury address | `addr_test1wq2kqm7wt057v39t62l79flc4nqzguulhg4dcr2wpyx64agkc489c` |
| Investor allow-list (Settings) policy id / token name | `07c256f03be406ec2e9decc40321105649fc8a0779c579fe25d0b360` / `73657474696e6773` |
| Investor allow-list address | `addr_test1wqruy4hs80jqdmpwnhkvgqepzptynly2qauu2707yhgtxcqj9p3wp` |
| Fees | issue 150 bps (½ at close, ½ at repayment) · payout 50 bps |
| Test USDCx policy id (demo) | `2495f84e83f9194282688bcd1293197c40dbd962cdbb85e340ed3e2d` |

Full deployment record: [`off-chain/deployment.preprod.json`](off-chain/deployment.preprod.json)
(regenerate this table with `npx tsx src/ids.ts preprod`).

Demo note on preprod: `1ed51600ab8051d9025b015ab233cac2eaf5f7d8514351c7f7c42f2b`
("Acme Route Optimizer", company profile in the [creation tx metadata](https://preprod.cardanoscan.io/transaction/eec63db57f3a78f35d3f228afd749076534375cfe92a298535daf0698f6bc767)) —
buys by [Alice](https://preprod.cardanoscan.io/transaction/e51dd66afe21706cf901a106897794e99639aa7cc416e38baeb4bc88c762aa54) and [Bob](https://preprod.cardanoscan.io/transaction/5d98c4254ae89a6140629f9b6e179dd36aa0a0284034e09a417067f2a90440f3),
[close funding](https://preprod.cardanoscan.io/transaction/c7ebebfe62a28d015a3e4ccd3b40e507ac71db9e2998e77cdda7e245cc9638d2),
[revenue deposit](https://preprod.cardanoscan.io/transaction/daca2d32f757a2e838d10245a1ba881079636fcf4d1479cde76713a0c07282c5),
claims by [Alice](https://preprod.cardanoscan.io/transaction/16190d8b0fc1c12e6775efe298b991610746bb47fc3602d679fde7f9fa91c4ea) and [Bob](https://preprod.cardanoscan.io/transaction/1a77b186ab38b0fc7df916ca2714c43d572642ddcfbb8c66c18842aa37562a55),
[reserve pull](https://preprod.cardanoscan.io/transaction/ae39bacf30d265195b4660fd0a7d36f432def721e6ad47a0a3e30693ec577454).
`npx tsx src/company.ts 1ed51600ab80` reads the profile back from chain.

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

## Roadmap: CIP-113 programmable units

Branch [`feat/cip113`](../../tree/feat/cip113) moves note units onto the CIP-113
programmable-token standard (Cardano Foundation core: programmable logic base,
registry, issuance). Meridian registers its own issuance and transfer logic in the
registry, so the allow-list is enforced on every unit movement by the standard itself,
not only by Meridian's `Transfer` action. The devnet e2e there covers core deploy,
registration, buy, claim and compliant transfer (including the rejected
non-allow-listed recipient).
