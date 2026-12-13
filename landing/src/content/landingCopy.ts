export const LANDING_COPY = {
  meta: {
    title: "Meridian — Programmable Revenue-Backed Notes on Cardano",
    description:
      "Non-dilutive growth capital for B2B software companies and real cashflow yield for stablecoin allocators, settled on Cardano.",
    notePolicyId: "3cedb0d4fd820972681fba216e9344ba2a8f9b6bf48b516e843968b1",
    githubRepo: "jfiora/meridian",
    twitterHandle: "@MeridianOnADA",
  },
  hero: {
    eyebrow: "ON-CHAIN REVENUE FINANCING · BUILT ON CARDANO",
    title: "Tomorrow’s revenue. Today’s capital.",
    subtitle:
      "Meridian connects recurring-revenue B2B software companies with private stablecoin liquidity through programmable revenue-backed notes. Non-dilutive growth capital for founders. Real cashflow yield for investors—settled on-chain without middlemen.",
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
          "The software issuer defines the raise target, unit price, repayment cap, linear reserve, and maturity date inside a dedicated on-chain vault.",
      },
      {
        number: "02",
        title: "Fund with Stablecoins",
        description:
          "Capital allocators fund note units directly using USDCx and Cardano stablecoins. Each contribution mints a verifiable on-chain position tied to the investor's wallet.",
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
      "Meridian removes legacy credit intermediaries—connecting verifiable software cashflows directly with on-chain capital.",
    roles: [
      {
        number: "01",
        title: "B2B Software Founders",
        description:
          "Access growth capital backed by recurring revenue without giving up equity, board seats, or personal real-estate guarantees. Terms are transparent upfront, and capital disburses immediately upon closing.",
      },
      {
        number: "02",
        title: "Stablecoin Allocators",
        description:
          "Earn yield anchored to real B2B software cashflows rather than speculative token emissions. Fund individual notes in stablecoins, monitor live vault inflows, and claim pro-rata payouts on demand.",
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
          "Native payment routing that splits incoming B2B customer invoices straight into the note vault at checkout—eliminating manual treasury transfers.",
      },
    ],
  },
  footer: {
    tagline: "Programmable revenue-backed notes on Cardano.",
    networkLine:
      "Running on Cardano Preprod · Note Policy: 3cedb0d4fd820972681fba216e9344ba2a8f9b6bf48b516e843968b1",
    disclaimer:
      "Illustrative protocol demonstration on Cardano Preprod. Does not constitute an offer to sell or a solicitation to buy securities or financial instruments.",
  },
} as const;
