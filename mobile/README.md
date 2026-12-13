# Meridian — investor app (mobile)

Expo (React Native) app for investors, iOS only. Colors and type come from
`brand/tokens`; the design rules and the plain-language glossary are in
[`DESIGN.md`](DESIGN.md). The app was redesigned in code (December 2026) and is
ahead of the Figma file **Meridian — Investor app**.

**Status:** works on Cardano preprod through the Meridian API in
[`../backend`](../backend/README.md), which has to be running. The wallet is a real
key on the phone; investing, collecting, adding and withdrawing test dollars are
signed transactions. The ID photos, the face scan, the sample companies' figures and
the Apple Wallet withdrawal are simulated (see
[What is simulated](../README.md#what-is-simulated)). Refunds exist in the API but
have no screen yet; use the web app for them.

## Preview it in the browser (fastest)

`just web` (or `npx expo start --web`), then open `http://localhost:8081`. On a
desktop the app shows at iPhone width; for a real feel, open
`http://<your-mac-ip>:8081` in Safari on the iPhone (same Wi-Fi). Changes reload
live. Face ID and haptics are skipped on the web.

## Run it on your phone

1. Install **Expo Go** on the phone (App Store / Play Store).
2. Install the tunnel helper once: `npm i -g @expo/ngrok`.
3. From this folder: `just dev` (or `npx expo start --tunnel`).
4. Scan the QR with the iPhone Camera app.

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
just build   # typecheck + bundle iOS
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
src/data/           store.tsx (state from the API), photos.ts, kyc.ts
src/theme.ts        Meridian tokens (Quantum theme)
```

## Backend and wallet

The app reads and acts through the Meridian API in [`../backend`](../backend/README.md).
Run it next to Metro (`just -f ../backend/Justfile dev`); the app finds it on the
same computer at port 8787. To use another URL (an ngrok tunnel, a server), set
`EXPO_PUBLIC_API_URL` before `npx expo start`.

The wallet is one Ed25519 key created on the phone and kept in the iOS keychain
behind Face ID (`src/lib/wallet.ts`). The server builds each transaction, the
phone signs its hash, and the server sends it. The key never leaves the phone.
`expo-secure-store` and `expo-crypto` are native modules: rebuild the app in
Xcode (or `npx expo run:ios`) after pulling them.
