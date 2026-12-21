# Meridian — Security review

> Scope: `on-chain/validators/meridian.ak`, `on-chain/validators/meridian_units.ak`
> and `on-chain/lib/meridian/*.ak` (preprod v6, then v7 with the F-01 fix and v8 with F-02). Reviewed against
> the Cardano Foundation eUTxO checklist (`cardano-foundation/cardano-dev-skills`,
> `review-contract`: 33 vulnerability classes + 5 design risks).
> ContractsLibrary v0.2.0 (Settings, Vesting, Smart wallet, CIP-113 core) is a
> trusted dependency and out of scope.
>
> This is an internal review by the team, not an independent audit. It says
> what is tested and what is not, including what we have not fixed.

## 1. How it is verified

| Layer | What | Where | When |
|---|---|---|---|
| Unit and adversarial tests | 226 tests: a valid transaction per action, then one broken thing at a time; boundary positives | `validators/*.ak` | every push |
| Attack catalogue | 41 attack IDs, each mapped to its tests; CI fails if an ID loses its test or a negative test is uncatalogued | [attacks.md](attacks.md), `verification/check-attacks.mjs` | every push |
| Property test | the accumulator never pays more than deposited; rounding dust bounded | `prop_accumulator_never_overpays` | every push |
| Formal model | Quint state machine of a note (vault, reserve, treasury, investors), each action guarded like its validator rule; checks conservation, `paid ≤ cap`, units = sold, vault solvency, refunds always possible, snapshots ≤ acc and only allow-listed holders over random traces, plus reachability checks so none of it holds vacuously | `formal/meridian.qnt`, `verification/formal.mjs` | nightly |
| Mutation testing | every comparison, boolean, condition, bound (±1) and arithmetic operator in the logic is flipped one at a time; the suite must reject each mutant | `verification/mutate.mjs`, `verification/allow.txt` | nightly |
| Differential fuzzing | fast-check generates random notes and action sequences (valid and invalid: non-KYC buyers and recipients, past-cap deposits, late buys, early refunds). Each is judged by an independent model, built by the real off-chain code and run through the compiled scripts on an in-memory ledger; verdicts and the whole resulting state must agree, stablecoin supply is conserved. A second suite lies to the builders (forged price, inflated accumulator, stale `paid`, zero fee, reset snapshot) and checks the scripts reject the result | `off-chain/src/differential.test.ts`, `off-chain/src/testing/memory-chain.ts` | every push (20 runs); nightly (300 runs × 30 steps) |
| Budget snapshot | cpu/mem per action and validator size, ±5% | `verification/budgets.mjs`, `verification/budgets.json` | every push |
| Blueprint check | compiled `plutus.json` matches the sources | `.github/workflows/ci.yml` | every push |

### Mutation results

| Run | Mutants | Killed | Survived | Score |
|---|---|---|---|---|
| Before this review | 359 | 220 | 139 | 61.3% |
| After the new tests | 357 | 349 | 8 (all equivalent, explained) | 97.8% (100% of non-equivalent) |
| After the F-01 fix | 360 | 352 | 8 (the same equivalents) | 97.8% (100% of non-equivalent) |
| After the F-02 fix | 472 | 464 | 8 (the same equivalents) | 98.3% (100% of non-equivalent). The full run left one more survivor (CreateNote no longer checking where pledge tokens go); the test added for it was then checked against that mutant |

The 139 survivors of the first run were real gaps: no test failed if the
buyer's signature on `Buy`, the issuer's on `CloseFunding` or the owner's on
`Refund` were deleted; most fields of the reserve's vesting datum, the tail fee
at the cap, the bounds of the note terms and "the treasury already had a
balance" were unchecked by tests. Each now has a test (`m_*`). The 8 remaining
mutants cannot be told apart from the original by any transaction (for example
`maturity > now` is implied by `now < funding_deadline ≤ maturity`); each is
listed with its reason in `allow.txt`.

### Found by the differential tests

After the F-01 fix the Meridian script grew to 9,072 bytes, and a `CloseFunding`
built with the script attached inline came to 16,400 bytes, over the 16,384-byte
transaction limit: the issuer could not have closed a raise. The differential
tests caught it on their first run. The builders for create, close, deposit,
pull, release and seize now take the published reference scripts
(`refScripts`), as the CIP-113 builders already did.

### Budgets (happy path, from the tests)

The largest action is `CloseFunding`: about 1.17M mem and 361M cpu, against
per-transaction limits of 14M mem and 10,000M cpu. That is under 9% of mem.
These figures also count building the test fixture, so real transactions cost
somewhat less. `meridian` compiles to 10,990 bytes; the CIP-113 issuance and
transfer scripts are 1,369 and 2,540 bytes.

## 2. Checklist

✓ handled and tested · ◐ handled with a caveat or only partly tested · — not applicable

| # | Class | Status | Notes / tests |
|---|---|---|---|
| 1 | Double satisfaction | ✓ | Exactly one Meridian input per action and one holding per claim/refund (ATK-20, 21, 22). Payments to the owner could also count for another protocol's check in the same tx, but only the owner signs those actions, so only they could combine them. |
| 2 | Datum hijacking | ✓ | Continuing outputs keep the full address and an exact inline datum (ATK-02, 35, 42). |
| 3 | Unbounded protocol datum | ◐ | The allow-list is one list in one Settings UTxO; `Buy` cost grows with it. Bounded in practice by min-UTxO (~50 investors, spec §8) and by off-chain rotation (`MAX_INVESTORS`). See F-04. |
| 4 | Missing signer checks | ✓ | ATK-10. |
| 5 | Mangled addresses (staking) | ✓ | Vault, reserve and treasury compare full addresses; holdings check the owner's stake key (ATK-42, 44). Payouts check the payment key only; the owner signs those txs. |
| 6 | Arbitrary datum | ✓ | Datums are parsed with `expect` into the exact type; a vault action on a pledge is rejected (ATK-24). |
| 7 | Arbitrary redeemer | ✓ | Output indices come from the redeemer, but every output they point at is fully checked; `Refund` must name `-1` (ATK-34). |
| 8 | Insufficient staking control | ◐ | `CreateNote` fixes the vault's payment credential only; the issuer picks its stake credential. The vault holds about 2 ADA, so only those rewards are at stake. F-05. |
| 9 | Value not preserved | ✓ | Vault value is exact after every action (ATK-30, 31, 36, 37). |
| 10 | Infinite minting | ✓ | One NFT per seed; units only beside `Buy`/`Refund` (ATK-01, 04, 05, 06). |
| 11 | Script-address UTxO spam | ✓ | UTxOs without the note NFT are never read as vaults; pledges are found by note and judged against the vault NFT (ATK-23). A junk "pledge" only locks the sender's own funds. |
| 12 | Contention | ◐ | One vault UTxO per note: buys, deposits and claims of the same note are sequential. F-03. |
| 13 | Withdraw-zero bypass | ✓ | ATK-12. |
| 14 | Reference input confusion | ✓ | Settings, allow-list and vault references are found by NFT (ATK-11, 23). |
| 15 | Time range manipulation | ✓ | Upper bounds must be finite and on or before the deadline; "now" is the finite lower bound (ATK-50, 51, 52). |
| 16 | Missing deadline validation | ✓ | `now < deadline ≤ maturity < recovery` at creation (ATK-03). |
| 17 | Output ordering assumptions | ✓ | Indices are explicit; change outputs are ignored by the transfer logic (ATK-45). |
| 18 | Unvalidated datum transitions | ✓ | Field-by-field equality on every transition (ATK-35). |
| 19 | Missing UTxO authentication | ✓ | Vault by NFT, holdings by CIP-113 policy and PLB address. |
| 20 | Off-chain / on-chain mismatch | ✓ | Differential fuzzing of the real builders against the compiled scripts, judged by an independent model (`differential.test.ts`); plus the devnet e2e. A deliberately wrong fee rounding in the builders is caught in the first run. Inside a few seconds of the funding deadline the builders refuse on purpose (they keep a 2 s margin); there either verdict is accepted, but state must still match. |
| 21 | State thread token mismanagement | ✓ | The NFT never leaves its vault and is burned when the vault closes (F-02, fixed). |
| 22 | Unbounded value (token dust) | ✓ | Vault: ADA, NFT and one stablecoin name only; holdings: ADA and their units only (ATK-40). |
| 23 | Unpayable address in datum | ✓ | Owner and issuer are key hashes; payouts go to their key address. |
| 24–26 | Signed authorization (off-chain signatures) | — | Not used. |
| 27 | Locked value | ✓ | Every UTxO the protocol creates has an exit: holdings close after repayment, the vault closes once empty, counted pledges are released or seized, uncounted ones go back to their sender (F-02, fixed). The reserve's leftover returns to the issuer through the vesting's own `Cancel` after `recovery`. |
| 28 | Manipulable price source | — | Fixed unit price; no oracle. |
| 29 | Multipurpose script confusion | ✓ | `else` fails, `Units` minting is disabled, `publish` only registers, `withdraw` needs a vault `PullReserve` (ATK-05, 07, 12). |
| 30 | Multisig threshold bypass | — | The trustee is a ContractsLibrary Smart wallet (dependency). |
| 31 | Rounding and precision | ✓ | Floor division with SCALE 10¹²; property test bounds dust below one unit per holder; dust stays in the vault (ATK-32). |
| 32 | Min-ADA accounting | ✓ | Continuing outputs may add ADA but never lose it, so a rising floor can always be topped up; no action pays out a min-ADA deposit that someone else funded (ATK-43). The min-ADA bug YieldLoan's review found (outputs that cannot be recreated) does not apply. |
| 33 | Unbounded inputs | ✓ | Every action fixes its input counts; lookups are by NFT. |
| D1 | Hardcoded addresses | ✓ | Validators are parameterised; protocol addresses live in Settings. |
| D2 | Collateral and failure modes | ✓ | A pledge records its pledger and can only be returned to it (F-01, fixed). |
| D3 | Script hash mismatch | ✓ | CI rebuilds and compares `plutus.json`. |
| D4 | Plutus version | ✓ | Plutus V3 throughout. |
| D5 | Redeemer size | ✓ | Small, fixed-shape redeemers. |

## 3. Findings

| ID | Severity | Finding | Status |
|---|---|---|---|
| F-01 | Medium | **A pledge didn't record who posted it.** `Release` let the issuer send it anywhere, so a third party (a guarantor) who posted collateral would have lost it to the issuer. | **Fixed**, deployed on preprod v7 (and v8): the `Pledge` datum carries `pledger: Address`; `Release` must pay the whole pledge to exactly that address and is now permissionless (ATK-62). Tests: on-chain (guarantor, issuer theft, short return, mangled stake) and in memory through the real builders. |
| F-02 | Low | **Value stayed locked after the note ended.** No action closed a repaid note: the vault kept its NFT, ~2 ADA and rounding dust, and each holding its min-ADA (units could only be burned by `Refund` during `Funding`). | **Fixed**, deployed on preprod v8: `ClosePosition` (after repayment: pay what is owed, burn the units, free the holding's min-ADA) and `CloseVault` (no units and no pledges left: burn the NFT, the vault's min-ADA and dust go to the issuer). Pledges are counted with a pledge token so a vault can never close while it backs collateral (ATK-63..65, 70, 71). |
| F-03 | Low (operational) | **One vault per note serialises activity.** Concurrent buys or claims on the same note compete for the vault UTxO, and the losers must rebuild. | Accepted for the pilot. Mitigation: off-chain retry with fresh UTxOs; later, batching or a claim queue. |
| F-04 | Low | **The allow-list grows `Buy`'s cost linearly.** | Accepted: capped by min-UTxO and admin rotation. Spec §8 has the scaling plan (MPF root or linked list). |
| F-05 | Info | **The issuer chooses the vault's stake credential.** It earns staking rewards on ~2 ADA. | Accepted. |
| F-06 | Info | **Dust sweep.** Rounding dust (below one smallest stablecoin unit per holder per deposit) accrues in the vault. | Resolved by F-02: it goes to the issuer when the vault closes. |

No critical or high findings; F-01 and F-02 are fixed. Every rule in spec §5 has a test that fails when
the rule is removed or weakened.

## 4. Not yet covered

- Exhaustive model checking (Apalache, bounded) of the Quint model; today it
  is checked by random simulation only.
- An external audit.
