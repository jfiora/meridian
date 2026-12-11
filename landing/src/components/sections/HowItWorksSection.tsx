import { LANDING_COPY } from "../../content/landingCopy.ts";
import { ORBITS } from "../../content/landingData.ts";
import { PeakIcon } from "../ui/PeakIcon.tsx";
import { RoomSection } from "../ui/RoomSection.tsx";
import { SectionIntro } from "../ui/SectionIntro.tsx";

function LifecycleTrack() {
  return (
    <span className="track" aria-hidden="true">
      <span className="track-base" />
      <span className="track-fill" />
      <PeakIcon className="peak" strokeWidth={2.4} />
    </span>
  );
}

function LifecycleStepItem({
  number,
  title,
  description,
}: {
  number: string;
  title: string;
  description: string;
}) {
  return (
    <li className="step">
      <span className="step-index tabular-nums font-mono">{number}</span>
      <h3>{title}</h3>
      <p className="tabular-nums">{description}</p>
    </li>
  );
}

function LifecycleSteps() {
  return (
    <ol className="life">
      {LANDING_COPY.howItWorks.steps.map((step) => (
        <LifecycleStepItem
          key={step.number}
          number={step.number}
          title={step.title}
          description={step.description}
        />
      ))}
    </ol>
  );
}

function LiveOrbitsGraphic() {
  return (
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
  );
}

export function HowItWorksSection() {
  const { eyebrow, title, subtitle } = LANDING_COPY.howItWorks;

  return (
    <RoomSection
      className="band stage room room-protocol"
      id="how-it-works"
      titleId="how-it-works-title"
    >
      <div className="stage-view">
        <div>
          <SectionIntro
            chapter="01"
            eyebrow={eyebrow}
            titleId="how-it-works-title"
            title={title}
            subtitle={subtitle}
          />
          <div className="stage-story">
            <LifecycleTrack />
            <LifecycleSteps />
          </div>
        </div>
        <LiveOrbitsGraphic />
      </div>
    </RoomSection>
  );
}
