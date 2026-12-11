// Company profiles the database starts with. Figures are sample data for the
// demo. A company is open for investment once its row points at an on-chain
// note (note_id); notes found on-chain without a row are added automatically.

export type Company = {
  id: string;
  noteId?: string;
  code: string;
  company: string;
  sector: string;
  blurb: string;
  share: number;
  months: number;
  estYearly: number;
  expectedLoss: number;
  minPayment: string;
  maturity: string;
  raised: number;
  goal: number;
  investors: number;
  closesInDays: number;
  revenue: { month: string; value: number }[];
  stage: "Funding" | "Active" | "Repaid";
};

const months = ["Jun", "Jul", "Aug", "Sep", "Oct", "Nov"];
const series = (vals: number[]) => vals.map((value, i) => ({ month: months[i], value }));

export const COMPANIES: Company[] = [
  {
    id: "mrd-027", code: "MRD-027", company: "Pampa Foods",
    sector: "Food distribution · Córdoba, AR",
    blurb: "Frozen food distributor in Córdoba, Argentina. Raising $250K to open a second cold-storage hub.",
    share: 12, months: 11.5, estYearly: 17, expectedLoss: 3, minPayment: "$12,000 every 30 days", maturity: "18 months",
    raised: 195000, goal: 250000, investors: 31, closesInDays: 4,
    revenue: series([92, 98, 104, 101, 112, 118]), stage: "Funding",
  },
  {
    id: "mrd-029", code: "MRD-029", company: "Café Altura",
    sector: "Specialty coffee · Medellín, CO",
    blurb: "Specialty coffee roaster selling to 140 cafés in Colombia. Raising $150K for a second roasting line.",
    share: 10, months: 13, estYearly: 15, expectedLoss: 3, minPayment: "$7,000 every 30 days", maturity: "20 months",
    raised: 90000, goal: 150000, investors: 14, closesInDays: 9,
    revenue: series([58, 61, 60, 66, 70, 74]), stage: "Funding",
  },
  {
    id: "mrd-030", code: "MRD-030", company: "Kiri Solar",
    sector: "Solar installer · Asunción, PY",
    blurb: "Rooftop solar installer for small businesses. Raising $300K to buy panels ahead of the summer season.",
    share: 14, months: 9, estYearly: 21, expectedLoss: 3, minPayment: "$20,000 every 30 days", maturity: "15 months",
    raised: 120000, goal: 300000, investors: 19, closesInDays: 16,
    revenue: series([180, 172, 195, 210, 236, 251]), stage: "Funding",
  },
  {
    id: "mrd-031", code: "MRD-031", company: "Taller Norte",
    sector: "Auto parts · Monterrey, MX",
    blurb: "Auto parts distributor for independent workshops. Raising $200K for inventory.",
    share: 12, months: 12, estYearly: 16, expectedLoss: 3, minPayment: "$9,500 every 30 days", maturity: "18 months",
    raised: 40000, goal: 200000, investors: 6, closesInDays: 21,
    revenue: series([131, 128, 140, 137, 145, 150]), stage: "Funding",
  },
  {
    id: "mrd-014", code: "MRD-014", company: "Sur Logistics",
    sector: "Last-mile delivery · Rosario, AR",
    blurb: "Last-mile delivery for e-commerce in Rosario.",
    share: 12, months: 11, estYearly: 18, expectedLoss: 3, minPayment: "$11,000 every 30 days", maturity: "18 months",
    raised: 250000, goal: 250000, investors: 44, closesInDays: 0,
    revenue: series([120, 118, 125, 131, 128, 136]), stage: "Active",
  },
  {
    id: "mrd-021", code: "MRD-021", company: "Andina Dental",
    sector: "Dental clinics · Lima, PE",
    blurb: "Network of four dental clinics in Lima.",
    share: 10, months: 12, estYearly: 16, expectedLoss: 3, minPayment: "$8,000 every 30 days", maturity: "18 months",
    raised: 180000, goal: 180000, investors: 29, closesInDays: 0,
    revenue: series([84, 86, 85, 90, 93, 95]), stage: "Active",
  },
  {
    id: "mrd-006", code: "MRD-006", company: "Nodo Health",
    sector: "Clinical labs · Montevideo, UY",
    blurb: "Clinical lab network in Montevideo. Repaid in 10.5 months.",
    share: 12, months: 10.5, estYearly: 19, expectedLoss: 3, minPayment: "$10,000 every 30 days", maturity: "18 months",
    raised: 200000, goal: 200000, investors: 38, closesInDays: 0,
    revenue: series([110, 115, 117, 121, 126, 130]), stage: "Repaid",
  },
];
