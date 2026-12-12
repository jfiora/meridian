# Meridian investor app: design rules (iOS)

The app is for people who have never invested in a private company and may not
be comfortable with phones or finance. Every screen follows these rules. They
apply the brand manual (`brand/guidelines/meridian-brand-manual-v2.0.pdf`),
Apple's Human Interface Guidelines and WCAG 2.1 AA.

## Principles

1. **One star per screen.** Each screen has one big number or one action that
   answers "what matters here?". Everything else is visibly quieter.
2. **Number first, then the meaning.** `$5,500` then "back in about 11.5 months".
   Big figures with a short label are the visuals (brand manual, p. 12).
3. **Three facts up front, the rest one tap away.** Details that only experts
   need (on-chain data, minimum payments, token names) live in a
   `Details` section that opens on tap.
4. **Risk is always visible.** Never hidden in a Details section, never louder
   than it needs to be. Ember is for risk only.
5. **One primary button per screen**, at the bottom, within thumb reach. Its
   label is a verb that says what happens: "Collect $386.40", not "OK".
6. **Plain words.** Use the glossary below. Cardano is the rail, not the reason:
   it appears only where it helps verify something.

## Glossary: what we say instead of jargon

| Don't say | Say | Notes |
|---|---|---|
| USDCx | dollars, `$` | Explained once in Wallet: "Held as USDCx, a digital dollar." |
| Note, revenue-backed note | the company's name; "investment" | "Note" stays only in legal text and Details |
| Cap 1.10x, back at cap | "Get back up to $5,500 (1.10x)" | The multiple stays next to the amount, as the brand requires |
| Epoch, payout epoch | "every month", a date | Never show epoch numbers. Companies pay monthly; investors collect whenever they want |
| Payout | payment | What the company pays you |
| Claim | collect | "Collect $386.40" |
| Funding (stage) | Raising | Badge in gold |
| Active (stage) | Paying back | Badge in lilac |
| Repaid | Paid back | Neutral badge with a check |
| Vault, note token, tx hash, address | Inside "On-chain details" | Only for people who want to verify |
| Network fee ≈ 0.4 ADA | "Network fee: less than $1" | ADA balance lives in Wallet details |
| Passkey | Face ID | "Only you can move your money" |
| Minimum ticket | Minimum investment | |
| Maturity | "Latest by" | "Paid back in about 11.5 months, latest by 18" |
| Expected losses | "We expect about 3% of money invested to be lost" | Shown with the return, never alone |

## Visual rules

- **Type:** section titles are sentence-case `heading` (18 px), not uppercase
  eyebrows. Eyebrows are used at most once per screen. No text under 13 px
  except the tab bar.
- **Color:** Silver Lilac for the primary button and key figures; Horizon Gold
  only for money that belongs to the investor (money to collect, what they get
  back); Ember only for risk and late payments; Violet Steel only for lines.
- **Status badges:** Raising (gold), Paying back (lilac), Paid back (neutral
  with a check), Late (Ember).
- **Touch:** every tappable thing is at least 44×44 pt and has an
  accessibility label.
- **Contrast:** Quartz text 13:1 on cards; Haze (secondary) 5.5:1 on cards.
  Never Haze text on the `track` color, never Violet Steel text.
- **iOS only:** large titles on tab screens, compact title with a back arrow on
  pushed screens, grouped lists in Profile.
