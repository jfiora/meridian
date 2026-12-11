import { router } from "expo-router";
import { Platform, Pressable, View } from "react-native";

import { Icon } from "@/components/Icon";
import { Eyebrow, Screen, T, s } from "@/components/ui";
import { color, space } from "@/theme";

type Item = [label: string, value?: string, danger?: boolean, onPress?: () => void];

function Section({ title, items }: { title?: string; items: Item[] }) {
  return (
    <View>
      {title && <Eyebrow>{title}</Eyebrow>}
      {items.map(([label, value, danger, onPress]) => (
        <Pressable key={label} onPress={onPress} style={[{ flexDirection: "row", alignItems: "center", gap: space.xs, paddingVertical: 14 }, s.hairline]}>
          <T c={danger ? color.risk : color.text} style={{ flex: 1 }}>{label}</T>
          {value && <T c={color.textMuted}>{value}</T>}
          {!danger && <Icon name="chevron-right" size={18} />}
        </Pressable>
      ))}
    </View>
  );
}

export default function Profile() {
  return (
    <Screen title="Profile">
      <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
        <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: color.track, alignItems: "center", justifyContent: "center" }}>
          <T v="heading" c={color.accent}>AM</T>
        </View>
        <View style={{ gap: 2 }}>
          <T v="heading">Ana Martínez</T>
          <T v="bodyS" c={color.textMuted}>ana.martinez@gmail.com</T>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingTop: 4 }}>
            <Icon name="check" size={14} tint={color.highlight} />
            <T v="caption" c={color.highlight}>Verified investor</T>
          </View>
        </View>
      </View>
      <Section title="Account" items={[["Identity", "Verified"], ["Country of residence", "Argentina"], ["Tax documents", "2025"]]} />
      <Section title="Notifications" items={[["Payouts ready to claim", "On"], ["Funding about to close", "On"], ["Missed payments", "On"]]} />
      <Section title="Security" items={[["Sign transactions with", Platform.OS === "ios" ? "Face ID" : "Fingerprint"], ["Passkey devices", "1"]]} />
      <Section items={[["Help center"], ["Terms and risk disclosure"], ["Sign out", undefined, true, () => router.replace("/welcome")]]} />
    </Screen>
  );
}
