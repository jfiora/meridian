// Sample profiles for the demo companies, keyed by the note each one issued on
// preprod. The companies are fictional and the app says so next to them. The
// money is not sample data: amounts, terms, balances and payments are always
// read from the chain. After a redeploy, update the note ids here.

export type CompanyProfile = {
  city: string;
  customers: string;
  founded: number;
  people: number;
  /** Share of monthly sales paid to investors, in percent. */
  share: number;
  /** Expected months until the cap is reached, at the latest month's sales. */
  months: number;
  /** Expected losses, in percent of the money invested. */
  expectedLoss: number;
  funds: { label: string; percent: number }[];
  strengths: string[];
  risks: string[];
  /** Last 12 months of sales, in thousands of USD. */
  sales: number[];
  /** A licensed photo without third-party brands; leave it out if there is none. */
  photo?: { file: string; alt: string; credit: string };
};

const MONTHS = ["Dec", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov"];
export const salesMonths = MONTHS;

const trend = (latest: number, shape: number[]) => shape.map(f => Math.round(latest * f));

export const COMPANIES: Record<string, CompanyProfile> = {
  // Pampa Foods
  ed6b2bf614b8bf0c8d551548759ba4a74f8d764c87f49dfc0c0edd2c: {
    city: "Córdoba, Argentina", customers: "380 supermarkets and restaurants", founded: 2014, people: 62,
    share: 12, months: 11.5, expectedLoss: 3,
    funds: [{ label: "Second cold-storage hub", percent: 60 }, { label: "Two refrigerated trucks", percent: 25 }, { label: "Working capital", percent: 15 }],
    strengths: ["Profitable for the last 6 years", "Sales grew 35% in a year"],
    risks: ["The new hub could open late", "Fuel and energy costs can rise"],
    sales: trend(199, [0.74, 0.71, 0.76, 0.8, 0.78, 0.83, 0.86, 0.85, 0.9, 0.93, 0.96, 1]),
    photo: { file: "pampa-foods.jpg", alt: "Workers in a food warehouse", credit: "U.S. Department of Agriculture, CC BY 2.0" },
  },
  // Café Altura
  afed134050fcb9769ac124b4d80f1ae39da69749de2c1d56c26b0351: {
    city: "Medellín, Colombia", customers: "140 cafés and 3 supermarket chains", founded: 2017, people: 24,
    share: 10, months: 13, expectedLoss: 3,
    funds: [{ label: "Second roasting line", percent: 70 }, { label: "Green coffee stock", percent: 20 }, { label: "Packaging", percent: 10 }],
    strengths: ["Long-term contracts with 140 cafés", "Profitable since 2020"],
    risks: ["Coffee prices can swing costs", "A few large buyers make up much of the sales"],
    sales: trend(127, [0.78, 0.8, 0.79, 0.83, 0.82, 0.86, 0.88, 0.9, 0.89, 0.94, 0.97, 1]),
    photo: { file: "cafe-altura.jpg", alt: "A coffee roasting machine", credit: "Rramirezj, CC0" },
  },
  // Kiri Solar
  f2ce414ccb5f10a378f13734f9598844ea8d29bc016847130d3b9d66: {
    city: "Asunción, Paraguay", customers: "420 rooftop systems installed", founded: 2019, people: 38,
    share: 14, months: 9, expectedLoss: 3,
    funds: [{ label: "Solar panels, bought ahead of summer", percent: 75 }, { label: "Installation crews", percent: 15 }, { label: "Marketing", percent: 10 }],
    strengths: ["Sales grew 60% in a year", "Panels bought in bulk cost less"],
    risks: ["Most sales happen in summer", "A younger company, founded in 2019"],
    sales: trend(262, [0.62, 0.6, 0.66, 0.7, 0.68, 0.74, 0.79, 0.83, 0.86, 0.9, 0.95, 1]),
    photo: { file: "kiri-solar.jpg", alt: "Solar panels being installed on a roof", credit: "Marta Victoria, CC BY-SA 4.0" },
  },
  // Taller Norte
  "9691125c8096782384414f7a79e42b7ad44625becab319fb87e7a76b": {
    city: "Monterrey, Mexico", customers: "900 independent workshops", founded: 2011, people: 45,
    share: 12, months: 12, expectedLoss: 3,
    funds: [{ label: "Inventory of fast-moving parts", percent: 80 }, { label: "Warehouse shelving", percent: 12 }, { label: "Delivery motorbikes", percent: 8 }],
    strengths: ["In business since 2011", "900 repeat customers"],
    risks: ["Money is tied up in stock", "Import costs depend on the exchange rate"],
    sales: trend(153, [0.85, 0.83, 0.87, 0.86, 0.89, 0.9, 0.92, 0.91, 0.94, 0.96, 0.98, 1]),
    photo: { file: "taller-norte.jpg", alt: "Shelves in an auto parts store", credit: "Visitor7, CC BY-SA 3.0" },
  },
  // Hilo Nube
  "0f57a35bbb86f182c19ed6f6266c2a52a8c855edf82de7b596cb7460": {
    city: "Rosario, Argentina", customers: "About 300 purchases a month", founded: 2019, people: 3,
    share: 7, months: 10, expectedLoss: 3,
    funds: [{ label: "Autumn stock", percent: 85 }, { label: "Window display", percent: 15 }],
    strengths: ["Selling since 2019", "Small raise for its level of sales"],
    risks: ["Unsold stock loses value after the season", "A single shop, run by three people"],
    sales: trend(8, [0.75, 0.75, 0.75, 0.88, 0.88, 0.88, 0.88, 0.88, 1, 1, 1, 1]),
  },
  // Acme Route Optimizer
  c2a65c06a212485ef371f563238b874fd25f99e1cce205fe35d1b107: {
    city: "Mexico City, Mexico", customers: "140 delivery fleets", founded: 2020, people: 28,
    share: 12, months: 9, expectedLoss: 3,
    funds: [{ label: "Sales team in Mexico", percent: 70 }, { label: "Product", percent: 30 }],
    strengths: ["Subscriptions billed in USD", "95% of customers renew"],
    risks: ["Expansion into Mexico could take longer", "Larger competitors could cut prices"],
    sales: trend(250, [0.7, 0.72, 0.75, 0.77, 0.8, 0.83, 0.86, 0.88, 0.9, 0.94, 0.97, 1]),
  },
};
