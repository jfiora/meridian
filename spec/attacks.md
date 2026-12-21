# Meridian — Attack catalogue

> Every attack below has an ID, the rule that stops it (spec §5) and the
> on-chain tests that try it. `node on-chain/verification/check-attacks.mjs`
> fails CI if an ID has no test or names a test that does not exist, so a rule
> cannot quietly lose its test. Category numbers refer to the Cardano
> Foundation eUTxO vulnerability checklist (see [audit.md](audit.md)).

Each negative test takes a valid transaction for one action and breaks exactly
one thing; the validator must reject it. The positive tests sit on the edge of
a rule (`>=` vs `>`), so a rule that is one off is caught too.

## Identity and supply

| ID | Attack | Rule | Tests |
|---|---|---|---|
| ATK-01 | Forge a note or reuse a note id (CF #10, #21) | One-shot NFT bound to a spent seed; exactly one minted | `create_note_fails_without_seed`, `create_note_fails_minting_two_nfts`, `m_create_fails_wrong_note_id` |
| ATK-02 | Create a vault somewhere else or in a bad state (CF #2, #18) | Vault at the script, no reference script, `sold = 0`, `Funding`, zero stable | `m_create_fails_vault_at_a_key`, `m_create_fails_vault_with_reference_script`, `m_create_fails_presold`, `m_create_fails_born_active`, `m_create_fails_vault_with_stable` |
| ATK-03 | Note terms that break the maths or the timeline (CF #16) | `terms_valid`: price, units, cap ≥ 1x, 0 ≤ reserve < 100%, `now < deadline ≤ maturity < recovery`, stablecoin ≠ ADA | `m_create_accepts_terms_on_every_bound`, `m_create_fails_free_units`, `m_create_fails_no_units`, `m_create_fails_cap_below_principal`, `m_create_fails_negative_reserve`, `m_create_fails_full_reserve`, `m_create_fails_deadline_now`, `m_create_fails_deadline_after_maturity`, `m_create_fails_recovery_at_maturity`, `m_create_fails_with_ada_as_the_stablecoin` |
| ATK-04 | Mint units without paying, or more than paid for (CF #10) | Units minted only beside a `Buy`/`Refund`, which fix the exact amount and name | `meridian_never_mints_units_itself`, `buy_fails_minting_more_units_than_bought`, `buy_fails_minting_wrong_token_name`, `m_buy_fails_minting_extra_units_elsewhere`, `issuance_mint_burn_needs_a_meridian_action`, `issuance_mint_burn_not_alongside_other_actions` |
| ATK-05 | Mint protocol tokens on the side of any action (CF #10, #29) | Every spend action requires an empty `meridian` mint | `m_buy_fails_minting_own_tokens`, `m_close_fails_minting_own_tokens`, `m_deposit_fails_minting_own_tokens`, `m_pull_fails_minting_own_tokens`, `m_claim_fails_minting_own_tokens`, `m_refund_fails_minting_own_tokens`, `m_pledge_fails_minting_own_tokens` |
| ATK-06 | Move the unit supply beside an action that must not (CF #10) | Close, Deposit, Pull, Claim, Release, Seize require an empty units mint | `deposit_fails_minting_units_on_the_side`, `m_close_fails_minting_units`, `m_pull_fails_minting_units`, `m_claim_fails_minting_units`, `release_fails_moving_the_unit_supply`, `seize_fails_moving_the_unit_supply` |
| ATK-07 | Swap the CIP-113 transfer logic through the registry (CF #29) | Registry changes need the admin, never ride on a vault action | `issuance_admin_actions_need_the_admin`, `issuance_mint_burn_never_touches_the_registry` |

## Authorization

| ID | Attack | Rule | Tests |
|---|---|---|---|
| ATK-10 | Act for someone else (CF #4) | Buyer, issuer and holder sign their actions | `create_note_fails_without_issuer_signature`, `m_buy_fails_without_buyer_signature`, `m_close_fails_without_issuer_signature`, `claim_fails_without_owner_signature`, `m_refund_fails_without_owner_signature` |
| ATK-11 | Buy or receive units without KYC (compliance) | Owner / recipient on the allow-list found by its NFT | `buy_fails_when_not_allowlisted`, `buy_fails_with_a_forged_allowlist`, `transfer_fails_to_a_non_allowlisted_wallet` |
| ATK-12 | Withdraw-zero: claim the reserve's vesting without a vault action (CF #13) | Withdraw only beside a `PullReserve` on a Meridian input | `withdraw_authorizes_only_with_pull_reserve`, `m_withdraw_ignores_pull_reserve_on_other_scripts` |

## Double satisfaction and input confusion

| ID | Attack | Rule | Tests |
|---|---|---|---|
| ATK-20 | Two Meridian inputs satisfied by one output (CF #1) | Exactly one Meridian input per vault action and per pledge | `m_buy_fails_with_second_script_input`, `m_close_fails_with_second_script_input`, `m_deposit_fails_with_second_script_input`, `m_pull_fails_with_second_script_input`, `m_claim_fails_with_second_script_input`, `m_refund_fails_with_second_script_input`, `seize_one_pledge_per_tx` |
| ATK-21 | Two holdings settled by one claim (CF #1, #33) | Exactly one holding of units spent | `claim_fails_with_two_positions_double_satisfaction`, `transfer_fails_merging_two_holdings` |
| ATK-22 | Pull another note's reserve, or two reserves at once (CF #1, #14) | One vesting input, at this note's tagged address | `pull_reserve_fails_with_a_second_vesting_input`, `pull_reserve_fails_with_another_notes_reserve` |
| ATK-23 | Pledge judged against another note's vault (CF #14, #19) | Vault reference found by NFT and its datum names this note | `pledge_needs_its_vault`, `m_pledge_fails_against_another_notes_vault_datum` |
| ATK-24 | Vault action on a pledge, or settle a holding of another note (CF #6, #7) | Datum kind and `note_id` checked | `vault_actions_not_on_a_pledge`, `m_buy_fails_position_of_another_note`, `m_claim_fails_position_of_another_note`, `m_refund_fails_position_of_another_note`, `m_transfer_fails_relabelling_the_note` |

## Value

| ID | Attack | Rule | Tests |
|---|---|---|---|
| ATK-30 | Underpay for units (CF #9) | Vault gains exactly `units × unit_price` | `buy_fails_underpaid`, `m_buy_fails_with_negative_units` |
| ATK-31 | Skim the vault on any action (CF #9) | Vault stablecoin exact after every action | `deposit_fails_skimming_the_vault`, `pull_reserve_fails_keeping_part_of_it`, `m_close_fails_leaving_stable_in_vault`, `m_close_fails_when_vault_holds_more_than_raised` |
| ATK-32 | Overclaim or underpay a holder (CF #9, #31) | `payout = units × (acc − snapshot) / SCALE`, paid to the owner's key | `claim_fails_overpaying`, `m_claim_fails_underpaying`, `m_claim_after_an_earlier_claim`, `m_claim_fails_paying_someone_else`, `prop_accumulator_never_overpays` |
| ATK-33 | Claim the same revenue twice (CF #18) | Snapshot advances to `acc`; never ahead of it; copied verbatim on transfer | `claim_fails_without_advancing_snapshot`, `m_claim_fails_snapshot_ahead_of_acc`, `m_claim_of_nothing_needs_no_payment`, `transfer_fails_resetting_the_snapshot` |
| ATK-34 | Refund more than paid, keep the units, or come back for more (CF #9) | Refund pays `units × price`, burns them, recreates no holding | `refund_fails_taking_more_than_paid`, `refund_fails_without_burning_the_units`, `m_refund_fails_paying_someone_else`, `m_refund_fails_recreating_a_position`, `m_refund_fails_miscounting_sold` |
| ATK-35 | Inflate the accumulator or the state (CF #18) | Datum transitions checked field by field | `deposit_fails_inflating_the_accumulator`, `m_pull_fails_with_wrong_accumulator`, `m_buy_fails_miscounting_sold`, `m_close_fails_with_wrong_stage`, `m_claim_fails_changing_the_vault_stage` |
| ATK-36 | Repay beyond the cap (spec I5) | `paid + net ≤ cap`, `paid + pulled ≤ cap` | `deposit_fails_beyond_the_cap`, `m_deposit_reaching_the_cap_pays_the_tail_fee`, `m_pull_up_to_the_cap`, `m_pull_fails_beyond_the_cap`, `buy_fails_over_max_units`, `m_buy_up_to_max_units` |
| ATK-37 | Dodge protocol fees (CF #9) | Treasury (by NFT, same address) gains the fee on top of its balance | `close_funding_fails_without_fee`, `deposit_fails_without_payout_fee`, `m_deposit_fails_reaching_the_cap_without_tail_fee`, `m_deposit_fails_skipping_a_fee_of_one`, `m_close_fails_treasury_short_on_top_of_its_balance`, `m_close_fails_treasury_nft_moved_elsewhere` |
| ATK-38 | Pointless actions that only spend fees or grow state (CF #11) | `sold > 0`, `amount > 0`, `pulled > 0`, `units > 0` | `m_close_fails_with_nothing_sold`, `m_deposit_fails_of_zero`, `m_pull_fails_pulling_nothing`, `m_close_with_a_single_unit_sold`, `m_deposit_of_one_needs_no_treasury`, `m_pull_a_single_unit_of_reserve`, `m_buy_a_single_unit` |

## Outputs, tokens and addresses

| ID | Attack | Rule | Tests |
|---|---|---|---|
| ATK-40 | Junk or extra tokens in the vault or a holding (CF #22) | Vault: ADA + NFT + one stablecoin name; holding: ADA + its units | `deposit_fails_with_junk_token_in_vault`, `m_pull_fails_with_junk_in_vault`, `m_buy_fails_vault_with_second_stable_name`, `m_claim_fails_input_holding_with_junk`, `m_claim_fails_output_holding_with_junk`, `m_refund_fails_holding_with_junk` |
| ATK-41 | Vault loses its NFT (CF #21) | Vault holds exactly its NFT | `m_buy_fails_vault_without_its_nft` |
| ATK-42 | Holding with the wrong amount, at the wrong place, or owned by someone else (CF #2, #5) | `holding_ok`: PLB payment, owner's stake key, exact units, no reference script | `buy_fails_with_holding_owned_by_someone_else`, `m_buy_fails_holding_outside_the_plb`, `m_buy_fails_holding_with_reference_script`, `m_buy_fails_position_with_wrong_units`, `m_buy_fails_position_with_snapshot`, `m_claim_fails_input_holding_with_other_units`, `transfer_fails_with_a_holding_owned_by_another_key` |
| ATK-43 | Take ADA out of a continuing UTxO (CF #32) | Continuing outputs keep at least their ADA | `m_claim_fails_taking_ada_from_the_holding` |
| ATK-44 | Divert the reserve or weaken its lock (CF #2, #5, #18) | Reserve at the note's tagged address, exact amount, beneficiary, locker, schedule | `close_funding_fails_reserve_to_other_beneficiary`, `m_close_fails_reserve_at_another_notes_address`, `m_close_fails_reserve_with_reference_script`, `m_close_fails_reserve_short`, `m_close_fails_reserve_locked_by_someone_else`, `m_close_fails_reserve_vesting_wrong_total`, `m_close_fails_reserve_ending_after_maturity`, `m_close_fails_reserve_with_other_recovery`, `m_close_fails_reserve_empty_vesting_window`, `m_close_without_reserve` |
| ATK-45 | Change outputs mistaken for holdings (CF #17) | Outputs without units are ignored by the transfer logic | `m_transfer_with_a_plain_change_output`, `transfer_to_allowlisted_investors_with_split` |

## Time

| ID | Attack | Rule | Tests |
|---|---|---|---|
| ATK-50 | Buy or close after the deadline, or with an open range (CF #15) | Finite upper bound ≤ `funding_deadline` | `buy_fails_after_the_funding_deadline`, `buy_fails_without_upper_validity_bound`, `close_funding_fails_after_the_deadline`, `m_buy_up_to_the_deadline` |
| ATK-51 | Refund or release during the raise (CF #15, #16) | Lower bound ≥ `funding_deadline` | `refund_fails_before_the_deadline`, `refund_ok_after_the_deadline`, `release_not_during_the_raise`, `m_release_at_the_funding_deadline`, `refund_fails_once_funding_closed` |
| ATK-52 | Back-date or delay the reserve schedule (CF #15) | `now ≤ start ≤ now + max_start_skew` | `m_close_fails_reserve_starting_in_the_past`, `m_close_reserve_starting_at_max_skew`, `m_close_fails_reserve_starting_past_max_skew` |

## Collateral

| ID | Attack | Rule | Tests |
|---|---|---|---|
| ATK-60 | Issuer takes the collateral back early | Release only with the cap repaid or after a failed raise | `release_needs_the_cap_repaid`, `release_after_full_repayment`, `release_after_a_failed_raise` |
| ATK-63 | Close a vault while collateral is pledged, stranding it (F-02; CF #27) | Each pledge is counted: `AddPledge` (or `CreateNote`) mints one pledge token and increments `pledges`; `Release`/`Seize` burn it and decrement; `CloseVault` needs `pledges = 0` | `m_close_vault_fails_with_a_pledge_outstanding`, `vault_counts_a_released_pledge_out`, `m_vault_fails_keeping_the_pledge_count`, `m_vault_fails_settling_without_burning_the_token`, `m_vault_fails_settling_alone`, `m_vault_fails_losing_stable_while_settling`, `m_vault_fails_settling_with_units_minted` |
| ATK-64 | Forge, double-count or misplace a pledge (CF #10, #19, #22, #23) | A counted pledge sits next to the vault, names this note, has a key-address pledger, no reference script and exactly one pledge token; exactly one token minted per pledge | `add_pledge_by_a_guarantor`, `create_note_with_collateral`, `m_add_pledge_fails_without_counting_it`, `m_add_pledge_fails_without_minting_its_token`, `m_add_pledge_fails_minting_two_tokens`, `m_add_pledge_fails_at_another_address`, `m_add_pledge_fails_with_reference_script`, `m_add_pledge_fails_for_another_note`, `m_add_pledge_fails_to_a_script_pledger`, `m_add_pledge_fails_with_two_tokens_in_the_pledge`, `m_add_pledge_fails_taking_stable_from_the_vault`, `m_add_pledge_fails_minting_units`, `m_add_pledge_fails_with_second_script_input`, `m_create_fails_miscounting_collateral`, `m_create_fails_minting_a_spare_pledge_token`, `m_create_fails_with_a_misplaced_pledge` |
| ATK-65 | Use a pledge sent without its token as collateral, or take it from its sender (CF #11, #27) | A tokenless pledge never counted: it can only go back to its own pledger, alone, never be seized | `a_pledge_sent_without_its_token_goes_back_to_its_sender`, `m_loose_pledge_fails_to_anyone_else`, `m_loose_pledge_cannot_be_seized`, `m_loose_pledge_fails_with_second_script_input`, `m_loose_pledge_fails_minting_own_tokens` |
| ATK-61 | Seize early, after repayment, or into someone else (CF #9) | After `recovery`, cap unpaid, trustee (by NFT, same address) gains the full pledge on top of its balance | `seize_not_before_recovery`, `m_seize_at_recovery`, `seize_not_once_repaid`, `seize_must_pay_the_trustee_in_full`, `m_seize_fails_trustee_nft_moved_elsewhere`, `m_seize_fails_counting_what_the_trustee_already_held`, `seize_on_default_into_the_trustee` |
| ATK-62 | Keep, short or mis-route collateral someone else pledged (F-01; CF #5, #9) | `Release` pays the whole pledge to the `pledger` address in its datum (payment and stake credential), so it can be permissionless | `release_is_permissionless`, `release_returns_a_guarantors_pledge_to_the_guarantor`, `m_release_fails_paying_the_issuer_a_guarantors_pledge`, `m_release_fails_returning_less_than_pledged`, `m_release_fails_with_another_stake_credential` |

## Closing (F-02)

| ID | Attack | Rule | Tests |
|---|---|---|---|
| ATK-70 | Close a position early, keep the units, or take more than owed (CF #9, #10) | `ClosePosition` only once `paid ≥ cap`; pays `units × (acc − snapshot) / SCALE` to the owner's key, burns exactly the holding's units, `sold −= units`; owner signs | `close_position_after_repayment`, `close_position_after_claiming_needs_no_payment`, `m_close_position_fails_before_repayment`, `m_close_position_fails_without_burning`, `m_close_position_fails_burning_part`, `m_close_position_fails_overpaying`, `m_close_position_fails_without_owner_signature`, `m_close_position_fails_paying_someone_else`, `m_close_position_fails_without_counting_the_units_out`, `m_close_position_fails_with_second_script_input`, `m_close_position_fails_minting_own_tokens`, `m_close_position_fails_for_another_note`, `m_close_position_fails_with_junk_in_the_holding`, `m_close_position_fails_snapshot_ahead_of_acc` |
| ATK-71 | Close a vault that still owes investors or backs collateral, or someone else's (CF #21, #27) | `CloseVault`: `sold = 0`, `pledges = 0`, repaid (or a raise past its deadline), issuer signs, burns exactly the NFT | `close_vault_of_a_repaid_note`, `close_vault_of_a_failed_raise`, `m_close_vault_fails_during_the_raise`, `m_close_vault_fails_before_repayment`, `m_close_vault_fails_with_units_outstanding`, `m_close_vault_fails_without_the_issuer`, `m_close_vault_fails_keeping_the_nft`, `m_close_vault_fails_minting_units`, `m_close_vault_fails_with_second_script_input`, `manage_mint_only_beside_a_meridian_spend` |
