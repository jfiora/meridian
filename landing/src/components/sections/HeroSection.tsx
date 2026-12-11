import orbits from "../../../../brand/illustration/svg/meridian-orbits-dark.svg";
import { LANDING_COPY } from "../../content/landingCopy.ts";
import { APP_URL } from "../../content/landingData.ts";

function HeroOrbits() {
  return (
    <div className="orbits-slot" aria-hidden="true">
      <div className="orbits-drift">
        <div className="orbits-spin">
          <img className="orbits" src={orbits} alt="" />
        </div>
      </div>
    </div>
  );
}

function HeroActions() {
  return (
    <div className="hero-actions">
      <a className="button" href={APP_URL}>
        {LANDING_COPY.hero.primaryCta}
      </a>
      <a className="button button-quiet" href="#live-proof">
        {LANDING_COPY.hero.secondaryCta} <span aria-hidden="true">↓</span>
      </a>
    </div>
  );
}

function HeroHighlightItem({
  value,
  label,
  isPrimary,
}: {
  value: string;
  label: string;
  isPrimary: boolean;
}) {
  return (
    <li className="hero-highlight">
      <span className={`hero-highlight-value tabular-nums${isPrimary ? " gold" : ""}`}>
        {value}
      </span>
      <span className="hero-highlight-label">{label}</span>
    </li>
  );
}

function HeroHighlights() {
  return (
    <ul className="hero-highlights" aria-label="Protocol highlights">
      {LANDING_COPY.hero.highlights.map((item, index) => (
        <HeroHighlightItem
          key={item.label}
          value={item.value}
          label={item.label}
          isPrimary={index === 0}
        />
      ))}
    </ul>
  );
}

export function HeroSection() {
  return (
    <section className="hero" aria-labelledby="thesis">
      <HeroOrbits />
      <div className="hero-copy">
        <p className="eyebrow font-mono">{LANDING_COPY.hero.eyebrow}</p>
        <h1 id="thesis">
          Tomorrow’s revenue. <span className="break">Today’s capital.</span>
        </h1>
        <p className="lede tabular-nums">{LANDING_COPY.hero.subtitle}</p>
        <HeroActions />
        <HeroHighlights />
      </div>
    </section>
  );
}
