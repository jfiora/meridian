# Company payments: collecting the debt and paying investors

> Status: implemented off-chain (`backend/src/company/`, `frontend/src/company.ts`) and covered by
> tests against simulated providers. Not yet run against real Mercado Pago, Stripe, Ripio, Bridge
> or xReserve accounts. Testnets only. The validators are unchanged.

## Actors

- **Company**: signs in with email and password, by invitation. No wallet.
- **Meridian treasury**: holds the Mercado Pago and Stripe accounts that charge companies, the Ripio
  and Bridge accounts, one Ethereum wallet and one Cardano settlement wallet.
- **Investors**: unchanged. They claim from the vault.

## The debt

| Term | Meaning |
|---|---|
| Total | What investors must receive (`cap`). Set by Meridian with `npm run company -- open`; no route changes it. |
| Share | Percentage of monthly sales. |
| Minimum | Least to pay each month. |
| Installment | `min(left, max(share × net sales, minimum))`, one per month, charged on the 5th of the next one. |
| Next charge | Every unpaid installment together, so arrears are never postponed. |

Net sales are paid payments less refunds. Disputed and failed ones don't count, and refunds that arrive
after a month is closed don't change it. A month waits for every connected account to be read past its
end, and for an exchange rate for each currency, until two days before billing day (the 3rd). Then it is
closed anyway: the share is taken from the sales that could be counted, and never less than the minimum.
A month closed after billing day is due on the next one, so it is never late by Meridian's fault.

The subscription's amount follows the next charge, and the ARS rate when it moves more than 1%. Each
charge is valued at the day's rate. Once everything owed is collected and on its way to investors, the
subscription ends, so the last installment is never charged twice.

### What "can't be cancelled" means

- **C1** The debt is Meridian's record and the vault's `cap − paid`. The subscription only collects it.
- **C2** No route pauses, cancels or lowers the subscription. It ends when the debt is repaid.
  The account that pays can be another one than the one whose sales are read: the portal only
  suggests the connected one, and reads the subscription's state again when the company comes back.
- **C3** An account can be closed only with nothing left to pay.
- **C4** If the subscription stops, or sales access is revoked, the standing is `breach`, the debt is
  unchanged and installments keep accruing. Only an active subscription cures a stopped one.
- **C5** Standing is derived on every read, never stored or received from a client.
- **C6** The sales account can't be swapped for another without Meridian.

No software can stop a company from revoking access at Mercado Pago or Stripe, blocking a card or
emptying an account: both providers let the account owner disconnect an app. What makes the debt
enforceable is the signed agreement and the collateral (`Seize` after `recovery`). The terms in
`terms.ts` record consent to the debit; a lawyer has to write the agreement.

## From a charge to the vault

```
Mercado Pago (ARS) ── bank transfer ─▶ Ripio CVU ─────┐
                                                      ├─▶ USDC on Ethereum ─▶ Circle xReserve ─▶ USDCx on Cardano ─▶ vault Deposit
Stripe (USD) ───────── payout ───────▶ Bridge account ┘
```

States: `collected → transferring → usdc → bridging → bridged → depositing → deposited`, or `review`.

- **S1** A charge is recorded once (unique by provider and payment id).
- **S2** The debt goes down by what investors receive, after provider fees, exchange and the payout fee.
- **S3** Each transaction's hash is saved before it is sent. An interrupted step is looked up, never
  repeated; after an hour without an answer it goes to `review`.
- **S4** A conversion is matched to a charge by currency and exact amount, so each charge is
  transferred on its own.
- **S5** A note is paid in its own stablecoin. Bridged USDCx only reaches notes created with USDCx.
- **S6** A step moves a charge only from the state it was read in, so two servers can't repeat it.
- **S7** A charge that stops moving goes to `review`: a day of failures before a transaction is sent, an
  hour without finding one that was sent, or 7 days without a conversion. `npm run company -- retry`
  puts it back once a person checked on the explorer that its last transaction never landed.
- **S8** A provider that is down holds back only the charges that need it.

## Why these providers (checked on 2026-12-15)

| Option | Result |
|---|---|
| **Circle xReserve** | Chosen. Issues USDCx on Cardano, backed 1:1 by USDC, with [no deposit fee](https://developers.circle.com/xreserve/references/fees.md) beyond gas. Ethereum and Arc are the [direct sources](https://developers.circle.com/xreserve/references/supported-blockchains-and-domains.md). |
| **Ripio B2B** (ARS) | Chosen. A [persistent CVU](https://docs.ripio.com/ramps-api/on-ramp/create-on-ramp-session.md) converts each deposit and sends it to a wallet, with a sandbox. Live networks have to be confirmed with the account. |
| **Bridge** (USD) | Chosen. A [virtual account](https://apidocs.bridge.xyz/platform/orchestration/virtual_accounts/virtual-account.md) turns ACH and wires into USDC on Ethereum. No ARS. |
| Manteca (ARS) | Backup. Sends [USDC on Ethereum](https://developers.manteca.dev/docs/supported-networks), with per-identity limits to negotiate. Its on-ramp flow was not reviewed in full. |
| Bitso | Not chosen. Its [business API](https://docs.bitso.com/bitso-payouts-funding/docs/managing-business-customers-via-api.md) is limited to money transmitters. |

None of the fiat providers was found to deliver USDC or USDCx directly on Cardano.

## Known gaps

- **Mercado Pago to Ripio is a manual bank transfer** (`npm run company -- transfers`): no API for it was confirmed.
- Ripio's sandbox example pays out a test token, not Sepolia USDC, so a sandbox run needs Sepolia USDC in the treasury wallet.
- Deposits into a CVU from someone else's account can have tax withheld; the transfer must come from Meridian's own account.
- Argentina was not in the Stripe documentation consulted as a country for Connect debits. Confirm which companies can use Stripe.
- Mercado Pago: the largest amount a subscription accepts, and whether payers can stop it themselves, were not documented. C4 covers the second.
- Lending, collecting for third parties and handling stablecoins may be regulated. Needs legal advice before real money.
- Settlement is locked to Sepolia and Cardano preprod in code, but the fiat side is not: live Mercado
  Pago, Stripe, Ripio or Bridge credentials would be accepted. Use sandbox credentials only.
- `SETTLEMENT_MODE` defaults to `simulated`, which mints test dollars into the vault. A live run needs
  `live`, a note created in USDCx, and a first manual xReserve deposit to confirm USDCx's preprod policy
  id and decimals (`xreserve.ts`), which Circle's public pages don't list.
- Ripio and Bridge conversions are matched by amount, not by company: `transfers` tells the treasury to
  send two charges of the same amount one after the other.
- If a deposit is larger than what the vault still accepts, the rest stays in the settlement wallet and
  is not tracked yet.
- Stripe payouts need a manual payout schedule; a payout made before the funds are available fails and
  Stripe repeats that answer for a day.
- Jobs are not coordinated between servers beyond S6: run one.
