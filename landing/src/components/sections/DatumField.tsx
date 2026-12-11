export interface DatumFieldProps {
  variant: "wide" | "compact";
  width: number;
  height: number;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

export function DatumField({ variant, width, height, cx, cy, rx, ry }: DatumFieldProps) {
  const top = cy - ry;
  const left = cx - rx;
  const right = cx + rx;
  const dot = variant === "wide" ? 4 : 3.5;

  return (
    <svg
      className={`datum-field datum-field-${variant}`}
      viewBox={`0 0 ${width} ${height}`}
      fill="none"
      aria-hidden="true"
    >
      <ellipse className="datum-globe" cx={cx} cy={cy} rx={rx} ry={ry} />
      <path className="datum-arc" d={`M ${left} ${cy} A ${rx} ${ry} 0 0 1 ${right} ${cy}`} />
      <line className="datum-plumb" x1={cx} y1={top + 22} x2={cx} y2={height} />
      <circle className="datum-dot datum-dot-origin" cx={left} cy={cy} r={dot} />
      <circle className="datum-dot datum-dot-cap" cx={cx} cy={top} r={dot + 0.5} />
      <circle className="datum-dot datum-dot-settle" cx={right} cy={cy} r={dot} />
      <g className="datum-rider" transform={`translate(${cx} ${top})`}>
        <polyline points="-12,16 0,0 12,16" />
      </g>
    </svg>
  );
}
