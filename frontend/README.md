# Meridian web app

Meridian is a Vanilla TypeScript and Vite application for Cardano revenue-backed notes. It displays funding and repayments, connects CIP-30 wallets and supports the investor, issuer and administrative operations authorized by the deployment.

## Run locally

Use the current Node LTS, npm and a checkout of the repository. Run these commands from the repository root.

```sh
npm ci --prefix off-chain
npm ci --prefix frontend
npm --prefix off-chain run bundle-blueprint
npm --prefix frontend run dev
```

Local development uses one Preprod provider from `frontend/.env.local`. Refer to [the variable template](.env.example). `VITE_BLOCKFROST_PROJECT_ID`, `VITE_DEMETER_BLOCKFROST_KEY` and `VITE_KOIOS_TOKEN` are browser-visible in Vite builds. Use them for local testing only. `VITE_MERIDIAN_PROFILE_API_URL` optionally supplies a trusted issuer profile feed. Hosted builds normally use the same-origin `/api/blockfrost` route with server-side keys configured on Vercel.

## Try Preprod

1. Enable Lace in the browser and select **Cardano Preprod**.
2. Copy your testnet payment address in Wallet and request test ADA from the [Cardano faucet](https://docs.cardano.org/cardano-testnets/tools/faucet). Select the Pre-production network.
3. Connect Lace, refresh the wallet and check the ADA and tUSDCx rows. **Mint tUSDCx** issues test assets and requires approval in the wallet.
4. Eligibility is read from the deployment’s allow-list. **Verify my test wallet** is an explicit hosted testnet action. The administrative control retains its existing authorization requirements.
5. Open Explore, choose a funding note, select **Invest**, enter a ticket quantity and review the quote. Lace shows signing and the network fee. Use Activity and the Cardanoscan receipt to check the result.

Portfolio shows positions and claimable amounts. The relevant note opens holdings, transfers, claims or refunds. Issuer controls expose creation, closing, revenue, reserve and collateral operations where the existing deployment supports them. The frontend provides eligibility feedback while the protocol enforces its own rules.

## Build, test and deploy

| Command | Purpose |
|---|---|
| `npm --prefix frontend run dev` | Vite development server |
| `npm --prefix frontend run build` | TypeScript validation and production bundle |
| `npm --prefix frontend run preview` | Local static serving of `dist` |
| `node --test frontend/tests/*.test.mjs` | Isolated transaction delivery checks for current Node LTS |

The Vercel deployment is defined in [vercel.json](vercel.json). Its build bundles the checked-in blueprint and runs frontend compilation. Deploy previews with the Preprod backend when exercising live wallet reads. A static local preview can display the shell and report provider unavailability until the configured data route is available.

## Engineering references

- [Architecture and components](docs/ARCHITECTURE.md)
- [Wallet and transaction flows](docs/FLOWS.md)
- [Data and troubleshooting](docs/DATA.md)
- [QA and repository synchronization](docs/QA-REPORT.md)
- [Product context](../PRODUCT.md) and [Quantum design system](../DESIGN.md)
- [Meridian protocol](../spec/meridian.md), [CIP-113 integration](../spec/cip113.md) and [repository instructions](../AGENTS.md)

Keep fixture data and preview adapters outside the production bundle. Preserve the blueprint and environment boundaries. Test operations in isolation before signing with a real wallet.
