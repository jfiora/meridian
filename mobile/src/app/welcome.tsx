import { router } from "expo-router";
import { View } from "react-native";

import { Symbol } from "@/components/Icon";
import { Button, Eyebrow, Screen, T } from "@/components/ui";
import { color, space } from "@/theme";

export default function Welcome() {
  return (
    <Screen
      back={false}
      scroll={false}
      cta={
        <>
          <Button label="Create account" onPress={() => router.push("/sign-in")} />
          <Button kind="ghost" label="I already have an account" onPress={() => router.replace("/portfolio")} />
          <T v="caption" c={color.textMuted} center>Capital at risk. Payments depend on each company's revenue.</T>
        </>
      }
    >
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <Symbol size={220} />
      </View>
      <View style={{ gap: space.md, paddingBottom: space.xs }}>
        <Eyebrow c={color.accent}>Meridian</Eyebrow>
        <T v="display">Earn from real company revenue.</T>
        <T v="bodyL" c={color.textMuted}>
          Fund growing companies through revenue-backed notes on Cardano. Payouts every 5 days, every one recorded on-chain.
        </T>
      </View>
    </Screen>
  );
}
