# Meridian brand kit

Everything you need to make something look like Meridian: logos, icons, colors, type, illustration, social and document templates.
Brand kit **v2.0 · December 2026**. The full rules are in [`guidelines/meridian-brand-manual-v2.0.pdf`](guidelines/meridian-brand-manual-v2.0.pdf). This page is the short version.

> **A smarter architecture for capital.**
> Transparent finance. Programmable infrastructure.

## What's where

| Folder | Contents |
|---|---|
| [`logo/`](logo/) | `svg/` master vectors and `png/` transparent exports. Four layouts (horizontal, stacked, symbol, wordmark) × four colors. `*-on-background.png` include the background |
| [`icons/`](icons/) | `favicon.svg`, `favicon.ico`, `favicon-32.png`, `apple-touch-icon-180.png`, `icon-192.png`, `icon-512.png`, `avatar-square-1024.png` (social profile picture) |
| [`tokens/`](tokens/) | `tokens.css` (CSS variables, dark + light theme) and `tokens.json` (same values, for JS/Tailwind/Figma) |
| [`illustration/`](illustration/) | The orbits, dark and light, SVG + PNG |
| [`social/`](social/) | X header 1500×500, LinkedIn banner, Open Graph 1200×630, three 1080×1080 posts. `editable-html/` holds the source of each one |
| [`templates/`](templates/) | 16:9 deck layouts and an A4 document template (PDF) |
| [`stationery/`](stationery/) | Business card (print PDF, 85×55 mm + 3 mm bleed) and the HTML email signature |
| [`guidelines/`](guidelines/) | The brand manual |

## Which logo file

| You're making… | Use |
|---|---|
| A dark UI, header, slide (default) | `logo/svg/meridian-horizontal-dark.svg` |
| Something on white or Quartz | `logo/svg/meridian-horizontal-light.svg` |
| A square, a cover, a social post | `logo/svg/meridian-stacked-dark.svg` |
| An avatar, app icon, small space | `logo/svg/meridian-symbol-dark.svg` (below 32 px: `icons/favicon.svg`) |
| One color over a photo | `logo/svg/meridian-*-white.svg` |
| One color in print, light paper | `logo/svg/meridian-*-quantum.svg` |

`dark` = for dark backgrounds (Quantum / Dark Alloy). `light` = for white / Quartz backgrounds.

## Using it in code

```html
<link rel="stylesheet" href="brand/tokens/tokens.css" />
<link rel="icon" href="brand/icons/favicon.svg" type="image/svg+xml" />
```

```css
body   { background: var(--mer-bg); color: var(--mer-text); font-family: var(--mer-font); }
.card  { background: var(--mer-surface); border: var(--mer-hairline); }
.button { background: var(--mer-accent); color: var(--mer-accent-ink); border-radius: var(--mer-radius-pill); }
```

Dark (Quantum) is the default. Put `data-theme="paper"` on any element for the light theme: tables, long text, documents.

## Colors

| | Hex | Use |
|---|---|---|
| **Quantum** | `#141318` | Home ground, ~60% of a dark layout |
| **Dark Alloy** | `#25232C` | Cards and surfaces |
| **Violet Steel** | `#6F687E` | Globe, orbits, hairlines. **Lines only, never text** |
| **Silver Lilac** | `#B7B1CB` | Accent: peak, buttons, key figures. **Never as text on white** (use Deep Violet) |
| **Quartz** | `#EEEAF4` | Text on dark, light panels |
| Haze · Dusk | `#9D97AF` · `#5E5870` | Secondary text on dark · on light |
| Deep Violet | `#4E4766` | Accent on white |
| Horizon Gold | `#E3A04A` | Investor highlights only |
| Ember | `#E07A68` | **Risk only** |

Charts, in order: `#9D8AD5` `#D18E35` `#04A19B` `#C65B48` (on dark) · `#6E62AA` `#C48225` `#018D87` `#AE3F2C` (on light).

## Type

[Inter](https://rsms.me/inter) everywhere (free, SIL OFL): 400 Regular, 500 Medium, 600 SemiBold, 700 Bold. Fallback Helvetica Neue, Arial.
Figures always with tabular numbers (`font-variant-numeric: tabular-nums`).

## Rules that matter

- **Never retype the wordmark** or redraw the symbol: always use the files in `logo/`.
- Clear space around the logo = ¼ of the symbol's diameter. Minimum width: horizontal 120 px, stacked 64 px, symbol 24 px.
- Don't stretch, recolor the peak (Λ), add shadows, use the dark version on white, or place the logo over the orbits.
- No clichés: coins, rockets, piggy banks, handshakes, neon gradients, glowing blockchain cubes.
- Voice: like a careful CFO. Numbers first, risk always next to return. Never promise returns or liquidity. Any post with figures carries *"Illustrative example, not an offer."*
- Cardano is the rail, not the reason to invest: it makes repayment verifiable, it is never presented as a guarantee.

## Open decisions

Items marked *proposal* in the manual still need team approval: the support colors and chart palette, Inter vs Lato, the trademark search, and CMYK values (confirm with a printer proof).
