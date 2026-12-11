import type { ReactNode } from "react";

interface RoomSectionProps {
  id: string;
  titleId: string;
  className: string;
  children: ReactNode;
}

export function RoomSection({ id, titleId, className, children }: RoomSectionProps) {
  return (
    <section className={className} id={id} aria-labelledby={titleId}>
      <span className="room-cut" aria-hidden="true" />
      {children}
    </section>
  );
}
