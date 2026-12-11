import { router } from "expo-router";
import { View } from "react-native";

import { Icon, Symbol } from "@/components/Icon";
import { Steps } from "@/components/Steps";
import { Button, Card, Screen, T } from "@/components/ui";
import { money, useStore } from "@/data/store";
import { color, space } from "@/theme";

// End of onboarding: celebrate, then point at the one next step.
export default function WalletReady() {
  const { notes } = useStore();
  const min = Math.min(...notes.filter((n) => n.open).map((n) => n.unitPrice), 100);
  return (
    <Screen
      back={false}
      header={<Steps at={3} />}
      scroll={false}
      cta={
        <>
          <Button label="Add money" onPress={() => { router.replace("/wallet"); router.push("/add-money"); }} />
          <Button kind="ghost" label="See companies first" onPress={() => router.replace("/explore")} />
        </>
      }
    >
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: space.lg }}>
        <Symbol size={112} peak={color.highlight} />
        <View style={{ gap: space.sm }}>
          <T v="display" center>You’re all set</T>
          <T v="bodyL" c={color.textMuted} center>Your account is ready. Only you can move your money, with Face ID.</T>
        </View>
        <Card style={{ alignSelf: "stretch", flexDirection: "row", alignItems: "center", gap: space.md }}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: color.track, alignItems: "center", justifyContent: "center" }}>
            <Icon name="plus" tint={color.accent} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <T v="bodyStrong">Next: add money</T>
            <T v="bodyS" c={color.textMuted}>You can start with {money(min)}.</T>
          </View>
        </Card>
      </View>
    </Screen>
  );
}
