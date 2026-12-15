# Meridian mobile API

A small HTTP API for the iOS app (`../mobile`). [Hono](https://hono.dev) routes
URLs to handlers, which read a SQLite database (Node's built-in `node:sqlite`)
and the chain (through `../off-chain`).

```
src/index.ts   routes: one handler per URL
src/chain.ts   everything that touches Cardano (reads, tx builds, submit, onboarding)
src/db.ts      SQLite: users, company profiles, activity
src/seed.ts    company profiles the database starts with
```

## Run

```bash
cp .env.example .env.local   # fill in a chain provider and the admin mnemonic
just dev                     # http://localhost:8787
```

Without a chain provider the API still serves the company list from the database;
everything on-chain answers 503.

## How signing works

The user's key never leaves the phone. For every action:

1. The app asks for a transaction: `POST /tx/buy` (or `claim`, `refund`, `add-money`, `withdraw`).
   The server builds it, unsigned, with the user's address paying the fees, and returns `{ tx, txHash, amount }`.
2. The app asks for Face ID, reads its key from the iOS keychain and signs `txHash` (Ed25519).
3. The app sends `POST /tx/submit { tx, txHash, vkey, signature }`. The server attaches the signature and sends the tx.

## Endpoints

| Method | Path | What |
|---|---|---|
| GET | `/health` | `{ chain, onboarding }`: what is configured |
| POST | `/users` `{ address, name }` | Sign up. Starts onboarding: test ADA for fees, then the investor allow-list |
| GET | `/users/:address` | The user and onboarding status (`funded`, `kyc`) |
| GET | `/notes` | Companies: profile from the database, live figures from the chain |
| GET | `/notes/:id` | One company |
| GET | `/portfolio/:address` | Dollar balance, test ADA, positions with what is ready to collect |
| GET | `/activity/:address` | What the user did through the app |
| POST | `/tx/buy` `{ address, noteId, amount }` | Invest (amount in dollars) |
| POST | `/tx/claim` `{ address, noteId }` | Collect what a company paid |
| POST | `/tx/refund` `{ address, noteId }` | Get money back when a raise was not closed by its deadline |
| POST | `/tx/add-money` `{ address, amount }` | Mint test dollars (stands in for a card top-up) |
| POST | `/tx/withdraw` `{ address, to, amount }` | Send dollars to another address |
| GET | `/tx/:hash` | `{ confirmed }`: whether a sent tx is on-chain yet |
| POST | `/tx/submit` `{ tx, txHash, vkey, signature }` | Attach the phone's signature and send |

A company is open for investment once its row has a `note_id` (an on-chain note).
Notes found on-chain without a row are added on their own, from the note's metadata.
To link a sample company to a note:

```bash
sqlite3 meridian.db "update companies set note_id = '<noteId>' where id = 'mrd-027'"
```

Testnet only: the investor endpoints have no sessions or auth beyond the wallet address. Good enough for the demo.

## Company portal

Companies sign in at `#/company` in the web app, apart from investors. The design, rules and provider
choices are in [`spec/company-payments.md`](../spec/company-payments.md).

```
src/company/obligation.ts   the debt's rules, as pure functions
src/company/billing.ts      sales, installments, subscription amount, provider notices
src/company/rails/          Mercado Pago and Stripe
src/company/ramps.ts        pesos and dollars to USDC (Ripio, Bridge)
src/company/xreserve.ts     USDC to USDCx on Cardano (Circle)
src/company/settlement.ts   each charge's trip to the vault
src/company/routes.ts       the portal's API and the webhooks
src/company/admin.ts        treasury commands
```

Try it with made-up data, without any credentials:

```bash
npm run company -- sample   # prints a link to set a password
just dev                    # and, in another terminal: just -f ../frontend/Justfile dev
```

For a real company: `npm run company -- open <id> --total 275000 --minimum 11000`, then `invite <id> <email>`.
Every 5 minutes the server reads sales, closes finished months, updates subscriptions and settles charges.
`npm run company -- transfers` lists the pesos to send to Ripio, `review` what needs a person, and
`retry <charge id> usdc|bridged` sends one back after checking on the explorer that its last transaction
never landed. A company's "Update now" reads only its own accounts, once a minute.
Run one server only: the jobs are not coordinated between several.
