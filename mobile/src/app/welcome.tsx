import { router } from "expo-router";
import { View } from "react-native";

import { Icon, Symbol, type IconName } from "@/components/Icon";
import { Button, Screen, T } from "@/components/ui";
import { color, space } from "@/theme";

// Three facts a first-time investor needs, each one line.
const FACTS: [IconName, string][] = [
  ["briefcase", "Invest in real, growing companies"],
  ["calendar", "They pay you every 5 days"],
  ["face-id", "Confirm everything with Face ID"],
];

export default function Welcome() {
  return (
    <Screen
      back={false}
      scroll={false}
      cta={
        <>
          <Button label="Get started" onPress={() => router.push("/sign-in")} />
          <Button kind="ghost" label="I already have an account" onPress={() => router.replace("/portfolio")} />
        </>
      }
    >
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <Symbol size={168} />
      </View>
      <View style={{ gap: space.lg, paddingBottom: space.sm }}>
        <T v="display">Earn from real company revenue.</T>
        <View style={{ gap: space.md }}>
          {FACTS.map(([icon, text]) => (
            <View key={text} style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
              <Icon name={icon} size={22} tint={color.accent} />
              <T v="bodyL" style={{ flex: 1 }}>{text}</T>
            </View>
          ))}
        </View>
        <T v="bodyS" c={color.textMuted}>Your money is at risk: payments depend on each company’s sales.</T>
      </View>
    </Screen>
  );
}
