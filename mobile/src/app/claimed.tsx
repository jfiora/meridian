import { router, useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { Symbol } from "@/components/Icon";
import { Button, Screen, T } from "@/components/ui";
import { color, space } from "@/theme";

export default function Claimed() {
  const { amount } = useLocalSearchParams<{ amount: string }>();
  return (
    <Screen back={false} scroll={false} cta={<Button label="Done" onPress={() => router.back()} />}>
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: space.lg }}>
        <Symbol size={112} peak={color.highlight} />
        <T v="display" center>{amount} USDCx</T>
        <T c={color.textMuted} center>Claimed to your wallet. Your next payout comes with the next epoch.</T>
      </View>
    </Screen>
  );
}
