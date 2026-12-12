import { router, useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { Symbol } from "@/components/Icon";
import { Button, Screen, T } from "@/components/ui";
import { color, space } from "@/theme";

export default function Collected() {
  const { amount } = useLocalSearchParams<{ amount: string }>();
  return (
    <Screen back={false} scroll={false} cta={
      <>
        <Button label="Withdraw to Apple Wallet" kind="secondary" onPress={() => router.replace("/withdraw")} />
        <Button label="Done" onPress={() => router.back()} />
      </>
    }>
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: space.md }}>
        <Symbol size={104} />
        <T v="bodyL" c={color.textMuted} center>You collected</T>
        <T v="figureXL" c={color.highlight} center>${amount}</T>
        <T v="bodyL" c={color.textMuted} center>It’s in your wallet, ready to invest or withdraw.</T>
      </View>
    </Screen>
  );
}
