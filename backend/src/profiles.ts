// The rich part of each company's profile: facts, team, use of funds, risk,
// payment history and 12 months of sales. Sample data for the demo; written
// into the companies table (column `profile`, and `revenue`) on start.
//
// Sales are set so the terms add up: at the latest month's sales, the share
// paid to investors repays the cap in about the stated number of months.

export type Profile = {
  founded: number;
  employees: number;
  city: string;
  customers: string;
  website: string;
  tint: string; // the company's colour, for its initials badge
  useOfFunds: { label: string; pct: number }[];
  milestones: string[];
  risk: { grade: "A" | "B" | "C" | "D"; reasons: string[] };
  team: { name: string; role: string; bio: string }[];
  /** Monthly payments made so far (companies paying back), and which were late (0-based). */
  paid?: { months: number; late: number[] };
};

type Seed = Profile & { goal: number; share: number; months: number; trend: number[] };

const MONTHS = ["Dec", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov"];

/** 12 months of sales in thousands of USD, ending where the terms need them. */
function sales(s: Seed) {
  const latest = (1.1 * s.goal) / (s.months * (s.share / 100)) / 1000;
  return s.trend.map((f, i) => ({ month: MONTHS[i], value: Math.round(latest * f) }));
}

const SEEDS: Record<string, Seed> = {
  "Pampa Foods": {
    goal: 250_000, share: 12, months: 11.5,
    trend: [0.74, 0.71, 0.76, 0.8, 0.78, 0.83, 0.86, 0.85, 0.9, 0.93, 0.96, 1],
    founded: 2014, employees: 62, city: "Córdoba, Argentina", customers: "380 supermarkets and restaurants",
    website: "pampafoods.example", tint: "#4F8FD9",
    useOfFunds: [
      { label: "Second cold-storage hub", pct: 60 },
      { label: "Two refrigerated trucks", pct: 25 },
      { label: "Working capital", pct: 15 },
    ],
    milestones: ["Hub open in Río Cuarto by March", "120 new customers in the first year", "Delivery radius doubled to 300 km"],
    risk: { grade: "B", reasons: ["11 years selling, profitable for the last 6", "Sales grew 35% in a year", "Food demand holds up in a downturn"] },
    team: [
      { name: "Lucía Ferreyra", role: "CEO", bio: "Founded Pampa Foods after 8 years at Arcor's logistics team." },
      { name: "Martín Ochoa", role: "Operations", bio: "Runs the fleet and the cold chain. Ex-Andreani." },
      { name: "Sofía Bustos", role: "Finance", bio: "Accountant. Has kept the books audited since 2018." },
    ],
  },
  "Café Altura": {
    goal: 150_000, share: 10, months: 13,
    trend: [0.78, 0.8, 0.79, 0.83, 0.82, 0.86, 0.88, 0.9, 0.89, 0.94, 0.97, 1],
    founded: 2017, employees: 24, city: "Medellín, Colombia", customers: "140 cafés and 3 supermarket chains",
    website: "cafealtura.example", tint: "#C0874F",
    useOfFunds: [
      { label: "Second roasting line", pct: 70 },
      { label: "Green coffee stock", pct: 20 },
      { label: "Packaging", pct: 10 },
    ],
    milestones: ["Roasting capacity doubled by April", "Export to 2 US distributors", "Own retail bags in 50 more stores"],
    risk: { grade: "B", reasons: ["Long-term contracts with 140 cafés", "Coffee prices can swing costs", "Profitable since 2020"] },
    team: [
      { name: "Andrés Restrepo", role: "Founder & roaster", bio: "Third-generation coffee grower, Q-grader certified." },
      { name: "Valentina Gómez", role: "Sales", bio: "Built the café network from 10 to 140 accounts." },
    ],
  },
  "Kiri Solar": {
    goal: 300_000, share: 14, months: 9,
    trend: [0.62, 0.6, 0.66, 0.7, 0.68, 0.74, 0.79, 0.83, 0.86, 0.9, 0.95, 1],
    founded: 2019, employees: 38, city: "Asunción, Paraguay", customers: "420 rooftop systems installed",
    website: "kirisolar.example", tint: "#E3A04A",
    useOfFunds: [
      { label: "Solar panels, bought ahead of summer", pct: 75 },
      { label: "Installation crews", pct: 15 },
      { label: "Marketing", pct: 10 },
    ],
    milestones: ["150 installs this summer", "Panels bought 18% cheaper in bulk", "First industrial client"],
    risk: { grade: "C", reasons: ["Fast growth: sales up 60% in a year", "Seasonal: most sales in summer", "Younger company, 6 years old"] },
    team: [
      { name: "Diego Benítez", role: "CEO", bio: "Electrical engineer. Ran solar projects at Itaipú." },
      { name: "Camila Duarte", role: "Operations", bio: "Leads 6 installation crews across Paraguay." },
      { name: "Hugo Ramírez", role: "Finance", bio: "Former banker at Banco Itaú Paraguay." },
    ],
  },
  "Taller Norte": {
    goal: 200_000, share: 12, months: 12,
    trend: [0.85, 0.83, 0.87, 0.86, 0.89, 0.9, 0.92, 0.91, 0.94, 0.96, 0.98, 1],
    founded: 2011, employees: 45, city: "Monterrey, Mexico", customers: "900 independent workshops",
    website: "tallernorte.example", tint: "#5BB5A2",
    useOfFunds: [
      { label: "Inventory of fast-moving parts", pct: 80 },
      { label: "Warehouse shelving", pct: 12 },
      { label: "Delivery motorbikes", pct: 8 },
    ],
    milestones: ["Same-day delivery across Monterrey", "2,000 parts always in stock", "Open in Saltillo"],
    risk: { grade: "A", reasons: ["14 years in business", "Steady sales, 900 repeat customers", "Inventory can be resold if needed"] },
    team: [
      { name: "Roberto Garza", role: "Founder", bio: "Started with one counter in 2011; now 3 branches." },
      { name: "Ana Treviño", role: "Purchasing", bio: "Negotiates with 40 parts makers." },
    ],
  },
  "Sur Logistics": {
    goal: 250_000, share: 12, months: 11,
    trend: [0.8, 0.82, 0.81, 0.85, 0.87, 0.86, 0.9, 0.92, 0.91, 0.95, 0.97, 1],
    founded: 2018, employees: 80, city: "Rosario, Argentina", customers: "60 online stores",
    website: "surlogistics.example", tint: "#9D8AD5",
    useOfFunds: [
      { label: "Electric delivery vans", pct: 65 },
      { label: "Sorting center", pct: 25 },
      { label: "Software", pct: 10 },
    ],
    milestones: ["12 electric vans running", "Next-day delivery for all of Rosario"],
    risk: { grade: "B", reasons: ["Paying on time for 5 months", "Big clients: Mercado Libre sellers", "Fuel and wage costs can rise"] },
    team: [
      { name: "Federico Paz", role: "CEO", bio: "Ex-OCA manager. Started Sur with 3 vans." },
      { name: "Julieta Romero", role: "Technology", bio: "Built the routing software in-house." },
    ],
    paid: { months: 5, late: [] },
  },
  "Andina Dental": {
    goal: 180_000, share: 10, months: 12,
    trend: [0.86, 0.87, 0.86, 0.9, 0.91, 0.9, 0.93, 0.95, 0.94, 0.97, 0.99, 1],
    founded: 2012, employees: 34, city: "Lima, Peru", customers: "11,000 patients a year",
    website: "andinadental.example", tint: "#6FA8DC",
    useOfFunds: [
      { label: "Fifth clinic in Miraflores", pct: 70 },
      { label: "Digital X-ray equipment", pct: 30 },
    ],
    milestones: ["Fifth clinic open", "Digital X-rays in every clinic"],
    risk: { grade: "A", reasons: ["Healthcare: steady demand", "Paid 7 months, 1 a few days late", "4 clinics, all profitable"] },
    team: [
      { name: "Dra. Carmen Quispe", role: "Founder", bio: "Dentist. Opened the first clinic in 2012." },
      { name: "Luis Mendoza", role: "General manager", bio: "Runs the four clinics' operations." },
    ],
    paid: { months: 7, late: [3] },
  },
  "Nodo Health": {
    goal: 200_000, share: 12, months: 10.5,
    trend: [0.82, 0.84, 0.85, 0.87, 0.88, 0.9, 0.91, 0.93, 0.95, 0.96, 0.98, 1],
    founded: 2015, employees: 52, city: "Montevideo, Uruguay", customers: "25 clinics and 3 insurers",
    website: "nodohealth.example", tint: "#04A19B",
    useOfFunds: [
      { label: "New lab analyzers", pct: 80 },
      { label: "Sample collection points", pct: 20 },
    ],
    milestones: ["Paid back in full in 10.5 months", "Lab capacity up 40%"],
    risk: { grade: "A", reasons: ["Paid back in full, every month on time", "Contracts with 3 insurers"] },
    team: [
      { name: "Dr. Pablo Silva", role: "CEO", bio: "Biochemist. Ran the lab at Hospital Británico." },
      { name: "Inés Varela", role: "Finance", bio: "CPA. Ex-Deloitte Uruguay." },
    ],
    paid: { months: 11, late: [] },
  },
  "Acme Route Optimizer": {
    goal: 250_000, share: 10, months: 12,
    trend: [0.7, 0.72, 0.75, 0.77, 0.8, 0.83, 0.86, 0.88, 0.9, 0.94, 0.97, 1],
    founded: 2020, employees: 28, city: "Mexico City, Mexico", customers: "140 delivery fleets",
    website: "acme.example", tint: "#C65B48",
    useOfFunds: [
      { label: "Sales team in Mexico", pct: 70 },
      { label: "Product", pct: 30 },
    ],
    milestones: ["50 new fleets in Mexico"],
    risk: { grade: "B", reasons: ["Software sold by subscription, billed in USD", "Customers stay: 95% renew"] },
    team: [{ name: "Elena Ruiz", role: "CEO", bio: "Ex-Rappi logistics lead." }],
    paid: { months: 1, late: [] },
  },
};

export function profileFor(company: string): { profile: Profile; revenue: { month: string; value: number }[] } | null {
  const s = SEEDS[company];
  if (!s) return null;
  const { goal: _g, share: _s, months: _m, trend: _t, ...profile } = s;
  return { profile, revenue: sales(s) };
}
