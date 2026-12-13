import { LANDING_COPY } from "../../content/landingCopy.ts";
import { RoomSection } from "../ui/RoomSection.tsx";
import { SectionIntro } from "../ui/SectionIntro.tsx";

interface Screen {
  file: string;
  alt: string;
}

/** Captures of the real app (mobile/), with sample balances. */
function Phone({ place, screens }: { place: "left" | "center" | "right"; screens: readonly Screen[] }) {
  return (
    <div className={`phone phone-${place}`}>
      <div className="phone-float">
        <div className="phone-screen">
          {screens.map((screen, index) => (
            <img
              key={screen.file}
              src={`/app/${screen.file}.webp`}
              alt={index === 0 ? screen.alt : ""}
              width={640}
              height={1385}
              loading="lazy"
              decoding="async"
            />
          ))}
        </div>
      </div>
    </div>
  );
}

export function MobileAppSection() {
  const { eyebrow, title, subtitle, features, note, cta, ctaHref, code, codeHref } = LANDING_COPY.mobileApp;

  return (
    <RoomSection className="band room room-mobile" id="mobile-app" titleId="mobile-app-title">
      <div className="mobile-layout">
        <div className="mobile-copy">
          <SectionIntro
            chapter="04"
            eyebrow={eyebrow}
            titleId="mobile-app-title"
            title={title}
            subtitle={subtitle}
          />
          <ul className="mobile-features">
            {features.map((feature) => (
              <li key={feature.title}>
                <h3>{feature.title}</h3>
                <p className="tabular-nums">{feature.description}</p>
              </li>
            ))}
          </ul>
          <div className="mobile-actions">
            <a className="button" href={ctaHref}>{cta}</a>
            <a className="button button-quiet" href={codeHref} target="_blank" rel="noreferrer">{code}</a>
          </div>
          <p className="fine">{note}</p>
        </div>
        <div className="phones">
          <Phone place="left" screens={[{ file: "estimate", alt: "The app estimates what an investment could pay back each month" }]} />
          <Phone place="right" screens={[{ file: "wallet", alt: "The wallet screen: $1,250 available to invest, protected by Face ID" }]} />
          <Phone
            place="center"
            screens={[
              { file: "home", alt: "The home screen: $40 ready to collect and the investor's companies" },
              { file: "payments", alt: "" },
              { file: "activity", alt: "" },
            ]}
          />
        </div>
      </div>
    </RoomSection>
  );
}
