import { LANDING_COPY } from "../../content/landingCopy.ts";
import { RoomSection } from "../ui/RoomSection.tsx";
import { SectionIntro } from "../ui/SectionIntro.tsx";

function ParticipantRoleItem({
  number,
  title,
  description,
}: {
  number: string;
  title: string;
  description: string;
}) {
  return (
    <li>
      <span className="role-rule" aria-hidden="true" />
      <span className="role-index tabular-nums font-mono">{number}</span>
      <h3>{title}</h3>
      <p className="tabular-nums">{description}</p>
    </li>
  );
}

export function ParticipantsSection() {
  const { eyebrow, title, subtitle, roles } = LANDING_COPY.whoItIsFor;

  return (
    <RoomSection
      className="band room room-cast"
      id="participants"
      titleId="participants-title"
    >
      <SectionIntro
        chapter="02"
        eyebrow={eyebrow}
        titleId="participants-title"
        title={title}
        subtitle={subtitle}
      />
      <ol className="roles">
        {roles.map((role) => (
          <ParticipantRoleItem
            key={role.number}
            number={role.number}
            title={role.title}
            description={role.description}
          />
        ))}
      </ol>
    </RoomSection>
  );
}
