import { LANDING_COPY } from "../../content/landingCopy.ts";
import { CHART_FIXES, type ChartFixData } from "../../content/landingData.ts";
import { PeakIcon } from "../ui/PeakIcon.tsx";
import { RoomSection } from "../ui/RoomSection.tsx";
import { SectionIntro } from "../ui/SectionIntro.tsx";

function RoadmapCoastGraphic() {
  return (
    <div className="chart-coast" aria-hidden="true">
      <svg className="chart-coast-spin" viewBox="0 0 1440 640">
        <defs>
          <mask id="meridian-coast-mask" maskUnits="userSpaceOnUse">
            <rect width="1440" height="640" fill="white" />
            <rect x="260" width="920" height="640" fill="black" />
          </mask>
        </defs>
        <g mask="url(#meridian-coast-mask)">
          <ellipse className="chart-coast-line" cx="120" cy="150" rx="240" ry="70" />
          <ellipse className="chart-coast-line" cx="1320" cy="280" rx="250" ry="82" />
          <ellipse className="chart-coast-line" cx="150" cy="520" rx="200" ry="58" />
          <path className="chart-coast-line" d="M 40 80 C 180 140, 80 260, 30 360" />
          <path className="chart-coast-line" d="M 1410 90 C 1260 180, 1380 340, 1420 480" />
        </g>
      </svg>
    </div>
  );
}

function RoadmapCompassReadout() {
  return (
    <div className="chart-readout">
      <svg className="chart-rose" viewBox="0 0 120 120" aria-hidden="true">
        <path className="chart-rose-track" d="M 18 98 A 80 80 0 0 1 98 18" />
        <path className="chart-rose-arc" d="M 18 98 A 80 80 0 0 1 98 18" />
        <g className="chart-rose-rider">
          <circle r="3.5" />
        </g>
      </svg>
      <div className="chart-readout-copy">
        <p className="chart-degree tabular-nums">
          <span className="chart-degree-value">180</span>°
        </p>
        <p className="chart-legend font-mono">V1 · Issuance & settlement</p>
      </div>
    </div>
  );
}

function RoadmapMeridianTrack() {
  return (
    <div className="chart-meridian" aria-hidden="true">
      <span className="chart-track" />
      <span className="chart-track-fill" />
      <PeakIcon className="chart-peak" strokeWidth={2.2} strokeLinecap="round" />
    </div>
  );
}

function RoadmapFixItem({ fix }: { fix: ChartFixData }) {
  return (
    <li
      className={`chart-fix${fix.here ? " is-here is-passed" : ""}`}
      data-degree={fix.degree}
      data-legend={`${fix.phase} · ${fix.title}`}
    >
      <span className="chart-dot" aria-hidden="true" />
      <span className="chart-tick" aria-hidden="true" />
      <p className="chart-fix-meta font-mono">
        <span className="chart-fix-degree tabular-nums">{fix.degree}°</span>
        <span className="chart-fix-phase">{fix.here ? "Here" : fix.phase}</span>
      </p>
      <h3>{fix.title}</h3>
      <p className="tabular-nums">{fix.description}</p>
    </li>
  );
}

function RoadmapFixesList() {
  return (
    <ol className="chart-fixes">
      {CHART_FIXES.map((fix) => (
        <RoadmapFixItem key={fix.title} fix={fix} />
      ))}
    </ol>
  );
}

export function RoadmapSection() {
  const { eyebrow, title, subtitle } = LANDING_COPY.roadmap;

  return (
    <RoomSection className="band room room-later" id="roadmap" titleId="roadmap-title">
      <SectionIntro
        chapter="05"
        eyebrow={eyebrow}
        titleId="roadmap-title"
        title={title}
        subtitle={subtitle}
      />
      <div className="chart">
        <RoadmapCoastGraphic />
        <RoadmapCompassReadout />
        <div className="chart-body">
          <RoadmapMeridianTrack />
          <RoadmapFixesList />
        </div>
      </div>
    </RoomSection>
  );
}
