import { LANDING_COPY } from "./landingCopy.ts";

export type OrbitSpec = readonly [
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  angle: number,
  stroke: string,
  opacity: number,
];

export interface NavLinkItem {
  readonly href: string;
  readonly label: string;
  readonly external?: boolean;
}

export interface ChannelCardData {
  readonly title: string;
  readonly description: string;
  readonly cta: string;
  readonly href: string;
  readonly external: boolean;
}

export interface VerifiedRecordData {
  readonly step: string;
  readonly label: string;
  readonly cta: string;
  readonly href: string;
}

export interface DatumStationData {
  readonly value: string;
  readonly label: string;
  readonly description: string;
  readonly place: "is-origin" | "is-cap" | "is-settle";
}

export interface ChartFixData {
  readonly degree: string;
  readonly phase: string;
  readonly here: boolean;
  readonly title: string;
  readonly description: string;
}

export interface FooterLinkItem {
  readonly href: string;
  readonly label: string;
  readonly external?: boolean;
}

export interface FooterColumnData {
  readonly heading: string;
  readonly links: readonly FooterLinkItem[];
}

export const NOTE_POLICY = LANDING_COPY.meta.notePolicyId;
export const GITHUB_URL = "https://github.com/jfiora/meridian";
export const X_URL = "https://x.com/MeridianOnADA";
export const APP_URL = import.meta.env.VITE_APP_URL || "https://app.joinmeridian.xyz";

export const PAPER_URL = "/meridian-paper.pdf";

export const NAV_LINKS: readonly NavLinkItem[] = [
  { href: "#how-it-works", label: "How It Works" },
  { href: "#participants", label: "Participants" },
  { href: "#economics", label: "Economics" },
  { href: "#live-proof", label: "Live Proof" },
  { href: "#roadmap", label: "Roadmap" },
  { href: PAPER_URL, label: "Paper", external: true },
];

export const ORBITS: readonly OrbitSpec[] = [
  [525.8, 500, 304, 182.5, 0, "#B7B1CB", 0.68],
  [481, 514.5, 225.5, 206, 137.5, "#6F687E", 0.97],
  [502.3, 478.6, 300.5, 150.5, 95, "#B7B1CB", 0.94],
  [515.7, 517.1, 367.7, 214.9, 52.5, "#6F687E", 0.61],
  [474.6, 496.3, 413.1, 143.2, 10, "#B7B1CB", 0.86],
  [521.8, 488.5, 430, 209, 147.5, "#6F687E", 1],
  [493.3, 520.8, 415.7, 176.4, 105, "#B7B1CB", 0.8],
  [488.1, 480.9, 372.4, 189.4, 62.6, "#6F687E", 0.69],
  [524.2, 507.4, 306.7, 201.4, 20.1, "#B7B1CB", 0.97],
  [476.1, 508.2, 228.4, 159.3, 157.6, "#6F687E", 0.93],
  [510.9, 480.5, 297.8, 214, 115.1, "#B7B1CB", 0.61],
  [507.7, 520.5, 365.6, 134, 72.6, "#6F687E", 0.86],
  [477.7, 489.2, 412, 212, 30.1, "#B7B1CB", 1],
  [525.2, 495.4, 429.9, 168.4, 167.6, "#6F687E", 0.79],
  [485.2, 517.6, 416.7, 195.6, 125.1, "#B7B1CB", 0.7],
  [496.7, 478.7, 374.4, 196, 82.6, "#6F687E", 0.97],
  [519.7, 513.9, 309.3, 167.8, 40.1, "#B7B1CB", 0.93],
  [474.2, 500.9, 231.3, 212.1, 177.6, "#6F687E", 0.6],
];

const TRANSACTION_URLS = [
  "https://preprod.cardanoscan.io/transaction/e4fd3062ab7c02407230df173ee72cdf51423e7227bbb4b94cd1fefbe9036cf9",
  "https://preprod.cardanoscan.io/transaction/5241adcb936c5459f31a10365a881d0fcedceb63f7216aeb06c594150ad659f8",
  "https://preprod.cardanoscan.io/transaction/4ff92b322105d50106fcc214fa70eb1ff39a273c4fcbc29730ac2c49c68bba87",
  "https://preprod.cardanoscan.io/transaction/0f0a2fe347c653043659bf25c776ed2bced4c308ad03e6f7501fb2c8f9850d9a",
  "https://preprod.cardanoscan.io/transaction/c3ebaab8659b0b5bc47a41648fb96981647b3482e191397ff27a0772293fac13",
] as const;

export const RECORDS: readonly VerifiedRecordData[] = LANDING_COPY.liveProof.transactions.map(
  (tx, index) => ({
    ...tx,
    href: TRANSACTION_URLS[index],
  }),
);

export const CHANNELS: readonly ChannelCardData[] = [
  { ...LANDING_COPY.liveProof.cards[0], href: APP_URL, external: false },
  { ...LANDING_COPY.liveProof.cards[1], href: GITHUB_URL, external: true },
  { ...LANDING_COPY.liveProof.cards[2], href: X_URL, external: true },
];

export const DATUM_STATIONS: readonly DatumStationData[] = [
  { ...LANDING_COPY.terms.metrics[1], place: "is-origin" },
  { ...LANDING_COPY.terms.metrics[0], place: "is-cap" },
  { ...LANDING_COPY.terms.metrics[2], place: "is-settle" },
];

const CHART_DEGREES = ["150", "120", "90"] as const;

export const CHART_FIXES: readonly ChartFixData[] = [
  {
    degree: "180",
    phase: "V1",
    here: true,
    title: "Issuance, settlement & transfers",
    description: "Non-custodial vault and allow-listed CIP-113 units, live and auditable on Cardano Preprod.",
  },
  ...LANDING_COPY.roadmap.items.map((item, index) => ({
    degree: CHART_DEGREES[index] ?? "90",
    phase: item.phase,
    here: false,
    title: item.title,
    description: item.description,
  })),
];

export const FOOTER_COLUMNS: readonly FooterColumnData[] = [
  {
    heading: "Product",
    links: [
      { href: "#how-it-works", label: "How It Works" },
      { href: "#participants", label: "Participants" },
      { href: "#economics", label: "Economics" },
      { href: "#mobile-app", label: "Mobile App" },
      { href: APP_URL, label: LANDING_COPY.hero.primaryCta },
    ],
  },
  {
    heading: "Protocol",
    links: [
      { href: GITHUB_URL, label: "GitHub", external: true },
      { href: "#live-proof", label: "Live Proof" },
      { href: RECORDS[0].href, label: "Live Preprod Note", external: true },
      { href: "#verified-transactions", label: "Verified Transactions" },
      { href: "#roadmap", label: "Roadmap" },
    ],
  },
  {
    heading: "Follow",
    links: [
      { href: X_URL, label: "@MeridianOnADA", external: true },
      { href: "/deck/", label: "Pitch Deck", external: true },
      { href: PAPER_URL, label: "Economic Paper", external: true },
    ],
  },
];
