// Card → page expansion. The company's photo grows from where it sits on the
// card to where it sits at the top of the company page while the page's
// background fills in; then the page takes over underneath. People never lose
// their place: the thing they tapped is the thing that becomes the page.
import { router } from "expo-router";
import { createContext, useCallback, useContext, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Animated, Easing, Image, Platform, View, type ImageSourcePropType } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { T } from "@/components/ui";
import { color, radius, space } from "@/theme";

type Rect = { x: number; y: number; w: number; h: number };
type Job = { id: string; from: Rect; src: ImageSourcePropType | null; tint: string; letter: string };
type Measurable = { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void };

/** Keeps a View in the native tree so it can be measured (react-native-web has no such prop). */
export const measurable = Platform.OS === "web" ? {} : { collapsable: false };

const Ctx = createContext<(job: Omit<Job, "from">, el: Measurable | null) => void>(() => undefined);
export const useExpand = () => useContext(Ctx);

/** Where the photo sits at the top of the company page (see note/[id].tsx). */
const HERO_H = 190;

export function ExpandProvider({ children }: { children: ReactNode }) {
  const inset = useSafeAreaInsets();
  const root = useRef<ComponentRef<typeof View>>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [area, setArea] = useState({ x: 0, y: 0, w: 0, h: 0 });
  const t = useState(() => new Animated.Value(0))[0];
  const fade = useState(() => new Animated.Value(1))[0];

  const expand = useCallback((j: Omit<Job, "from">, el: Measurable | null) => {
    const open = () => router.push({ pathname: "/note/[id]", params: { id: j.id, expand: "1" } });
    if (!el || !root.current) return open();
    root.current.measureInWindow((rx, ry, rw, rh) => {
      setArea({ x: rx, y: ry, w: rw, h: rh });
      el.measureInWindow((x, y, w, h) => {
        setJob({ ...j, from: { x: x - rx, y: y - ry, w, h } });
        t.setValue(0);
        fade.setValue(1);
        // Runs on the native driver (transforms and opacity only), so mounting
        // the company page underneath can't make it stutter.
        Animated.timing(t, { toValue: 1, duration: 420, easing: Easing.bezier(0.2, 0, 0, 1), useNativeDriver: true }).start(() =>
          // Let the page finish drawing under the overlay, then lift the overlay off.
          setTimeout(() => Animated.timing(fade, { toValue: 0, duration: 200, useNativeDriver: true }).start(() => setJob(null)), 120));
        // Start mounting the page right away, hidden under the overlay.
        setTimeout(open, 30);
      });
    });
  }, [t, fade]);

  const to: Rect = { x: space.lg, y: inset.top + 52 + space.xs, w: area.w - space.lg * 2, h: HERO_H };
  const lerp = (a: number, b: number) => t.interpolate({ inputRange: [0, 1], outputRange: [a, b] });
  // The photo box sits at its final rect and is transformed back to the card's
  // rect; the image inside is counter-scaled so it is never squashed.
  const g = job && to.w > 0 ? (() => {
    const sx = job.from.w / to.w, sy = job.from.h / to.h, cover = Math.max(sx, sy);
    return {
      box: [
        { translateX: lerp(job.from.x + job.from.w / 2 - (to.x + to.w / 2), 0) },
        { translateY: lerp(job.from.y + job.from.h / 2 - (to.y + to.h / 2), 0) },
        { scaleX: lerp(sx, 1) },
        { scaleY: lerp(sy, 1) },
      ],
      img: [{ scaleX: lerp(cover / sx, 1) }, { scaleY: lerp(cover / sy, 1) }],
    };
  })() : null;

  return (
    <Ctx.Provider value={expand}>
      <View ref={root} style={{ flex: 1 }} {...measurable}>
        {children}
        {job && (
          <Animated.View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, opacity: fade }}>
            <Animated.View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: color.bg, opacity: t }} />
            {g && (
              <Animated.View style={{
                position: "absolute", overflow: "hidden", backgroundColor: job.tint,
                left: to.x, top: to.y, width: to.w, height: to.h, borderRadius: radius.xl, transform: g.box,
              }}>
                <Animated.View style={{ flex: 1, transform: g.img }}>
                  {job.src
                    ? <Image source={job.src} resizeMode="cover" style={{ width: "100%", height: "100%" }} />
                    : <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}><T v="display" c="rgba(20,19,24,0.55)">{job.letter}</T></View>}
                </Animated.View>
              </Animated.View>
            )}
          </Animated.View>
        )}
      </View>
    </Ctx.Provider>
  );
}
