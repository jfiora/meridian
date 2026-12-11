import { router } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { Icon } from "@/components/Icon";
import { Screen, T, tap } from "@/components/ui";
import { useStore } from "@/data/store";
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
  const { user, address, removeWallet } = useStore();
  const [sure, setSure] = useState(false);
  const name = user?.name ?? "Investor";
  const initials = name.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  const verified = user?.kyc === "verified";
  const remove = async () => {
    if (!sure) return setSure(true);
    await removeWallet();
    router.replace("/welcome");
  };
  return (
    <Screen title="Profile">
      <View style={{ alignItems: "center", gap: space.xs }}>
        <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: color.surface, alignItems: "center", justifyContent: "center" }}>
          <T v="title" c={color.accent}>{initials}</T>
        </View>
        <T v="title">{name}</T>
        {address && <T c={color.textMuted}>{address.slice(0, 12)}…{address.slice(-6)}</T>}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingTop: 2 }}>
          <Icon name={verified ? "check-circle" : "clock"} size={18} tint={verified ? color.accent : color.textMuted} />
          <T v="bodyStrong" c={verified ? color.accent : color.textMuted}>{verified ? "Identity confirmed" : "Setting up your account"}</T>
        </View>
      </View>
      <Section title="Notify me when" items={[["Money is ready to collect", "On"], ["A raise is about to close", "On"], ["A company pays late", "On"]]} />
      <Section title="Security" items={[["Confirm with", "Face ID"], ["Network", "Cardano preprod (test)"]]} />
      <Section title="Help" items={[["Help center"], ["How Meridian works"], ["Terms and risks"]]} />
      <Section items={[[sure ? "Tap again: your money stays locked without this phone’s key" : "Remove wallet from this phone", undefined, true, remove]]} />
    </Screen>
  );
}
