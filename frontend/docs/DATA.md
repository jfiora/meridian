# Data, errors and troubleshooting

```mermaid
flowchart TD
  Chain[Verified chain data] --> Note[Note model]
  Metadata[Company metadata in the creation transaction] --> Note
  Sample[content/companies.ts, by note ID] --> Note
  Note --> Screens[Screens]
  Transactions[The note's transactions] --> History[services/history.ts] --> Screens
```

Amounts, terms, status, holdings, eligibility and history come from the chain. A company's name, sector and description come from its creation transaction. `content/companies.ts` adds the sample profile of the demo companies: city, customers, use of funds, sales, share of sales, expected months and expected losses. The page labels them as fictional, and no transaction uses them. The yearly estimate is computed from those terms by `yearlyReturn` in `format.ts`, after expected losses.

A note without a sample profile shows only what is on-chain. A provider failure is reported as an error; empty and zero are valid results when reads succeed.

### Common issues

| Symptom | Check |
|---|---|
| Wrong network | Choose Preprod in Lace, reconnect and fund a Preprod address. |
| HTTP 404 when loading parameters | Confirm the Preprod provider or hosted rewrite for `/api/blockfrost/epochs/latest/parameters`. Static hosting does not supply that route. |
| HTTP 405 or delivery unknown | Look up the existing hash in Cardanoscan. Meridian locks further operations while it checks the original hash. |
| Investor authorization unavailable | Refresh after provider recovery and check the selected account. |
| ADA or tUSDCx unavailable | Refresh the wallet. Use the faucet for test ADA and the wallet’s Preprod tools for tUSDCx. |
| No sales chart or expected time | The note has no profile in `content/companies.ts`. |
| Cloud preview authentication | Open the owner-authorized portal. Its authentication is separate from the wallet extension. |

A 404 from lookup is inconclusive while a transaction can still propagate. Do not clear browser storage as a recovery mechanism for an unresolved operation.
