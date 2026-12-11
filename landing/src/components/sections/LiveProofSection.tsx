import { LANDING_COPY } from "../../content/landingCopy.ts";
import {
  CHANNELS,
  NOTE_POLICY,
  RECORDS,
  type ChannelCardData,
  type VerifiedRecordData,
} from "../../content/landingData.ts";
import { externalLinkProps } from "../../utils/links.ts";
import { PolicyIdControl } from "../ui/PolicyIdControl.tsx";
import { RoomSection } from "../ui/RoomSection.tsx";
import { SectionIntro } from "../ui/SectionIntro.tsx";

function ChannelCard({ card }: { card: ChannelCardData }) {
  return (
    <a className="channel" href={card.href} {...externalLinkProps(card.external)}>
      <div>
        <strong>{card.title}</strong>
        <p className="channel-body">{card.description}</p>
      </div>
      <span className="channel-cta">
        {card.cta} <span aria-hidden="true">↗</span>
      </span>
    </a>
  );
}

function ChannelGrid() {
  return (
    <div className="channels">
      {CHANNELS.map((card) => (
        <ChannelCard key={card.title} card={card} />
      ))}
    </div>
  );
}

function VerifiedRecordItem({ record }: { record: VerifiedRecordData }) {
  return (
    <li>
      <a href={record.href} {...externalLinkProps(true)}>
        <span className="record-label tabular-nums">
          <span className="record-step font-mono tabular-nums">{record.step}</span>
          <span aria-hidden="true"> · </span>
          {record.label}
        </span>
        <span className="record-meta">
          {record.cta} <span aria-hidden="true">↗</span>
        </span>
      </a>
    </li>
  );
}

function VerifiedRecordsPanel() {
  return (
    <div className="records-panel" id="verified-transactions">
      <div className="records-header">
        <div className="records-meta font-mono">
          <span className="records-eyebrow">VERIFIED PREPROD NOTE · POLICY ID:</span>
          <PolicyIdControl policyId={NOTE_POLICY} />
        </div>
      </div>
      <div className="records-body">
        <span className="ledger-scan" aria-hidden="true" />
        <ul className="records">
          {RECORDS.map((record) => (
            <VerifiedRecordItem key={record.step} record={record} />
          ))}
        </ul>
      </div>
    </div>
  );
}

export function LiveProofSection() {
  const { eyebrow, title, subtitle } = LANDING_COPY.liveProof;

  return (
    <RoomSection className="band room room-proof" id="live-proof" titleId="live-proof-title">
      <SectionIntro
        chapter="04"
        eyebrow={eyebrow}
        titleId="live-proof-title"
        title={title}
        subtitle={subtitle}
      />
      <ChannelGrid />
      <VerifiedRecordsPanel />
    </RoomSection>
  );
}
