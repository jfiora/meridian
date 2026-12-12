# Architecture and components

`src/main.ts` composes the workspace and binds Meridian transaction operations. `services/preprod.ts` wires the configured provider and sanitizes diagnostics. `components/operation-feedback.ts` updates Activity, the transaction status and the investment receipt. Keep protocol quantities as bigint values until presentation. `workspace.ts` coordinates navigation, activity and issuer form presentation. `dashboard.ts` renders the capital overview. `investor.ts` contains Portfolio and investment/detail dialogs. `components/card-flip.ts` owns the common flip behavior. `motion.ts` owns layout, progress and numerical transitions. CSS tokens and native controls define the shared component vocabulary. `state/wallet.ts` exposes the connection, provider and eligibility view state.

```mermaid
flowchart LR
  H[index.html] --> M[main.ts]
  M --> W[setupWorkspace]
  M --> D[renderOverview]
  M --> I[renderPositions and dialogs]
  M --> P[loadPresentationProfiles]
  M --> B[off-chain browser bindings]
  M --> S[submitOnce]
  M --> A[walletState]
  B --> C[Cardano Preprod]
  S --> L[Lace CIP-30 submitTx]
```

```mermaid
flowchart TD
  Shell[Header and navigation] --> Explore[Explore]
  Shell --> Portfolio[Portfolio]
  Shell --> Wallet[Wallet]
  Shell --> Activity[Activity]
  Explore --> Front[Issuer front face]
  Explore --> Back[Holdings and actions]
  Portfolio --> Position[Position front face]
  Portfolio --> Company[Company back face]
  Back --> Flip[bindCardFlips]
  Company --> Flip
  Front --> Detail[showNoteDetails]
  Detail --> Review[makeInvestmentReview]
```

### Card interactions

```mermaid
stateDiagram-v2
  [*] --> Front
  Front --> Turning: toggle
  Turning --> Back: transition completes
  Back --> Returning: toggle or Escape
  Returning --> Front: transition completes
```

Inactive card faces use `inert`. Reduced motion removes the transition and enables the active face immediately. Native dialogs support Escape and focus restoration. Status text and tooltips include a text equivalent. Portfolio labels note-wide progress independently of the current holding.
