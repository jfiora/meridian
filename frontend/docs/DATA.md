# Data, errors and troubleshooting

```mermaid
flowchart TD
  Verified[Verified chain data] --> UI[Financial amounts, eligibility and operations]
  Metadata[On-chain company metadata] --> Resolve[resolvePresentation]
  Application[Trusted application profile feed] --> Resolve
  Local[Opt-in local adapter] --> Resolve
  Resolve --> Display[Company labels, description, imagery and history]
  Resolve --> Missing[Unavailable presentation]
```

Live company metadata takes priority. An optional issuer feed supplies linked presentation data by stable note ID. A development-only adapter can add eligible missing metadata using `?presentation=local`. The adapter and corresponding dataset stay outside Git and production. A provider failure is reported as an error. Empty and zero remain valid results when chain reads succeed. Financial values, eligibility and transaction inputs never use the local adapter.

### Common issues

| Symptom | Check |
|---|---|
| Wrong network | Choose Preprod in Lace, reconnect and fund a Preprod address. |
| HTTP 404 when loading parameters | Confirm the Preprod provider or hosted rewrite for `/api/blockfrost/epochs/latest/parameters`. Static hosting does not supply that route. |
| HTTP 405 or delivery unknown | Look up the existing hash in Cardanoscan. Meridian locks further operations while it checks the original hash. |
| Investor authorization unavailable | Refresh after provider recovery and check the selected account. |
| ADA or tUSDCx unavailable | Refresh the wallet. Use the faucet for test ADA and the wallet’s Preprod tools for tUSDCx. |
| Missing revenue chart | The application has no reported history for the note. |
| Cloud preview authentication | Open the owner-authorized portal. Its authentication is separate from the wallet extension. |

A 404 from lookup is inconclusive while a transaction can still propagate. Do not clear browser storage as a recovery mechanism for an unresolved operation.
