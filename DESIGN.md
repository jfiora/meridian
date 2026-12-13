---
name: Meridian Web
description: Revenue-backed notes and investor operations.
colors:
  background: "#141318"
  surface: "#25232C"
  text: "#EEEAF4"
  muted: "#9D97AF"
  accent: "#B7B1CB"
  structure: "#34313D"
  highlight: "#E3A04A"
  risk: "#E07A68"
---

# Meridian Web

## Overview

The [Meridian Brand Manual v2.0](brand/guidelines/meridian-brand-manual-v2.0.pdf) governs the web application. Quantum is the dark theme selected for this release. Paper is reserved for approved light materials. The screens follow the same principles and glossary as the mobile app ([mobile/DESIGN.md](mobile/DESIGN.md)): one thing that matters per screen, the number before its meaning, plain words, and risk always visible.

## Colors

Use Quantum for the workspace, Dark Alloy for cards and Violet Steel for structural details. Silver Lilac is the ordinary interaction accent. Horizon Gold marks funding and claimable balances. Ember marks risk and failed states. Use the official chart palette when there are distinct data series.

## Typography

Use Inter with Helvetica Neue and Arial fallbacks. The manual records Inter as a proposal relative to Lato, and Inter is the selected web face. Use weights 400, 500, 600 or 700 and tabular figures for financial amounts.

| Role | Size / line height | Weight |
|---|---|---|
| Display XL | 64 / 68 px | 600 |
| Display L | 44 / 48 px | 600 |
| H1 | 32 / 38 px | 600 |
| H2 | 24 / 30 px | 600 |
| Section title | 20 / 26 px | 600 |
| Body L | 17 / 26 px | 400 |
| Body | 15 / 22 px | 400 |
| Caption | 12 / 16 px | 500 |
| Eyebrow | 11 px, +0.18em tracking | 700 |

## Layout

Every screen answers one question first: which companies can I fund (Invest), is this one worth it (company page), what can I collect (Portfolio), what do I do next (Wallet). One primary button per screen. Each company has its own page and link; the offer stays in view beside it on desktop and comes first on mobile. Issuer tools live in For companies, and team tools in `#/admin`, outside the investor's path.

## Elevation & Depth

Use Quantum surfaces and hairlines for grouping, not shadows. Cards are for offers and for money; lists and sections are separated by hairlines and space.

## Shapes

Use pill-shaped controls and compact status badges. Preserve the logo's proportions, clear space and approved artwork. Line icons use rounded strokes around 1.5 px.

## Components

Status badges: Raising (gold), Paying back (lilac), Paid back (neutral), Late and In default (Ember). Money and dates are always written by `frontend/src/format.ts`. Every on-chain movement links to its receipt. Note IDs, addresses and contract operations open on demand.

## Do's and Don'ts

Keep the logo as artwork and use approved imagery with provenance. Company photos must be licensed, credited and free of third-party brands. Sample company profiles are labeled as fictional on the page that shows them. Never present sample figures as on-chain data, and never invent customers, audits, partners or traction for Meridian. The horizontal app logo has a 140 px CSS width and the mobile header may compact it under narrow widths.
