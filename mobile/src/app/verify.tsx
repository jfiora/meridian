import { router } from "expo-router";
import { Pressable, View } from "react-native";

import { Icon } from "@/components/Icon";
import { Steps } from "@/components/Steps";
import { Button, Card, Screen, T, s } from "@/components/ui";
import { color, space } from "@/theme";

// KYC. Once verified, the investor's key is added to the on-chain allow-list
// (Settings propose → apply), which Buy and Transfer require.
const STEPS = [
  ["Government ID", "Passport or national ID card"],
  ["Selfie", "A quick photo to match your ID"],
  ["Investor profile", "Country, source of funds, experience"],
];

export default function Verify() {
  return (
    <Screen
      header={<Steps at={2} />}
      cta={
        <>
          <Button label="Start verification" onPress={() => router.push("/wallet-ready")} />
          <Button kind="ghost" label="Explore notes first" onPress={() => router.replace("/explore")} />
        </>
      }
    >
      <View style={{ gap: space.md }}>
        <T v="title">Verify your identity</T>
        <T c={color.textMuted}>Meridian notes are open to verified investors. It takes about 3 minutes.</T>
      </View>
      <Card style={{ paddingVertical: 4, paddingHorizontal: space.md, gap: 0 }}>
        {STEPS.map(([title, detail], i) => (
          <Pressable key={title} style={[{ flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 14 }, i < 2 && s.hairline]}>
            <View style={{ width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: color.lineStrong, alignItems: "center", justifyContent: "center" }}>
              <T v="bodyStrong" c={color.accent}>{i + 1}</T>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <T v="bodyStrong">{title}</T>
              <T v="bodyS" c={color.textMuted}>{detail}</T>
            </View>
            <Icon name="chevron-right" />
          </Pressable>
        ))}
      </Card>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Icon name="shield" size={20} />
        <T v="bodyS" c={color.textMuted} style={{ flex: 1 }}>
          Regulation requires us to know who invests. Your documents are encrypted and used only to verify you.
        </T>
      </View>
    </Screen>
  );
}
