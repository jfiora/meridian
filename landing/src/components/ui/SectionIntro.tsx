interface SectionIntroProps {
  chapter: string;
  eyebrow: string;
  titleId: string;
  title: string;
  subtitle: string;
}

export function SectionIntro({ chapter, eyebrow, titleId, title, subtitle }: SectionIntroProps) {
  return (
    <div className="band-intro">
      <p className="eyebrow font-mono">
        <span className="chapter">{chapter}</span>
        {eyebrow}
      </p>
      <h2 id={titleId}>{title}</h2>
      <p className="tabular-nums">{subtitle}</p>
    </div>
  );
}
