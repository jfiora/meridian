import { router } from "expo-router";
import { Platform, View } from "react-native";

import { Symbol } from "@/components/Icon";
import { Steps } from "@/components/Steps";
import { Button, Card, Row, Screen, T } from "@/components/ui";
import { color, space } from "@/theme";

export default function WalletReady() {
  const bio = Platform.OS === "ios" ? "Face ID" : "your fingerprint";
  return (
    <Screen
      header={<Steps at={3} />}
      scroll={false}
      cta={
        <>
          <Button label="Add USDCx" onPress={() => router.replace("/wallet")} />
          <Button kind="ghost" label="Explore notes" onPress={() => router.replace("/explore")} />
        </>
      }
    >
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: space.lg }}>
        <Symbol size={112} peak={color.highlight} />
        <View style={{ gap: space.sm }}>
          <T v="title" center>Your wallet is ready</T>
          <T c={color.textMuted} center>Secured with a passkey on this device. You'll use {bio} to sign every investment and claim.</T>
        </View>
        <Card style={{ alignSelf: "stretch", paddingVertical: 4, gap: 0 }}>
          <Row label="Address" value="addr1q9…8kfz" />
          <Row label="Network" value="Cardano" />
          <Row label="Balance" value="0.00 USDCx" last />
        </Card>
      </View>
    </Screen>
  );
}
