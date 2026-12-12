// Card → page expansion. The company's photo grows from where it sits on the
// card to where it sits at the top of the company page while the page's
// background fills in; then the page takes over underneath. People never lose
// their place: the thing they tapped is the thing that becomes the page.
import { router } from "expo-router";
import { createContext, useCallback, useContext, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Animated, Image, View, type ImageSourcePropType } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { T } from "@/components/ui";
import { color, radius, space } from "@/theme";

type Rect = { x: number; y: number; w: number; h: number };
type Job = { id: string; from: Rect; src: ImageSourcePropType | null; tint: string; letter: string };
type Measurable = { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void };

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
        Animated.spring(t, { toValue: 1, useNativeDriver: false, speed: 16, bounciness: 2 }).start(() => {
          open();
          // Let the page draw under the overlay, then lift the overlay off.
          setTimeout(() => Animated.timing(fade, { toValue: 0, duration: 220, useNativeDriver: false }).start(() => setJob(null)), 140);
        });
      });
    });
  }, [t, fade]);

  const to: Rect = { x: space.lg, y: inset.top + 52 + space.xs, w: area.w - space.lg * 2, h: HERO_H };
  const lerp = (a: number, b: number) => t.interpolate({ inputRange: [0, 1], outputRange: [a, b] });

  return (
    <Ctx.Provider value={expand}>
      <View ref={root} style={{ flex: 1 }} collapsable={false}>
        {children}
        {job && (
          <Animated.View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, opacity: fade }}>
            <Animated.View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: color.bg, opacity: t }} />
            <Animated.View style={{
              position: "absolute", overflow: "hidden", backgroundColor: job.tint,
              left: lerp(job.from.x, to.x), top: lerp(job.from.y, to.y), width: lerp(job.from.w, to.w), height: lerp(job.from.h, to.h),
              borderRadius: lerp(radius.lg, radius.xl),
            }}>
              {job.src
                ? <Image source={job.src} resizeMode="cover" style={{ width: "100%", height: "100%" }} />
                : <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}><T v="display" c="rgba(20,19,24,0.55)">{job.letter}</T></View>}
            </Animated.View>
          </Animated.View>
        )}
      </View>
    </Ctx.Provider>
  );
}
