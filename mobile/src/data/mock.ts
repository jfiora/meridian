// Sample data for the design prototype. Companies and figures are made up and
// mirror the Figma file; nothing here comes from the chain yet.

export type Stage = "Funding" | "Active" | "Repaid";

export type Note = {
  id: string;
  code: string; // MRD-027
  token: string; // MRD027
  company: string;
  sector: string;
  blurb: string;
  share: number; // % of monthly revenue
  cap: number; // repayment multiple
  term: string;
  months: number; // expected months to get 1.10x back
  estYearly: number; // estimated yearly return, % (after expected losses)
  expectedLoss: number; // % of invested money expected to be lost
  minPayment: string;
  maturity: string;
  raised: number;
  goal: number;
  investors: number;
  closesInDays: number;
  revenue: { month: string; value: number }[]; // thousands of USD
  vault: string;
  stage: Stage;
};

export type Payout = { epoch: number; date: string; amount: number; claimed: boolean };

export type Position = {
  noteId: string;
  invested: number;
  received: number;
  payouts: Payout[];
};

export type Activity = {
  id: string;
  group: string;
  date: string;
  kind: "payout" | "claim" | "invest" | "repaid" | "deposit";
  title: string;
  detail: string;
  amount: number;
};

export const MIN_TICKET = 5000;
export const NEXT_PAYMENT_IN = "2 days";
export const PAYMENT_EVERY = "5 days";

const months = ["Jun", "Jul", "Aug", "Sep", "Oct", "Nov"];
const series = (vals: number[]) => vals.map((value, i) => ({ month: months[i], value }));

export const NOTES: Note[] = [
  {
    id: "mrd-027", code: "MRD-027", token: "MRD027", company: "Pampa Foods",
    sector: "Food distribution · Córdoba, AR",
    blurb: "Frozen food distributor in Córdoba, Argentina. Raising $250K to open a second cold-storage hub.",
    share: 12, cap: 1.1, term: "≈ 11.5 months", months: 11.5, estYearly: 17, expectedLoss: 3, minPayment: "$12,000 every 30 days", maturity: "18 months",
    raised: 195000, goal: 250000, investors: 31, closesInDays: 4,
    revenue: series([92, 98, 104, 101, 112, 118]), vault: "addr1…7xq2", stage: "Funding",
  },
  {
    id: "mrd-029", code: "MRD-029", token: "MRD029", company: "Café Altura",
    sector: "Specialty coffee · Medellín, CO",
    blurb: "Specialty coffee roaster selling to 140 cafés in Colombia. Raising $150K for a second roasting line.",
    share: 10, cap: 1.1, term: "≈ 13 months", months: 13, estYearly: 15, expectedLoss: 3, minPayment: "$7,000 every 30 days", maturity: "20 months",
    raised: 90000, goal: 150000, investors: 14, closesInDays: 9,
    revenue: series([58, 61, 60, 66, 70, 74]), vault: "addr1…2mfa", stage: "Funding",
  },
  {
    id: "mrd-030", code: "MRD-030", token: "MRD030", company: "Kiri Solar",
    sector: "Solar installer · Asunción, PY",
    blurb: "Rooftop solar installer for small businesses. Raising $300K to buy panels ahead of the summer season.",
    share: 14, cap: 1.1, term: "≈ 9 months", months: 9, estYearly: 21, expectedLoss: 3, minPayment: "$20,000 every 30 days", maturity: "15 months",
    raised: 120000, goal: 300000, investors: 19, closesInDays: 16,
    revenue: series([180, 172, 195, 210, 236, 251]), vault: "addr1…9kq4", stage: "Funding",
  },
  {
    id: "mrd-031", code: "MRD-031", token: "MRD031", company: "Taller Norte",
    sector: "Auto parts · Monterrey, MX",
    blurb: "Auto parts distributor for independent workshops. Raising $200K for inventory.",
    share: 12, cap: 1.1, term: "≈ 12 months", months: 12, estYearly: 16, expectedLoss: 3, minPayment: "$9,500 every 30 days", maturity: "18 months",
    raised: 40000, goal: 200000, investors: 6, closesInDays: 21,
    revenue: series([131, 128, 140, 137, 145, 150]), vault: "addr1…4wtz", stage: "Funding",
  },
  {
    id: "mrd-014", code: "MRD-014", token: "MRD014", company: "Sur Logistics",
    sector: "Last-mile delivery · Rosario, AR",
    blurb: "Last-mile delivery for e-commerce in Rosario.",
    share: 12, cap: 1.1, term: "≈ 11 months", months: 11, estYearly: 18, expectedLoss: 3, minPayment: "$11,000 every 30 days", maturity: "18 months",
    raised: 250000, goal: 250000, investors: 44, closesInDays: 0,
    revenue: series([120, 118, 125, 131, 128, 136]), vault: "addr1…3kd9", stage: "Active",
  },
  {
    id: "mrd-021", code: "MRD-021", token: "MRD021", company: "Andina Dental",
    sector: "Dental clinics · Lima, PE",
    blurb: "Network of four dental clinics in Lima.",
    share: 10, cap: 1.1, term: "≈ 12 months", months: 12, estYearly: 16, expectedLoss: 3, minPayment: "$8,000 every 30 days", maturity: "18 months",
    raised: 180000, goal: 180000, investors: 29, closesInDays: 0,
    revenue: series([84, 86, 85, 90, 93, 95]), vault: "addr1…8hc1", stage: "Active",
  },
  {
    id: "mrd-006", code: "MRD-006", token: "MRD006", company: "Nodo Health",
    sector: "Clinical labs · Montevideo, UY",
    blurb: "Clinical lab network in Montevideo. Repaid in 10.5 months.",
    share: 12, cap: 1.1, term: "10.5 months", months: 10.5, estYearly: 19, expectedLoss: 3, minPayment: "$10,000 every 30 days", maturity: "18 months",
    raised: 200000, goal: 200000, investors: 38, closesInDays: 0,
    revenue: series([110, 115, 117, 121, 126, 130]), vault: "addr1…5nn0", stage: "Repaid",
  },
];

export const INITIAL_POSITIONS: Position[] = [
  {
    noteId: "mrd-014", invested: 5000, received: 3412,
    payouts: [
      { epoch: 612, date: "Dec 8", amount: 214.6, claimed: false },
      { epoch: 606, date: "Nov 8", amount: 498.2, claimed: true },
      { epoch: 600, date: "Oct 9", amount: 486.9, claimed: true },
      { epoch: 594, date: "Sep 9", amount: 512.4, claimed: true },
    ],
  },
  {
    noteId: "mrd-021", invested: 5000, received: 990,
    payouts: [
      { epoch: 612, date: "Dec 8", amount: 171.8, claimed: false },
      { epoch: 606, date: "Nov 8", amount: 402.1, claimed: true },
      { epoch: 600, date: "Oct 9", amount: 416.1, claimed: true },
    ],
  },
  {
    noteId: "mrd-006", invested: 5000, received: 5500,
    payouts: [{ epoch: 588, date: "Aug 10", amount: 412, claimed: true }],
  },
];

export const INITIAL_ACTIVITY: Activity[] = [
  { id: "a1", group: "This week", date: "Dec 8", kind: "payout", title: "Sur Logistics paid you", detail: "Ready to collect", amount: 214.6 },
  { id: "a2", group: "This week", date: "Dec 8", kind: "payout", title: "Andina Dental paid you", detail: "Ready to collect", amount: 171.8 },
  { id: "a4", group: "November", date: "Nov 8", kind: "claim", title: "You collected payments", detail: "From 2 companies", amount: 900.3 },
  { id: "a5", group: "November", date: "Nov 2", kind: "repaid", title: "Nodo Health paid you back in full", detail: "1.10x reached", amount: 5500 },
  { id: "a6", group: "November", date: "Nov 1", kind: "deposit", title: "You added money", detail: "From your card", amount: 12000 },
];

export const INITIAL_BALANCE = 12480;

export const noteById = (id: string) => NOTES.find((n) => n.id === id);
