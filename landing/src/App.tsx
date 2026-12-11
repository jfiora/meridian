import { useRef } from "react";

import logo from "../../brand/logo/svg/meridian-horizontal-dark.svg";
import orbits from "../../brand/illustration/svg/meridian-orbits-dark.svg";
import { useStory } from "./useStory.ts";

const STEPS = [
  {
    title: "Create the note",
    body: "The issuer sets the price, the cap, the reserve and maturity. One vault holds the note.",
  },
  {
    title: "Buy units",
    body: "Investors pay the unit price in a stablecoin. Each purchase is a position holding those units.",
  },
  {
    title: "Close funding",
    body: "The issuer receives the raise, minus the issue fee and the reserve. The reserve locks in linear vesting until maturity.",
  },
  {
    title: "Deposit revenue",
    body: "Anyone can send revenue into the vault. A payout fee goes to the treasury. The rest accrues per unit.",
  },
  {
    title: "Claim",
    body: "A holder withdraws what their units have earned since the last claim. The same range cannot be claimed twice.",
  },
  {
    title: "Pull the reserve",
    body: "Vested reserve returns to the vault and is split the same way. After the recovery time, the issuer can take what is left.",
  },
] as const;

const ORBITS = [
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
] as const;

const NOTE_POLICY = "c32d6f8f854e9418e17c72c5944f5d72a698cacb66eb55821aadd493";
const GITHUB = "https://github.com/jfiora/meridian";
const X = "https://x.com/MeridianOnADA";
const APP_URL = import.meta.env.VITE_APP_URL || "https://app.joinmeridian.xyz";

const ROLES = [
  {
    index: "01",
    title: "Issuer",
    body: "Sets the price, how many units exist, the cap, the reserve and maturity. At close, receives the raise minus the issue fee and the reserve.",
  },
  {
    index: "02",
    title: "Investor",
    body: "Pays the unit price in a stablecoin. The units stay in that position. Claims what they have earned. In this version they cannot be sold on.",
  },
  {
    index: "03",
    title: "Depositor",
    body: "Anyone can send revenue into the vault, including a customer. A payout fee goes to the treasury. The rest is split across the units.",
  },
] as const;

const RECORDS = [
  {
    label: "Close funding",
    href: "https://preprod.cardanoscan.io/transaction/50c53665336f1bdad454a760baa3b36a9f17a8362ddafdf12e99a2bfe61de63b",
  },
  {
    label: "Revenue deposit",
    href: "https://preprod.cardanoscan.io/transaction/570194c23f9cfecb4e4c14247bc7054454ee07ffece00d452281a97ad8614223",
  },
  {
    label: "Claim",
    href: "https://preprod.cardanoscan.io/transaction/515c4004953e8ec843bbe36be9e980016eb6a654ca3d9610982599601113b5a3",
  },
  {
    label: "Reserve pull",
    href: "https://preprod.cardanoscan.io/transaction/43acff70988d19b5bfbb96e7ce9b8b789e0edbba991ce071367565a3415d12d8",
  },
] as const;

const LATER = [
  "Units cannot be transferred yet. A secondary market would need the later allow-list.",
  "The chain does not yet check that revenue arrived on a schedule.",
  "Meridian Pay, a customer payment that splits straight into the vault, is not built. Deposits are already open to anyone.",
] as const;

export function App() {
  const root = useRef<HTMLDivElement>(null);
  useStory(root);

  return (
    <div ref={root}>
      <div className="gate" role="status" aria-label="Loading">
        <div className="gate-veil" />
        <canvas className="world" aria-hidden="true" />
        <div className="gate-copy">
          <p className="eyebrow">Longitude</p>
          <p className="gate-degree">
            <span className="gate-figure">180</span>°
          </p>
          <span className="gate-line" aria-hidden="true">
            <span className="gate-line-fill" />
          </span>
        </div>
        <button className="gate-skip" type="button">
          Skip
        </button>
      </div>
      <a className="skip" href="#content">
        Skip to content
      </a>
      <header className="site-header">
        <div className="site-bar">
          <a className="logo" href="#content">
            <img src={logo} alt="Meridian" />
          </a>
          <nav className="nav" aria-label="Page">
            <a href="#life">How it works</a>
            <a href="#roles">Who it is for</a>
            <a href="#limits">Terms</a>
            <a href="#app">The app</a>
            <a className="button" href={APP_URL}>
              Launch app
            </a>
          </nav>
        </div>
      </header>

      <main id="content">
        <section className="hero" aria-labelledby="thesis">
          <div className="orbits-slot" aria-hidden="true">
            <div className="orbits-drift">
              <div className="orbits-spin">
                <img className="orbits" src={orbits} alt="" />
              </div>
            </div>
          </div>
          <div className="hero-copy">
            <p className="eyebrow">Revenue-backed notes</p>
            <h1 id="thesis">
              A smarter architecture <span className="break">for capital.</span>
            </h1>
            <p className="lede">
              A company sells a share of its future revenue as notes. Investors fund them in a
              stablecoin. Every deposit is split across the units, and a reserve streams to
              investors until maturity.
            </p>
            <p className="rail">
              Cardano records each of those movements so they can be checked. It is the rail, not
              a promise that revenue arrives.
            </p>
            <div className="hero-actions">
              <a className="button" href={APP_URL}>
                Try now
              </a>
              <a className="button button-quiet" href="#life">
                How a note runs
              </a>
            </div>
            <p className="hero-note">
              On Cardano preprod. Illustrative example, not an offer.{" "}
              <a href={X} target="_blank" rel="noopener noreferrer">
                @MeridianOnADA
              </a>
              {" · "}
              <a href={GITHUB} target="_blank" rel="noopener noreferrer">
                GitHub
              </a>
            </p>
          </div>
        </section>

        <section className="band stage" id="life" aria-labelledby="life-title">
          <div className="stage-view">
            <div>
              <div className="band-intro">
                <p className="eyebrow">How it works</p>
                <h2 id="life-title">The life of a note</h2>
                <p>
                  Six transactions, from an empty vault to repayment. Once investors have received
                  the cap, the vault accepts no further deposits.
                </p>
              </div>
              <div className="stage-story">
                <span className="track" aria-hidden="true">
                  <span className="track-base" />
                  <span className="track-fill" />
                  <svg className="peak" viewBox="0 0 24 20" width="16" height="14">
                    <polyline
                      points="1,18 12,2 23,18"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <ol className="life">
                  {STEPS.map((step) => (
                    <li className="step" key={step.title}>
                      <h3>{step.title}</h3>
                      <p>{step.body}</p>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
            <div className="stage-orbit" aria-hidden="true">
              <div className="orbits-spin">
                <svg className="orbits-live" viewBox="0 0 1000 1000">
                  {ORBITS.map(([cx, cy, rx, ry, angle, stroke, opacity]) => (
                    <ellipse
                      key={`${cx}-${angle}`}
                      cx={cx}
                      cy={cy}
                      rx={rx}
                      ry={ry}
                      transform={`rotate(${angle} ${cx} ${cy})`}
                      stroke={stroke}
                      strokeOpacity={opacity}
                    />
                  ))}
                </svg>
              </div>
            </div>
          </div>
        </section>

        <section className="band" id="roles" aria-labelledby="roles-title">
          <div className="band-intro">
            <p className="eyebrow">Who it is for</p>
            <h2 id="roles-title">One vault, three roles</h2>
            <p>
              The note does not need a marketplace. An issuer sets the terms, investors fund the
              units, and anyone can pay revenue in.
            </p>
          </div>
          <ol className="roles">
            {ROLES.map((role) => (
              <li key={role.title}>
                <span className="role-index">{role.index}</span>
                <h3>{role.title}</h3>
                <p>{role.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="band" id="limits" aria-labelledby="limits-title">
          <div className="band-intro">
            <p className="eyebrow">Terms</p>
            <h2 id="limits-title">What is fixed, and what is not</h2>
            <p>The cap and the two fees are written on the note. The three lines under them are what that does not promise.</p>
            <span className="terms-rule" aria-hidden="true">
              <span className="terms-rule-fill" />
            </span>
          </div>
          <div className="sheet">
            <ol className="ledger">
              <li className="ledger-row">
                <span className="ledger-rule" aria-hidden="true" />
                <span className="ledger-value gold">1.10×</span>
                <span className="ledger-copy">
                  <span className="ledger-name">
                    <svg className="ledger-peak" viewBox="0 0 24 20" width="14" height="12" aria-hidden="true">
                      <polyline
                        points="1,18 12,2 23,18"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.4"
                        strokeLinejoin="round"
                      />
                    </svg>
                    Cap
                  </span>
                  <span className="ledger-detail">
                    Repayment stops at this multiple of the raise. An example, not an offer.
                  </span>
                </span>
              </li>
              <li className="ledger-row">
                <span className="ledger-rule" aria-hidden="true" />
                <span className="ledger-value">1.50%</span>
                <span className="ledger-copy">
                  <span className="ledger-name">Issue fee</span>
                  <span className="ledger-detail">Half when funding closes, half when the note is repaid.</span>
                </span>
              </li>
              <li className="ledger-row">
                <span className="ledger-rule" aria-hidden="true" />
                <span className="ledger-value">0.50%</span>
                <span className="ledger-copy">
                  <span className="ledger-name">Payout fee</span>
                  <span className="ledger-detail">Taken on every revenue deposit, and paid into the treasury.</span>
                </span>
              </li>
            </ol>
            <ul className="risks">
            <li>
              <span className="risk-rule" aria-hidden="true" />
              <span className="risk-label">Ceiling</span>
              <span className="risk-body">
                The cap is the most investors can receive. It is not a promised return.
              </span>
            </li>
            <li>
              <span className="risk-rule" aria-hidden="true" />
              <span className="risk-label">Floor</span>
              <span className="risk-body">
                The reserve streams until maturity if the issuer stops paying. It does not make up a
                shortfall to the cap.
              </span>
            </li>
            <li>
              <span className="risk-rule" aria-hidden="true" />
              <span className="risk-label">Transfer</span>
              <span className="risk-body">
                In this version, units stay inside the position that bought them. There is no
                secondary market yet.
              </span>
            </li>
            </ul>
          </div>
        </section>

        <section className="band" id="app" aria-labelledby="app-title">
          <div className="band-intro">
            <p className="eyebrow">The app</p>
            <h2 id="app-title">Open a note</h2>
            <p>
              Connect Lace or Eternl. A note on Cardano preprod has already been funded, paid and
              claimed. Follow it on{" "}
              <a href={X} target="_blank" rel="noopener noreferrer">
                @MeridianOnADA
              </a>
              . The protocol is on{" "}
              <a href={GITHUB} target="_blank" rel="noopener noreferrer">
                GitHub
              </a>
              .
            </p>
          </div>
          <div className="hero-actions">
            <a className="button" href={APP_URL}>
              Try now
            </a>
          </div>
          <div className="channels">
            <a className="channel" href={APP_URL}>
              <strong>The app</strong>
              <span>Lace or Eternl. Open a note, fund it, claim it.</span>
            </a>
            <a className="channel" href={GITHUB} target="_blank" rel="noopener noreferrer">
              <strong>GitHub</strong>
              <span>jfiora/meridian — the protocol, in public.</span>
            </a>
            <a className="channel" href={X} target="_blank" rel="noopener noreferrer">
              <strong>X</strong>
              <span>@MeridianOnADA</span>
            </a>
          </div>
          <ul className="records">
            {RECORDS.map((record) => (
              <li key={record.label}>
                <a href={record.href} target="_blank" rel="noopener noreferrer">
                  <span className="record-label">{record.label}</span>
                  <span className="record-meta">View on Cardanoscan</span>
                </a>
              </li>
            ))}
          </ul>
          <div className="later">
            <h3>Coming later</h3>
            <ul>
              {LATER.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="site-bar">
          <img src={logo} alt="Meridian" />
          <div className="footer-grid">
            <div>
              <p className="eyebrow">Product</p>
              <a href="#life">How it works</a>
              <a href="#roles">Who it is for</a>
              <a href="#limits">Terms</a>
              <a href={APP_URL}>Launch app</a>
            </div>
            <div>
              <p className="eyebrow">Protocol</p>
              <a href={GITHUB} target="_blank" rel="noopener noreferrer">
                GitHub
              </a>
              <a href={RECORDS[0].href} target="_blank" rel="noopener noreferrer">
                A funded note
              </a>
              <a href="#app">Recorded transactions</a>
            </div>
            <div>
              <p className="eyebrow">Follow</p>
              <a href={X} target="_blank" rel="noopener noreferrer">
                @MeridianOnADA
              </a>
            </div>
          </div>
          <p>
            Running on Cardano preprod. Note policy <code>{NOTE_POLICY}</code>
          </p>
          <p className="fine-on-dark">Illustrative example, not an offer.</p>
        </div>
      </footer>
    </div>
  );
}
