// Base components, one per Figma component: Text styles, Button, Badge,
// Progress, Row, Card, Screen scaffolding.
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/Icon";
import type { Stage } from "@/data/mock";
import { color, radius, space, type, type TypeName } from "@/theme";

export function T({ v = "body", c = color.text, style, children, lines, center }: {
  v?: TypeName; c?: string; style?: StyleProp<TextStyle>; children: ReactNode; lines?: number; center?: boolean;
}) {
  return (
    <Text numberOfLines={lines} style={[type[v] as TextStyle, { color: c }, center && { textAlign: "center" }, style]}>
      {children}
    </Text>
  );
}

export function Button({ label, onPress, kind = "primary", disabled }: {
  label: string; onPress?: () => void; kind?: "primary" | "secondary" | "ghost"; disabled?: boolean;
}) {
  return (
    <Pressable
      disabled={disabled}
      onPress={() => {
        Haptics.selectionAsync();
        onPress?.();
      }}
      style={({ pressed }) => [
        s.button,
        kind === "primary" && { backgroundColor: color.accent },
        kind === "secondary" && { borderWidth: 1.5, borderColor: color.lineStrong },
        (pressed || disabled) && { opacity: disabled ? 0.4 : 0.8 },
      ]}
    >
      <T v="button" c={kind === "primary" ? color.accentInk : kind === "ghost" ? color.accent : color.text}>{label}</T>
    </Pressable>
  );
}

export function Badge({ stage }: { stage: Stage }) {
  const bg = stage === "Funding" ? color.highlight : stage === "Active" ? color.accent : color.track;
  return (
    <View style={[s.badge, { backgroundColor: bg }]}>
      <T v="eyebrow" c={stage === "Repaid" ? color.text : color.accentInk}>{stage}</T>
    </View>
  );
}

export function Progress({ value, tint = color.accent }: { value: number; tint?: string }) {
  return (
    <View style={s.track}>
      <View style={[s.fill, { width: `${Math.min(100, Math.max(0, value * 100))}%`, backgroundColor: tint }]} />
    </View>
  );
}

export function Row({ label, value, last, valueColor = color.text }: { label: string; value: string; last?: boolean; valueColor?: string }) {
  return (
    <View style={[s.row, !last && s.hairline]}>
      <T c={color.textMuted}>{label}</T>
      <T v="bodyStrong" c={valueColor}>{value}</T>
    </View>
  );
}

export function Card({ children, style, border }: { children: ReactNode; style?: StyleProp<ViewStyle>; border?: string }) {
  return <View style={[s.card, border && { borderWidth: 1, borderColor: border }, style]}>{children}</View>;
}

export function Eyebrow({ children, c = color.textMuted }: { children: ReactNode; c?: string }) {
  return <T v="eyebrow" c={c}>{children}</T>;
}

export function Pill({ label, active, onPress, flex, segment }: { label: string; active?: boolean; onPress?: () => void; flex?: boolean; segment?: boolean }) {
  const on = segment ? { backgroundColor: color.track, borderColor: color.track } : { backgroundColor: color.surface, borderColor: color.accent };
  return (
    <Pressable onPress={onPress} style={[s.pill, flex && { flex: 1, alignItems: "center" }, segment && { borderColor: "transparent", paddingHorizontal: 4 }, active ? on : null]}>
      <T v="bodyStrong" c={active ? color.text : color.textMuted}>{label}</T>
    </Pressable>
  );
}

// Screen with a back arrow, a title and an optional sticky CTA area.
export function Screen({ title, children, cta, back = true, scroll = true, header }: {
  title?: string; children: ReactNode; cta?: ReactNode; back?: boolean; scroll?: boolean; header?: ReactNode;
}) {
  const inset = useSafeAreaInsets();
  const Body = scroll ? ScrollView : View;
  return (
    <View style={[s.screen, { paddingTop: inset.top }]}>
      {(back || title || header) && (
        <View style={s.nav}>
          {back && (
            <Pressable hitSlop={12} onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}>
              <Icon name="arrow-left" tint={color.text} />
            </Pressable>
          )}
          {header ?? (title ? <T v="heading">{title}</T> : null)}
        </View>
      )}
      <Body style={{ flex: 1 }} contentContainerStyle={scroll ? s.content : undefined}>
        {scroll ? children : <View style={[s.content, { flex: 1 }]}>{children}</View>}
      </Body>
      {cta && <View style={[s.cta, { paddingBottom: Math.max(inset.bottom, space.md) }]}>{cta}</View>}
    </View>
  );
}

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg },
  nav: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.md, paddingVertical: 10 },
  content: { paddingHorizontal: space.lg, paddingTop: space.xs, paddingBottom: space.xl, gap: space.lg },
  cta: { paddingHorizontal: space.lg, paddingTop: space.md, gap: space.xs, borderTopWidth: 1, borderTopColor: color.line, backgroundColor: color.bg },
  button: { height: 52, borderRadius: radius.full, alignItems: "center", justifyContent: "center", paddingHorizontal: space.lg },
  badge: { alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.full },
  track: { height: 6, borderRadius: 3, backgroundColor: color.track, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3 },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 14, gap: space.md },
  hairline: { borderBottomWidth: StyleSheet.hairlineWidth * 2, borderBottomColor: color.line },
  card: { backgroundColor: color.surface, borderRadius: radius.xl, padding: 20, gap: space.sm },
  pill: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.full, borderWidth: 1, borderColor: color.line },
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  baseline: { flexDirection: "row", alignItems: "baseline", gap: space.xs },
});
