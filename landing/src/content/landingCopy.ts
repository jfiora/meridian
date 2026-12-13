export const LANDING_COPY = {
  meta: {
    title: "Meridian — Programmable Revenue-Backed Notes on Cardano",
    description:
      "Growth capital for everyday businesses, repaid from their sales. Verified investors join from $100, settled on Cardano.",
    notePolicyId: "91a315daae101159e34ebf4f7a1694c92e260efcb41b996de999796e",
    githubRepo: "jfiora/meridian",
    twitterHandle: "@MeridianOnADA",
  },
  hero: {
    eyebrow: "ON-CHAIN REVENUE FINANCING · BUILT ON CARDANO",
    title: "Tomorrow’s revenue. Today’s capital.",
    subtitle:
      "A coffee shop, a clothing store or a software company raises what it needs and repays with a share of its sales. Investors join from $100. No equity given up, and no middleman holding the money.",
    primaryCta: "Launch App",
    secondaryCta: "Verify Live Note",
    highlights: [
      { value: "1.10×", label: "Target Note Cap (Illustrative)" },
      { value: "0%", label: "Equity Dilution" },
      { value: "Non-Custodial", label: "Linear Vesting Reserve" },
      { value: "Cardano Preprod", label: "Live Verifiable Settlement" },
    ],
  },
  howItWorks: {
    eyebrow: "PROTOCOL LIFECYCLE",
    title: "From issuance to settlement in six on-chain steps.",
    subtitle:
      "Every note operates inside an isolated, non-custodial vault on Cardano. Capital flows, reserves, and payouts are enforced by code—stopping automatically once investors reach the contractual cap.",
    steps: [
      {
        number: "01",
        title: "Structure the Note",
        description:
          "The business defines the raise target, unit price, repayment cap, linear reserve, and maturity date inside a dedicated on-chain vault.",
      },
      {
        number: "02",
        title: "Fund with Stablecoins",
        description:
          "Verified investors fund note units from $100 using USDCx and Cardano stablecoins. Each contribution mints a verifiable on-chain position tied to the investor's wallet.",
      },
      {
        number: "03",
        title: "Close & Lock Reserve",
        description:
          "Once funded, net capital disburses to the issuer minus the origination fee and an upfront reserve—which locks automatically in linear vesting until maturity to protect investors.",
      },
      {
        number: "04",
        title: "Settle Recurring Revenue",
        description:
          "As revenue arrives, repayments route directly into the vault. A 0.50% protocol fee goes to the treasury, while 99.50% accrues pro-rata across every funded unit.",
      },
      {
        number: "05",
        title: "Claim Yield Anytime",
        description:
          "Holders withdraw accrued stablecoin distributions on demand. On-chain accounting tracks claimed ranges so every payout is deterministic and atomic.",
      },
      {
        number: "06",
        title: "Release Reserve at Maturity",
        description:
          "Vested reserve funds flow back through the same pro-rata waterfall. Once obligations are satisfied and the recovery window closes, remaining collateral releases to the issuer.",
      },
    ],
  },
  whoItIsFor: {
    eyebrow: "ECOSYSTEM PARTICIPANTS",
    title: "One non-custodial vault. Aligned incentives.",
    subtitle:
      "Meridian removes legacy credit intermediaries—connecting the sales of everyday businesses directly with on-chain capital.",
    roles: [
      {
        number: "01",
        title: "Everyday Businesses",
        description:
          "Coffee shops, clothing stores, workshops or software: raise from $5,000 against your future sales without giving up equity, board seats, or personal real-estate guarantees. Terms are transparent upfront, and capital disburses immediately upon closing.",
      },
      {
        number: "02",
        title: "Investors, from $100",
        description:
          "Earn from the sales of real businesses you understand, not from token emissions. Choose each note, fund it in stablecoins, monitor live vault inflows, and claim pro-rata payouts on demand.",
      },
      {
        number: "03",
        title: "Direct Revenue Routing",
        description:
          "Repayments can be routed into the note vault by the issuer or directly from customer payment flows—splitting protocol fees and investor distributions automatically on-chain.",
      },
    ],
  },
  terms: {
    eyebrow: "INSTRUMENT ECONOMICS & GUARDRAILS",
    title: "Fixed rules on-chain. Clear risk boundaries.",
    subtitle:
      "Contractual parameters are written directly into the note datum at creation. Below is the illustrative baseline structure and the risk boundaries every participant should know.",
    metrics: [
      {
        value: "1.10×",
        label: "Contractual Cap",
        description:
          "Total repayments stop automatically once holders receive 1.10× of funded principal. Illustrative structure, not a guaranteed return.",
      },
      {
        value: "1.50%",
        label: "Origination Fee",
        description:
          "Aligned with repayment performance: 0.75% collected at funding close, and 0.75% earned only upon full note repayment.",
      },
      {
        value: "0.50%",
        label: "Settlement Fee",
        description:
          "Assessed on each revenue deposit into the vault and routed automatically to the protocol treasury.",
      },
    ],
    disclosures: [
      {
        label: "Return Ceiling",
        description:
          "The 1.10× cap defines the maximum payout on a note; actual realized returns depend on underlying business revenue and repayment timing.",
      },
      {
        label: "Downside Buffer",
        description:
          "The locked vesting reserve streams protection toward maturity if revenue slows, but does not guarantee full principal recovery in a severe default.",
      },
      {
        label: "Compliant Transfers",
        description:
          "Units are CIP-113 programmable tokens: holders can transfer them on-chain, but only to verified investors on the allow-list. There is no order book yet, so finding a buyer is up to the holder.",
      },
    ],
  },
  mobileApp: {
    eyebrow: "MOBILE APP FOR INVESTORS",
    title: "Your investments, in your pocket.",
    subtitle:
      "Choose a company, invest from $100 and collect your payments from your iPhone. No seed phrases to write down and no blockchain jargon.",
    features: [
      {
        title: "See what you could get back",
        description: "Pick an amount and compare what happens if sales drop, hold or grow.",
      },
      {
        title: "Collect whenever you want",
        description: "Each payment waits for you in the note. One tap sends it to your wallet.",
      },
      {
        title: "Approve with Face ID",
        description: "Your key is created on your phone and stays there. Not even Meridian can move your money.",
      },
    ],
    cta: "Invest on the web",
    ctaHref: "https://app.joinmeridian.xyz",
    code: "See the app’s code",
    codeHref: "https://github.com/jfiora/meridian/tree/main/mobile",
    note: "Real screens with sample balances. The iOS app runs on Cardano’s test network and is not on the App Store yet.",
  },
  liveProof: {
    eyebrow: "LIVE ON CARDANO PREPROD",
    title: "Don’t trust slides. Verify the ledger.",
    subtitle:
      "A complete note lifecycle—from funding close and revenue settlement to investor claims, reserve pull, and a compliant transfer—is already live and auditable on Cardano Preprod.",
    cards: [
      {
        title: "Interactive App",
        description:
          "Connect Lace or Eternl on Preprod to inspect active notes, fund units, and claim yield.",
        cta: "Open App",
      },
      {
        title: "Open-Source Protocol",
        description:
          "Review our Aiken validators, off-chain builders, and test suite in public (jfiora/meridian).",
        cta: "View GitHub",
      },
      {
        title: "Build Updates",
        description:
          "Follow live deployment milestones and product updates on X (@MeridianOnADA).",
        cta: "Follow @MeridianOnADA",
      },
    ],
    transactions: [
      { step: "01", label: "Funding Closed & Reserve Locked", cta: "View on Cardanoscan" },
      { step: "02", label: "Revenue Deposit & Fee Split", cta: "View on Cardanoscan" },
      { step: "03", label: "Investor Pro-Rata Yield Claim", cta: "View on Cardanoscan" },
      { step: "04", label: "Vested Reserve Settlement", cta: "View on Cardanoscan" },
      { step: "05", label: "CIP-113 Transfer Between Verified Investors", cta: "View on Cardanoscan" },
    ],
  },
  roadmap: {
    eyebrow: "PROTOCOL ROADMAP",
    title: "Built for disciplined progressive rollout.",
    subtitle:
      "V1 runs non-custodial issuance, settlement, and allow-listed CIP-113 transfers on Cardano Preprod. The path to mainnet adds scalable identity, covenant checks, and automated payment rails.",
    items: [
      {
        phase: "V2",
        title: "Signed KYC Attestations",
        description:
          "A KYC provider signs each investor’s verification off-chain and the contracts check the signature, replacing the on-chain allow-list with instant onboarding and no size limit.",
      },
      {
        phase: "V2",
        title: "Automated Schedule & Oracle Attestations",
        description:
          "On-chain covenant enforcement verifying 30-day minimum repayment thresholds and verified revenue attestations automatically across epochs.",
      },
      {
        phase: "V2",
        title: "Meridian Pay (Direct Checkout Split)",
        description:
          "Native payment routing that sends the agreed share of each customer payment straight to the note vault at checkout—eliminating manual treasury transfers.",
      },
    ],
  },
  footer: {
    tagline: "Programmable revenue-backed notes on Cardano.",
    networkLine:
      "Running on Cardano Preprod · Note Policy: 91a315daae101159e34ebf4f7a1694c92e260efcb41b996de999796e",
    disclaimer:
      "Illustrative protocol demonstration on Cardano Preprod. Does not constitute an offer to sell or a solicitation to buy securities or financial instruments.",
  },
} as const;
