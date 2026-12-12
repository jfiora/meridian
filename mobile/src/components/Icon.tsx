// Line icons from the Figma file: 24px grid, 1.5px stroke, rounded ends.
import Svg, { Circle, Ellipse, Path, Polyline, Rect } from "react-native-svg";

import { color } from "@/theme";

const shapes = {
  portfolio: <Path d="M4 20V11M10 20V5M16 20v-6M21 20H3" />,
  explore: (
    <>
      <Circle cx={12} cy={12} r={9} />
      <Ellipse cx={12} cy={12} rx={4} ry={9} />
      <Path d="M3 12h18" />
    </>
  ),
  activity: <Path d="M3 12h4l3-7 4 14 3-7h4" />,
  wallet: (
    <>
      <Rect x={3} y={6} width={18} height={14} rx={2} />
      <Path d="M3 10h18M16 15h2" />
    </>
  ),
  "chevron-right": <Path d="m9 6 6 6-6 6" />,
  "arrow-left": <Path d="M19 12H5M11 6l-6 6 6 6" />,
  bell: (
    <>
      <Path d="M6 16v-5a6 6 0 1 1 12 0v5l2 2H4l2-2Z" />
      <Path d="M10 21a2 2 0 0 0 4 0" />
    </>
  ),
  shield: (
    <>
      <Path d="M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6l-7-3Z" />
      <Path d="m9 12 2 2 4-4" />
    </>
  ),
  info: (
    <>
      <Circle cx={12} cy={12} r={9} />
      <Path d="M12 11v5M12 8h.01" />
    </>
  ),
  external: <Path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />,
  plus: <Path d="M12 5v14M5 12h14" />,
  "arrow-down": <Path d="M12 5v14M6 13l6 6 6-6" />,
  "arrow-up": <Path d="M12 19V5M6 11l6-6 6 6" />,
  copy: (
    <>
      <Rect x={9} y={9} width={11} height={11} rx={2} />
      <Path d="M5 15V6a1 1 0 0 1 1-1h9" />
    </>
  ),
  check: <Path d="m5 12 5 5 9-10" />,
  user: (
    <>
      <Circle cx={12} cy={8} r={4} />
      <Path d="M4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5" />
    </>
  ),
  briefcase: (
    <>
      <Rect x={3} y={7} width={18} height={13} rx={2} />
      <Path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 13h18" />
    </>
  ),
  home: <Path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1v-8Z" />,
  calendar: (
    <>
      <Rect x={4} y={5} width={16} height={15} rx={2} />
      <Path d="M4 10h16M9 3v4M15 3v4" />
    </>
  ),
  clock: (
    <>
      <Circle cx={12} cy={12} r={9} />
      <Path d="M12 7v5l3 2" />
    </>
  ),
  "check-circle": (
    <>
      <Circle cx={12} cy={12} r={9} />
      <Path d="m8 12 3 3 5-6" />
    </>
  ),
  "chevron-down": <Path d="m6 9 6 6 6-6" />,
  "face-id": (
    <>
      <Path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" />
      <Path d="M9 9v1M15 9v1M12 9v4h-1M9 16c1.5 1 4.5 1 6 0" />
    </>
  ),
  "trend-up": <Path d="M3 17l6-6 4 4 8-8M15 7h6v6" />,
  filter: <Path d="M4 6h16M7 12h10M10 18h4" />,
  rotate: <Path d="M4 12a8 8 0 0 1 13.7-5.6L20 9M20 4v5h-5M20 12a8 8 0 0 1-13.7 5.6L4 15M4 20v-5h5" />,
} as const;

export type IconName = keyof typeof shapes;

export function Icon({ name, size = 24, tint = color.textMuted, weight = 1.5 }: { name: IconName; size?: number; tint?: string; weight?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth={weight} strokeLinecap="round" strokeLinejoin="round">
      {shapes[name]}
    </Svg>
  );
}

// Meridian symbol: globe in Violet Steel, Λ peak in Silver Lilac (or gold).
export function Symbol({ size = 32, peak = color.accent }: { size?: number; peak?: string }) {
  const k = 400 / size;
  return (
    <Svg width={size} height={size} viewBox="0 0 400 400" fill="none">
      <Circle cx={200} cy={200} r={177.5} stroke={color.lineStrong} strokeWidth={Math.max(5, 1.2 * k)} />
      <Ellipse cx={200} cy={200} rx={83} ry={177.5} stroke={color.lineStrong} strokeWidth={Math.max(5, 1.2 * k)} />
      <Path d="M25 107h350M22.5 200h355M25 293h350" stroke={color.lineStrong} strokeWidth={Math.max(5, 1.2 * k)} />
      <Polyline points="122.5,248.5 200,89.5 277.5,248.5" stroke={peak} strokeWidth={Math.max(14, 3.2 * k)} strokeLinejoin="round" />
    </Svg>
  );
}
