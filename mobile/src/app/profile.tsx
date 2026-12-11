import { router } from "expo-router";
import { Pressable, View } from "react-native";

import { Icon } from "@/components/Icon";
import { Screen, T, tap } from "@/components/ui";
import { color, radius, space } from "@/theme";

type Item = [label: string, value?: string, danger?: boolean, onPress?: () => void];

// iOS grouped list: section title, then rows inside one rounded card.
function Section({ title, items }: { title?: string; items: Item[] }) {
  return (
    <View style={{ gap: space.xs }}>
      {title && <T v="bodyStrong" c={color.textMuted} style={{ paddingHorizontal: space.xs }}>{title}</T>}
      <View style={{ backgroundColor: color.surface, borderRadius: radius.lg, overflow: "hidden" }}>
        {items.map(([label, value, danger, onPress], i) => (
          <Pressable
            key={label}
            accessibilityRole="button"
            accessibilityLabel={value ? `${label}: ${value}` : label}
            onPress={() => { tap(); onPress?.(); }}
            style={({ pressed }) => [
              { flexDirection: "row", alignItems: "center", gap: space.xs, minHeight: 52, paddingHorizontal: space.md },
              i < items.length - 1 && { borderBottomWidth: 1, borderBottomColor: color.line },
              pressed && { backgroundColor: color.track },
            ]}
          >
            <T c={danger ? color.risk : color.text} style={{ flex: 1, fontSize: 16 }}>{label}</T>
            {value && <T c={color.textMuted}>{value}</T>}
            {!danger && <Icon name="chevron-right" size={18} />}
          </Pressable>
        ))}
      </View>
    </View>
  );
}

export default function Profile() {
  return (
    <Screen title="Profile">
      <View style={{ alignItems: "center", gap: space.xs }}>
        <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: color.surface, alignItems: "center", justifyContent: "center" }}>
          <T v="title" c={color.accent}>AM</T>
        </View>
        <T v="title">Ana Martínez</T>
        <T c={color.textMuted}>ana.martinez@gmail.com</T>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingTop: 2 }}>
          <Icon name="check-circle" size={18} tint={color.accent} />
          <T v="bodyStrong" c={color.accent}>Identity confirmed</T>
        </View>
      </View>
      <Section title="Account" items={[["Personal details"], ["Country", "Argentina"], ["Tax documents", "2025"]]} />
      <Section title="Notify me when" items={[["Money is ready to collect", "On"], ["A raise is about to close", "On"], ["A company pays late", "On"]]} />
      <Section title="Security" items={[["Confirm with", "Face ID"], ["Devices", "1"]]} />
      <Section title="Help" items={[["Help center"], ["How Meridian works"], ["Terms and risks"]]} />
      <Section items={[["Sign out", undefined, true, () => router.replace("/welcome")]]} />
    </Screen>
  );
}
