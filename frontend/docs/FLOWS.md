# Wallet and transaction flows

## Connection, network and authorization

```mermaid
flowchart TD
  Connect[Connect Lace] --> Enable[BrowserWallet.enable]
  Enable --> Address[readWalletAddress checks CIP-30 network ID and test address]
  Address --> Balance[refreshWalletAssets]
  Balance --> Check[refreshKyc reads findAllowlist]
  Check --> Authorized[Authorized investor]
  Check --> Unauthorized[Authorization required]
  Check --> Unavailable[Unable to verify authorization]
  Balance --> Status[renderWalletStatus]
  Check --> Status
```

The wallet session and allow-list are independent. A switch clears the previous eligibility before the next lookup. Returning focus or using Refresh checks the current extension account. Before building, `send` verifies a wallet input is observable through the Preprod provider. CIP-30 network ID 0 identifies testnet and can also represent Preview.

## Purchase and portfolio synchronization

```mermaid
flowchart LR
  Note[Company page] --> Tickets[makeInvestmentReview]
  Tickets --> A[act buy]
  A --> F[Fresh vault and allow-list data]
  F --> B[buyParts113]
  B --> S[send]
  S --> Ready[checkSubmittedTransaction]
  Ready --> Refresh[refresh and refreshKyc]
  Refresh --> Positions[renderPortfolio]
```

## Delivery and reconciliation

```mermaid
flowchart TD
  Build[Building] --> Sign[Awaiting wallet signature]
  Sign --> Reject[Rejected or failed]
  Sign --> Bytes[Signed hash and CBOR retained]
  Bytes --> Expired[Expired before handoff]
  Bytes --> Submit[Submitting through CIP-30]
  Submit --> Received[Submitted]
  Submit --> Unknown[Delivery unknown]
  Received --> Check[Provider confirmation lookup]
  Unknown --> Check
  Check --> Confirmed[Confirmed or failed on-chain]
  Check --> Pending[Keep unresolved record]
```

`send` acquires a browser lock and `submitOnce` persists the transaction hash before handoff. Signed bytes stay in the originating tab’s session storage. The unresolved hash is visible through the Cardanoscan link and remains locked while verification is inconclusive. Meridian never rebuilds or retries such a transaction automatically. A failed on-chain result requires evidence from the provider. Balances and holdings refresh after verified state changes.

## Revenue claim and administration

```mermaid
flowchart LR
  Claim[Claim action] --> Fresh[Read vault and CIP-113 holdings]
  Fresh --> Parts[claimParts113]
  Parts --> Send[send and submitOnce]
  Send --> Verify[checkSubmittedTransaction]
  Verify --> Refresh[Refresh claimable amount]
```

`act` uses the existing builders for mint, buy, claim, create, close, deposit, refund, transfer, reserve and collateral operations. Administrative allow-list changes retain the existing multi-transaction `setAllowlist` path. Explicit hosted self-verification calls `/api/kyc` and can submit separate testnet administration transactions. It takes two transactions, so `verifyWallet` treats the on-chain allow-list as the result: it keeps checking for five minutes if the request fails or the list is busy, and resumes after a page reload.
