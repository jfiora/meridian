# Architecture and components

`src/main.ts` owns the wallet session, the transaction operations and one `Note` model per vault (`views/note-model.ts`), rebuilt on every refresh. `render()` draws the current screen from that model. Keep protocol quantities as bigint until `format.ts` writes them.

```mermaid
flowchart LR
  H[index.html] --> M[main.ts]
  M --> W[workspace.ts: routes, offer summary, visit activity]
  M --> V[views: invest, note, portfolio]
  M --> I[investor.ts: investment dialog]
  M --> Y[services/history.ts]
  M --> S[submission.ts: submitOnce]
  M --> B[off-chain browser bindings]
  B --> C[Cardano Preprod]
  S --> L[CIP-30 submitTx]
```

| Route | Screen |
|---|---|
| `#/` | Invest: open offers and funded companies |
| `#/note/<id prefix>` | A company: offer, business, payment history, risks, contract, holding and operations |
| `#/portfolio` | The investor's money |
| `#/activity` | This visit's transactions and the latest on-chain activity |
| `#/wallet` | Connect, verify, invest; balances and test funds |
| `#/companies` | Apply, follow the review, create an offer once approved, and manage issued notes |
| `#/company` | Company account: email sign-in, debt, solvency, sales, charges and customers’ payments. Served by `backend/` (`VITE_COMPANY_API`) |
| `#/admin` | Company applications, allow-list and technical log. Not linked from the app |

Views return HTML strings: escape chain text with `esc()`. `paint()` replaces content only when it changed and keeps typed values, open sections and focus. Buttons with `data-action` are handled by one listener in `main.ts` and disabled together by `updateActionButtons()`.

`history.ts` compares each vault output with the previous one to tell what every transaction did. Confirmed transactions are cached for the visit.

`application.ts` runs the selection process: application, review, call and decision. The web app has no hosted database, so the application and the reviewer's decision stay in this browser's storage. It is a product gate only: the contracts let any wallet create a note. A production version needs a server, authenticated reviewers and an on-chain check of the approval.
