// Base components. Rules for using them are in mobile/DESIGN.md: one star per
// screen, numbers first, details one tap away, risk always visible.
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, Animated, Easing, LayoutAnimation, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon, type IconName } from "@/components/Icon";
import type { Stage } from "@/lib/api";
import { color, radius, space, type, type TypeName } from "@/theme";

export const tap = () => {
  if (Platform.OS !== "web") Haptics.selectionAsync();
};

export function T({ v = "body", c = color.text, style, children, lines, center }: {
  v?: TypeName; c?: string; style?: StyleProp<TextStyle>; children: ReactNode; lines?: number; center?: boolean;
}) {
  return (
    <Text numberOfLines={lines} style={[type[v] as TextStyle, { color: c, fontVariant: ["tabular-nums"] }, center && { textAlign: "center" }, style]}>
      {children}
    </Text>
  );
}

export function Button({ label, onPress, kind = "primary", disabled, icon, a11y }: {
  label: string; onPress?: () => void; kind?: "primary" | "secondary" | "ghost"; disabled?: boolean; icon?: IconName; a11y?: string;
}) {
  const ink = kind === "primary" ? color.accentInk : kind === "ghost" ? color.accent : color.text;
  // Shrinks a little under the finger and springs back; interruptible.
  const scale = useState(() => new Animated.Value(1))[0];
  const spring = (v: number) => Animated.spring(scale, { toValue: v, useNativeDriver: true, speed: 50, bounciness: 8 }).start();
  return (
    <Animated.View style={{ transform: [{ scale }] }}>
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y ?? label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPressIn={() => spring(0.96)}
      onPressOut={() => spring(1)}
      onPress={() => {
        tap();
        onPress?.();
      }}
      style={({ pressed }) => [
        s.button,
        kind === "primary" && { backgroundColor: color.accent },
        kind === "secondary" && { borderWidth: 1.5, borderColor: color.lineStrong },
        kind === "ghost" && { height: 44 },
        (pressed || disabled) && { opacity: disabled ? 0.4 : 0.8 },
      ]}
    >
      {icon && <Icon name={icon} size={22} tint={ink} weight={1.8} />}
      <T v="button" c={ink}>{label}</T>
    </Pressable>
    </Animated.View>
  );
}

// Plain-language status. The chain's stages map onto what an investor cares
// about: is it still raising, is it paying me, is it done, is it late.
export type Status = "Raising" | "Paying back" | "Paid back" | "Late";
export const statusOf = (stage: Stage): Status => (stage === "Funding" ? "Raising" : stage === "Active" ? "Paying back" : "Paid back");

const STATUS: Record<Status, { bg: string; ink: string; icon?: IconName }> = {
  Raising: { bg: "rgba(227,160,74,0.16)", ink: color.highlight },
  "Paying back": { bg: "rgba(183,177,203,0.16)", ink: color.accent },
  "Paid back": { bg: color.track, ink: color.text, icon: "check" },
  Late: { bg: "rgba(224,122,104,0.16)", ink: color.risk },
};

export function Badge({ status }: { status: Status }) {
  const st = STATUS[status];
  return (
    <View style={[s.badge, { backgroundColor: st.bg }]} accessibilityLabel={`Status: ${status}`}>
      {st.icon && <Icon name={st.icon} size={14} tint={st.ink} weight={2} />}
      <T v="caption" c={st.ink} style={{ fontSize: 13 }}>{status}</T>
    </View>
  );
}

export function Progress({ value, tint = color.accent, label }: { value: number; tint?: string; label?: string }) {
  const pct = Math.min(100, Math.max(0, value * 100));
  // Fills from where it was to where it is, so a raise visibly moves.
  const w = useState(() => new Animated.Value(0))[0];
  useEffect(() => {
    Animated.timing(w, { toValue: pct, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [w, pct]);
  return (
    <View style={s.track} accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max: 100, now: Math.round(pct) }}>
      <Animated.View style={[s.fill, { width: w.interpolate({ inputRange: [0, 100], outputRange: ["0%", "100%"] }), backgroundColor: tint }]} />
    </View>
  );
}

export function Row({ label, value, last, valueColor = color.text, hint }: { label: string; value: string; last?: boolean; valueColor?: string; hint?: string }) {
  return (
    <View style={[s.row, !last && s.hairline]} accessible accessibilityLabel={`${label}: ${value}`}>
      <View style={{ flex: 1, gap: 2 }}>
        <T c={color.textMuted}>{label}</T>
        {hint && <T v="bodyS" c={color.textMuted}>{hint}</T>}
      </View>
      <T v="bodyStrong" c={valueColor} style={{ textAlign: "right", flexShrink: 1 }}>{value}</T>
    </View>
  );
}

export function Card({ children, style, border }: { children: ReactNode; style?: StyleProp<ViewStyle>; border?: string }) {
  return <View style={[s.card, border && { borderWidth: 1, borderColor: border }, style]}>{children}</View>;
}

export function Eyebrow({ children, c = color.textMuted }: { children: ReactNode; c?: string }) {
  return <T v="eyebrow" c={c}>{children}</T>;
}

// Section title in sentence case, with an optional text action on the right.
export function SectionTitle({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={[s.between, { minHeight: 32 }]}>
      <T v="heading" style={{ flex: 1 }}>{title}</T>
      {action && (
        <Pressable accessibilityRole="button" hitSlop={12} onPress={onAction}>
          <T v="bodyStrong" c={color.accent}>{action}</T>
        </Pressable>
      )}
    </View>
  );
}

// A figure with a short label: the brand's main visual.
export function Stat({ label, value, sub, tint = color.text, big, align = "left" }: {
  label: string; value: string; sub?: string; tint?: string; big?: boolean; align?: "left" | "center";
}) {
  return (
    <View style={{ gap: 2, alignItems: align === "center" ? "center" : "flex-start", flexShrink: 1 }} accessible accessibilityLabel={`${label}: ${value}${sub ? `, ${sub}` : ""}`}>
      <T v="bodyS" c={color.textMuted}>{label}</T>
      <T v={big ? "figureL" : "heading"} c={tint}>{value}</T>
      {sub && <T v="bodyS" c={color.textMuted}>{sub}</T>}
    </View>
  );
}

export function InfoLine({ icon = "info", children, tint = color.textMuted }: { icon?: IconName; children: ReactNode; tint?: string }) {
  return (
    <View style={{ flexDirection: "row", gap: space.sm, alignItems: "flex-start" }}>
      <View style={{ paddingTop: 1 }}><Icon name={icon} size={20} tint={tint} /></View>
      <T v="bodyS" c={color.textMuted} style={{ flex: 1, fontSize: 14, lineHeight: 20 }}>{children}</T>
    </View>
  );
}

// Progressive disclosure: things only some people need stay one tap away.
export function Details({ title = "Details", children, open: initial = false }: { title?: string; children: ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(initial);
  // The section grows from where it is, and the chevron turns with it.
  const turn = useState(() => new Animated.Value(initial ? 1 : 0))[0];
  const toggle = () => {
    tap();
    LayoutAnimation.configureNext(LayoutAnimation.create(260, "easeInEaseOut", "opacity"));
    Animated.spring(turn, { toValue: open ? 0 : 1, useNativeDriver: true, speed: 30, bounciness: 4 }).start();
    setOpen((o) => !o);
  };
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={toggle}
        style={[s.between, { minHeight: 48, borderTopWidth: 1, borderTopColor: color.line }, !open && { borderBottomWidth: 1, borderBottomColor: color.line }]}
      >
        <T v="bodyStrong" c={color.text}>{title}</T>
        <Animated.View style={{ transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "180deg"] }) }] }}>
          <Icon name="chevron-down" size={20} />
        </Animated.View>
      </Pressable>
      {open && <View style={{ paddingBottom: space.xs }}>{children}</View>}
    </View>
  );
}

export function Pill({ label, active, onPress, flex, segment }: { label: string; active?: boolean; onPress?: () => void; flex?: boolean; segment?: boolean }) {
  const on = segment ? { backgroundColor: color.track, borderColor: color.track } : { backgroundColor: color.accent, borderColor: color.accent };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={() => { tap(); onPress?.(); }}
      style={[s.pill, flex && { flex: 1, alignItems: "center" }, segment && { borderColor: "transparent", paddingHorizontal: 4 }, active ? on : null]}
    >
      <T v="bodyStrong" c={active ? (segment ? color.text : color.accentInk) : color.textMuted}>{label}</T>
    </Pressable>
  );
}

/**
 * A row of choices where the highlight slides to the one picked, instead of
 * jumping. Scrolls sideways when the labels don't fit.
 */
export function PillTabs<K extends string>({ options, value, onChange, fill }: {
  options: readonly { key: K; label: string }[]; value: K; onChange: (k: K) => void; fill?: boolean;
}) {
  const [frames, setFrames] = useState<Record<string, { x: number; w: number }>>({});
  const x = useState(() => new Animated.Value(0))[0];
  const w = useState(() => new Animated.Value(0))[0];
  const at = frames[value];
  useEffect(() => {
    if (!at) return;
    Animated.parallel([
      Animated.spring(x, { toValue: at.x, useNativeDriver: false, speed: 22, bounciness: 6 }),
      Animated.spring(w, { toValue: at.w, useNativeDriver: false, speed: 22, bounciness: 6 }),
    ]).start();
  }, [at, x, w]);
  const row = (
    <View style={{ flexDirection: "row", gap: fill ? 0 : space.xs, flex: fill ? 1 : undefined }}>
      {at && <Animated.View pointerEvents="none" style={{ position: "absolute", top: 0, bottom: 0, left: x, width: w, borderRadius: radius.full, backgroundColor: color.accent }} />}
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onLayout={(e) => {
              const { x: fx, width } = e.nativeEvent.layout;
              setFrames((f) => (f[o.key]?.x === fx && f[o.key]?.w === width ? f : { ...f, [o.key]: { x: fx, w: width } }));
            }}
            onPress={() => { tap(); onChange(o.key); }}
            style={[s.pill, { borderColor: on || fill ? "transparent" : color.line }, fill && { flex: 1, alignItems: "center", minHeight: 36, paddingHorizontal: 4 }]}
          >
            <T v="bodyStrong" c={on ? color.accentInk : color.textMuted} style={fill ? { fontSize: 13 } : undefined}>{o.label}</T>
          </Pressable>
        );
      })}
    </View>
  );
  if (fill) return <View style={{ flexDirection: "row", backgroundColor: color.surface, borderRadius: radius.full, padding: 4 }}>{row}</View>;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space.lg, flexGrow: 0 }}
      contentContainerStyle={{ paddingHorizontal: space.lg }}>
      {row}
    </ScrollView>
  );
}

// Screen scaffolding. Tab screens use a large title (iOS); pushed screens get
// a back arrow and a compact title.
export function Screen({ title, largeTitle, right, children, cta, back = true, scroll = true, header, onRefresh, floating, onScroll }: {
  title?: string; largeTitle?: string; right?: ReactNode; children: ReactNode; cta?: ReactNode; back?: boolean; scroll?: boolean; header?: ReactNode;
  /** Pull to refresh. */
  onRefresh?: () => Promise<void>;
  /** An action that floats over the bottom of the content, instead of a footer. */
  floating?: ReactNode;
  onScroll?: () => void;
}) {
  const inset = useSafeAreaInsets();
  const [pulling, setPulling] = useState(false);
  const pull = onRefresh && scroll
    ? {
        refreshControl: (
          <RefreshControl
            tintColor={color.accent}
            refreshing={pulling}
            onRefresh={() => {
              setPulling(true);
              onRefresh().finally(() => setPulling(false));
            }}
          />
        ),
      }
    : {};
  const Body = scroll ? ScrollView : View;
  return (
    <View style={[s.screen, { paddingTop: inset.top }]}>
      {(back || title || header) && !largeTitle && (
        <View style={s.nav}>
          {back && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              hitSlop={10}
              style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", marginLeft: -10 }}
              onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
            >
              <Icon name="arrow-left" tint={color.text} />
            </Pressable>
          )}
          {header ?? (title ? <T v="heading" lines={1} style={{ flex: 1 }}>{title}</T> : null)}
        </View>
      )}
      <Body style={{ flex: 1 }} {...pull} {...(scroll && onScroll ? { onScroll, scrollEventThrottle: 32 } : {})}
        contentContainerStyle={scroll ? [s.content, !!largeTitle && { paddingTop: space.md }, !!floating && { paddingBottom: 120 }] : undefined}>
        {largeTitle && (
          <View style={[s.between, { minHeight: 44 }]}>
            <View accessibilityRole="header" style={{ flex: 1 }}><T v="display">{largeTitle}</T></View>
            {right}
          </View>
        )}
        {scroll ? children : <View style={[s.content, { flex: 1 }]}>{children}</View>}
      </Body>
      {cta && <View style={[s.cta, { paddingBottom: Math.max(inset.bottom, space.md) }]}>{cta}</View>}
      {floating && (
        <View pointerEvents="box-none" style={{ position: "absolute", left: space.lg, right: space.lg, bottom: Math.max(inset.bottom, space.md) + space.xs }}>
          {floating}
        </View>
      )}
    </View>
  );
}

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  nav: { flexDirection: "row", alignItems: "center", gap: space.xs, paddingHorizontal: space.md, minHeight: 52 },
  content: { paddingHorizontal: space.lg, paddingTop: space.xs, paddingBottom: space.xxl, gap: space.lg },
  cta: { paddingHorizontal: space.lg, paddingTop: space.md, gap: space.xs, borderTopWidth: 1, borderTopColor: color.line, backgroundColor: color.bg },
  button: { height: 56, borderRadius: radius.full, alignItems: "center", justifyContent: "center", paddingHorizontal: space.lg, flexDirection: "row", gap: space.xs },
  badge: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.full },
  track: { height: 8, borderRadius: 4, backgroundColor: color.track, overflow: "hidden" },
  fill: { height: 8, borderRadius: 4 },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 14, gap: space.md, minHeight: 52 },
  hairline: { borderBottomWidth: 1, borderBottomColor: color.line },
  card: { backgroundColor: color.surface, borderRadius: radius.xl, padding: 20, gap: space.sm },
  pill: { paddingHorizontal: 16, minHeight: 40, justifyContent: "center", borderRadius: radius.full, borderWidth: 1, borderColor: color.line },
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.sm },
  baseline: { flexDirection: "row", alignItems: "baseline", gap: space.xs },
});

/** While the company list loads (a reload or a link straight into a screen). */
export function Loading() {
  return (
    <Screen scroll={false}>
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator color={color.accent} />
      </View>
    </Screen>
  );
}

/**
 * A floating action that tucks into a round button while the page scrolls,
 * and opens with its label once it stops, so it never covers what is read.
 */
export function ExpandingButton({ label, icon, onPress, open, a11y }: { label: string; icon: IconName; onPress: () => void; open: boolean; a11y?: string }) {
  const [full, setFull] = useState(0);
  const t = useState(() => new Animated.Value(1))[0];
  useEffect(() => {
    Animated.spring(t, { toValue: open ? 1 : 0, useNativeDriver: false, speed: 16, bounciness: 6 }).start();
  }, [open, t]);
  return (
    <View onLayout={(e) => setFull(e.nativeEvent.layout.width)} style={{ alignItems: "flex-end" }} pointerEvents="box-none">
      {full > 0 && (
        <Animated.View style={{
          width: t.interpolate({ inputRange: [0, 1], outputRange: [56, full] }), height: 56, borderRadius: 28, overflow: "hidden",
          backgroundColor: color.accent, shadowColor: "#000", shadowOpacity: 0.4, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 8,
        }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={a11y ?? label}
            onPress={() => { tap(); onPress(); }}
            style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.xs }}
          >
            <Icon name={icon} size={22} tint={color.accentInk} weight={1.9} />
            <Animated.View style={{ opacity: t.interpolate({ inputRange: [0.55, 1], outputRange: [0, 1], extrapolate: "clamp" }), maxWidth: t.interpolate({ inputRange: [0, 1], outputRange: [0, full] }) }}>
              <T v="button" c={color.accentInk} lines={1}>{label}</T>
            </Animated.View>
          </Pressable>
        </Animated.View>
      )}
    </View>
  );
}
