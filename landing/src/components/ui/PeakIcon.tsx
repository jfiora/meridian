interface PeakIconProps {
  className: string;
  strokeWidth: number;
  strokeLinecap?: "round" | "butt" | "square";
}

export function PeakIcon({ className, strokeWidth, strokeLinecap }: PeakIconProps) {
  return (
    <svg className={className} viewBox="0 0 24 20" width="16" height="14">
      <polyline
        points="1,18 12,2 23,18"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
        strokeLinecap={strokeLinecap}
      />
    </svg>
  );
}
