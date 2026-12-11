import { router } from "expo-router";
import { View } from "react-native";

import { Icon, type IconName } from "@/components/Icon";
import { Steps } from "@/components/Steps";
import { Button, InfoLine, Screen, T } from "@/components/ui";
import { color, space } from "@/theme";

// KYC. Once verified, the investor's key is added to the on-chain allow-list
// (Settings propose → apply), which Buy and Transfer require.
const STEPS: [IconName, string, string][] = [
  ["user", "A photo of your ID", "Passport or national ID card"],
  ["face-id", "A quick selfie", "To match you with your ID"],
  ["briefcase", "A few questions", "Where you live and where your money comes from"],
];

export default function Verify() {
  return (
    <Screen
      header={<Steps at={2} />}
      cta={
        <>
          <Button label="Start" a11y="Start identity check" onPress={() => router.push("/wallet-ready")} />
          <Button kind="ghost" label="Look around first" onPress={() => router.replace("/explore")} />
        </>
      }
    >
      <View style={{ gap: space.sm }}>
        <T v="title">Confirm it’s you</T>
        <T v="bodyL" c={color.textMuted}>The law asks us to check who invests. It takes about 3 minutes.</T>
      </View>
      <View style={{ gap: space.md }}>
        {STEPS.map(([icon, title, detail], i) => (
          <View key={title} accessible accessibilityLabel={`Step ${i + 1}: ${title}. ${detail}`} style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
            <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: color.surface, alignItems: "center", justifyContent: "center" }}>
              <Icon name={icon} tint={color.accent} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <T v="bodyStrong" style={{ fontSize: 17 }}>{title}</T>
              <T v="bodyS" c={color.textMuted}>{detail}</T>
            </View>
          </View>
        ))}
      </View>
      <InfoLine icon="shield">Your documents are encrypted and only used to confirm who you are.</InfoLine>
    </Screen>
  );
}
