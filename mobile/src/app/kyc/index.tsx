import { router } from "expo-router";
import { View } from "react-native";

import { Icon, type IconName } from "@/components/Icon";
import { Steps } from "@/components/Steps";
import { Button, InfoLine, Screen, T } from "@/components/ui";
import { color, space } from "@/theme";

// Identity check, step by step. On the test network nothing leaves the phone:
// the photos are not kept and every check passes; the screens behave as the
// real check will.
export default function KycIntro() {
  const steps: [IconName, string, string][] = [
    ["briefcase", "A photo of your ID", "Front and back of your ID card, passport or driver’s license"],
    ["face-id", "A quick face scan", "Move your head slowly so we can see it’s you"],
    ["clock", "We check it", "About 30 seconds"],
  ];
  return (
    <Screen
      back={false}
      header={<Steps at={2} />}
      cta={<Button label="Start" onPress={() => router.push("/kyc/document")} />}
    >
      <View style={{ gap: space.sm }}>
        <T v="title">Verify your identity</T>
        <T v="bodyL" c={color.textMuted}>The law asks us to know who invests. It takes about a minute.</T>
      </View>
      <View style={{ gap: space.md }}>
        {steps.map(([icon, title, detail], i) => (
          <View key={title} style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
            <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: color.surface, alignItems: "center", justifyContent: "center" }}>
              <Icon name={icon} tint={color.accent} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <T v="bodyStrong" style={{ fontSize: 17 }}>{`${i + 1}. ${title}`}</T>
              <T v="bodyS" c={color.textMuted}>{detail}</T>
            </View>
          </View>
        ))}
      </View>
      <InfoLine icon="shield">Your photos are only used for this check.</InfoLine>
    </Screen>
  );
}
