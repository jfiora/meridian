import { LANDING_COPY } from "../../content/landingCopy.ts";
import { DATUM_STATIONS, type DatumStationData } from "../../content/landingData.ts";
import { RoomSection } from "../ui/RoomSection.tsx";
import { SectionIntro } from "../ui/SectionIntro.tsx";
import { DatumField } from "./DatumField.tsx";

function DatumOrbitDiagram() {
  return (
    <div className="datum-orbit-wrap">
      <DatumField variant="wide" width={1120} height={160} cx={560} cy={88} rx={470} ry={54} />
      <DatumField variant="compact" width={320} height={188} cx={160} cy={104} rx={124} ry={58} />
    </div>
  );
}

function DatumStationItem({ station }: { station: DatumStationData }) {
  const isCap = station.place === "is-cap";

  return (
    <li className={`datum-read ${station.place}`}>
      <span className={`datum-value tabular-nums${isCap ? " gold" : ""}`}>{station.value}</span>
      <span className="datum-name">{station.label}</span>
      <span className="datum-detail tabular-nums">{station.description}</span>
    </li>
  );
}

function DatumStationsList() {
  return (
    <ol className="datum-reads">
      {DATUM_STATIONS.map((station) => (
        <DatumStationItem key={station.label} station={station} />
      ))}
    </ol>
  );
}

function DatumDisclosureItem({ label, description }: { label: string; description: string }) {
  return (
    <li>
      <span className="risk-label font-mono">{label}</span>
      <span className="datum-bound tabular-nums">{description}</span>
    </li>
  );
}

function DatumDisclosuresList() {
  return (
    <ul className="datum-bounds">
      {LANDING_COPY.terms.disclosures.map((item) => (
        <DatumDisclosureItem
          key={item.label}
          label={item.label}
          description={item.description}
        />
      ))}
    </ul>
  );
}

export function EconomicsSection() {
  const { eyebrow, title, subtitle } = LANDING_COPY.terms;

  return (
    <RoomSection className="band datum room room-note" id="economics" titleId="economics-title">
      <SectionIntro
        chapter="03"
        eyebrow={eyebrow}
        titleId="economics-title"
        title={title}
        subtitle={subtitle}
      />
      <DatumOrbitDiagram />
      <DatumStationsList />
      <DatumDisclosuresList />
    </RoomSection>
  );
}
