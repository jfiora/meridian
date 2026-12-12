// The Meridian symbol drawing itself: globe, meridian, latitudes, then the
// peak. The geometry is the brand kit's own (brand/logo/svg/meridian-symbol-
// dark.svg, 400×400 viewBox; the latitudes are its clipped lines, ended at the
// circle), so the finished drawing is the official symbol, not a redraw.
import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";
import Svg, { Circle, Ellipse, G, Line, Polyline } from "react-native-svg";

const GLOBE = "#6F687E"; // Violet Steel
const PEAK = "#B7B1CB"; // Silver Lilac

// Path lengths, for the dash trick: a dash as long as the path, offset away.
const L = {
  circle: 2 * Math.PI * 177.5,
  ellipse: Math.PI * (3 * (177.5 + 83) - Math.sqrt((3 * 177.5 + 83) * (177.5 + 3 * 83))),
  lat: 2 * Math.sqrt(177.5 ** 2 - 93 ** 2),
  equator: 355,
  peak: 2 * Math.hypot(77.5, 159),
};

/** Draws once on mount over `duration` ms; `onDone` fires when the peak lands. */
export function DrawnSymbol({ size = 140, duration = 1500, delay = 0, onDone }: {
  size?: number; duration?: number; delay?: number; onDone?: () => void;
}) {
  // Progress 0→1, stepped per frame: a small SVG redraws cheaply, and this
  // works the same on iOS and in the web preview.
  const [t, setT] = useState(0);

  useEffect(() => {
    let raf = 0, timer: ReturnType<typeof setTimeout> | undefined, stop = false;
    const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (stop) return;
      if (reduce) { setT(1); onDone?.(); return; }
      timer = setTimeout(() => {
        const t0 = Date.now();
        const step = () => {
          const k = Math.min(1, (Date.now() - t0) / duration);
          setT(ease(k));
          if (k < 1) raf = requestAnimationFrame(step);
          else onDone?.();
        };
        raf = requestAnimationFrame(step);
      }, delay);
    });
    return () => { stop = true; cancelAnimationFrame(raf); clearTimeout(timer); };
    // Runs once: the drawing is an entrance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Each stroke draws within its own slice of the timeline.
  const draw = (len: number, from: number, to: number) => ({
    strokeDasharray: `${len} ${len}`,
    strokeDashoffset: len * (1 - Math.min(1, Math.max(0, (t - from) / (to - from)))),
  });
  const lat = (y: number, len: number, from: number, to: number) => (
    <Line x1={200 - len / 2} y1={y} x2={200 + len / 2} y2={y} {...draw(len, from, to)} />
  );

  return (
    <Svg width={size} height={size} viewBox="0 0 400 400" accessibilityLabel="Meridian">
      {/* Starts at the top and runs clockwise, like the meridian lines it echoes. */}
      <Circle cx={200} cy={200} r={177.5} fill="none" stroke={GLOBE} strokeWidth={5}
        transform="rotate(-90 200 200)" {...draw(L.circle, 0, 0.5)} />
      <Ellipse cx={200} cy={200} rx={83} ry={177.5} fill="none" stroke={GLOBE} strokeWidth={5}
        transform="rotate(-90 200 200)" {...draw(L.ellipse, 0.18, 0.62)} />
      <G fill="none" stroke={GLOBE} strokeWidth={5}>
        {lat(107, L.lat, 0.32, 0.6)}
        {lat(200, L.equator, 0.38, 0.66)}
        {lat(293, L.lat, 0.44, 0.72)}
      </G>
      <Polyline points="122.5,248.5 200,89.5 277.5,248.5" fill="none" stroke={PEAK} strokeWidth={14}
        strokeLinejoin="round" strokeLinecap="butt" {...draw(L.peak, 0.62, 1)} />
    </Svg>
  );
}
