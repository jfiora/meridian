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

Without configuration, local development reads Preprod through the published app’s API. To use your own provider, set one in `frontend/.env.local`. Refer to [the variable template](.env.example). `VITE_BLOCKFROST_PROJECT_ID`, `VITE_DEMETER_BLOCKFROST_KEY` and `VITE_KOIOS_TOKEN` are browser-visible in Vite builds. Use them for local testing only. Hosted builds normally use the same-origin `/api/blockfrost` route with server-side keys configured on Vercel.

## Try Preprod

1. Enable Lace in the browser and select **Cardano Preprod**.
2. Copy your testnet payment address in Wallet and request test ADA from the [Cardano faucet](https://docs.cardano.org/cardano-testnets/tools/faucet). Select the Pre-production network.
3. Connect Lace in Wallet. **Add $10,000 in test dollars** mints tUSDCx and requires approval in the wallet.
4. Eligibility is read from the deployment’s allow-list. **Verify my wallet** adds it automatically on this testnet deployment. Administrators can also add addresses at `#/admin`.
5. Choose a company, select **Invest**, enter an amount and review it. Lace shows signing and the network fee. Use Activity and the Cardanoscan receipt to check the result.

Portfolio shows positions and claimable amounts. Each company’s page has its payment history, your holding, transfers and refunds, and the operations its issuer can run. **For companies** takes an application and, once it is approved at `#/admin`, opens the offer form. On this test version both sides live in the same browser. The frontend provides eligibility feedback while the protocol enforces its own rules.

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
- [Product context](../PRODUCT.md) and [Quantum design system](../DESIGN.md)
- [Meridian protocol](../spec/meridian.md), [CIP-113 integration](../spec/cip113.md) and [repository instructions](../AGENTS.md)

Sample company profiles live in `src/content/companies.ts`, keyed by note ID: update the IDs after a redeploy. Preserve the blueprint and environment boundaries. Test operations in isolation before signing with a real wallet.
