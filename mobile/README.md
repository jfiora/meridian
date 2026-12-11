# Meridian — investor app (mobile)

Expo (React Native) app for investors, iOS and Android. It follows the Figma
file **Meridian — Investor app**; colors and type come from `brand/tokens`.

**Status:** clickable prototype with sample data (`src/data/mock.ts`). No chain
access, no real wallet and no real signing yet: investing and claiming update an
in-memory store that resets when the app reloads.

## Run it on your phone

1. Install **Expo Go** on the phone (App Store / Play Store).
2. Install the tunnel helper once: `npm i -g @expo/ngrok`.
3. From this folder: `just dev` (or `npx expo start --tunnel`).
4. iPhone: scan the QR with the Camera app. Android: scan it from Expo Go.

The tunnel is needed when the dev machine can't be reached on the local network
(WSL2, office Wi-Fi). On the same network, `npx expo start` without `--tunnel`
is faster.

## Run it as a native app (Mac + Xcode, real Face ID)

Needs a Mac with Xcode, Node 22+ and CocoaPods (`brew install cocoapods`).

1. Xcode → Settings → Accounts: add your Apple ID (a free one works; the app
   expires after 7 days and has to be reinstalled).
2. iPhone: connect it by cable, trust the Mac, and turn on Settings → Privacy &
   Security → **Developer Mode** (the phone restarts).
3. From this folder:
   ```bash
   npm install
   npx expo run:ios --device
   ```
   This generates `ios/` (git-ignored, never edit it by hand), builds with
   Xcode and installs the app. If signing fails, open `ios/Meridian.xcworkspace`,
   pick your team under Signing & Capabilities, and run again.
4. First launch: Settings → General → VPN & Device Management → trust your
   developer profile.

After that, `npx expo start` on the Mac serves JS changes to the installed app
(same Wi-Fi, no tunnel). Rebuild with `run:ios` only when native dependencies
or `app.json` change.

## Commands

```bash
just dev     # dev server with tunnel
just build   # typecheck + bundle iOS and Android
just clean
```

## Layout

```
src/app/            routes (Expo Router): every file is a screen
  welcome, sign-in, verify, wallet-ready     onboarding
  (tabs)/portfolio, explore, activity, wallet
  note/[id], invest/[id], review/[id], invested/[id]   invest flow
  position/[id], claimed, profile
src/components/     ui.tsx (Button, Badge, Progress, Row, Card, Screen), cards.tsx, Icon.tsx
src/data/           mock.ts (sample notes/positions), store.tsx (in-memory state)
src/theme.ts        Meridian tokens (Quantum theme)
```

## Next steps

1. **Real data (preprod):** read vaults, positions and pending payouts with the
   off-chain library (`listVaults`, `findPositions`, `pendingPayout`,
   `fetchCompany`) behind a small API or directly with Koios/Blockfrost.
2. **Embedded wallet and signing:** needs a development build (`eas build
   --profile development`), since Expo Go doesn't include the wallet SDK and
   doesn't support Face ID. Installing a dev build on an iPhone requires an
   Apple Developer account.
3. **Transactions:** Buy, Claim, Refund and Transfer, built with the off-chain
   parts functions and signed by the embedded wallet.
