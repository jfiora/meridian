// Small, quick motion that makes the app feel alive: content fades up as it
// appears, figures count up, bars grow, live things pulse, cards give under the
// finger. Everything is short (under a second) and skipped when the person
// asked the phone to reduce motion.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AccessibilityInfo, Animated, Easing, Pressable, type PressableProps, type StyleProp, type ViewStyle } from "react-native";

let reduce = false;
AccessibilityInfo.isReduceMotionEnabled?.().then((r) => (reduce = r), () => undefined);

const ease = Easing.out(Easing.cubic);

/** Fades and slides its children up when they first appear. */
export function FadeIn({ delay = 0, children, style }: { delay?: number; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useState(() => new Animated.Value(reduce ? 1 : 0))[0];
  useEffect(() => {
    Animated.timing(t, { toValue: 1, duration: 420, delay, easing: ease, useNativeDriver: true }).start();
  }, [t, delay]);
  return (
    <Animated.View style={[style, { opacity: t, transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}

/** A number that counts from its last value to the new one. */
export function useCountUp(value: number, ms = 800) {
  const [shown, setShown] = useState(reduce ? value : 0);
  const from = useRef(shown);
  useEffect(() => {
    if (reduce) return;
    const start = Date.now();
    const a = from.current;
    let raf = 0;
    const step = () => {
      const k = Math.min(1, (Date.now() - start) / ms);
      const v = a + (value - a) * (1 - Math.pow(1 - k, 3));
      setShown(v);
      from.current = v;
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return reduce ? value : shown;
}

/** A small dot that breathes, for things happening right now. */
export function Pulse({ color, size = 8 }: { color: string; size?: number }) {
  const t = useState(() => new Animated.Value(0))[0];
  useEffect(() => {
    if (reduce) return;
    const loop = Animated.loop(Animated.timing(t, { toValue: 1, duration: 1400, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [t]);
  return (
    <Animated.View style={{ width: size, height: size }}>
      <Animated.View style={{
        position: "absolute", width: size, height: size, borderRadius: size / 2, backgroundColor: color,
        opacity: t.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }),
        transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [1, 2.6] }) }],
      }} />
      <Animated.View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />
    </Animated.View>
  );
}

/** A pressable that gives a little under the finger. */
export function PressScale({ children, style, ...rest }: PressableProps & { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useState(() => new Animated.Value(1))[0];
  const to = (v: number) => Animated.spring(t, { toValue: v, useNativeDriver: true, speed: 40, bounciness: 6 }).start();
  return (
    <Pressable {...rest} onPressIn={(e) => { to(0.97); rest.onPressIn?.(e); }} onPressOut={(e) => { to(1); rest.onPressOut?.(e); }}>
      <Animated.View style={[style, { transform: [{ scale: t }] }]}>{children}</Animated.View>
    </Pressable>
  );
}
