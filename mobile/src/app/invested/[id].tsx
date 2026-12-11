import { router, useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { Icon, Symbol } from "@/components/Icon";
import { Button, Screen, T } from "@/components/ui";
import { noteById } from "@/data/mock";
import { num } from "@/data/store";
import { color, radius, space } from "@/theme";

export default function Invested() {
  const { id, amount } = useLocalSearchParams<{ id: string; amount: string }>();
  const note = noteById(id)!;
  return (
    <Screen
      back={false}
      scroll={false}
      cta={
        <>
          <Button label="Go to portfolio" onPress={() => router.replace("/portfolio")} />
          <Button kind="ghost" label="View on Cardanoscan" />
        </>
      }
    >
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: space.lg, paddingHorizontal: space.xs }}>
        <Symbol size={120} peak={color.highlight} />
        <T v="display" center>You're in.</T>
        <T c={color.textMuted} center>
          {num(Number(amount), 0)} USDCx committed to {note.company}. Funding closes in {note.closesInDays} days; payouts start the first epoch after their first monthly payment.
        </T>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs, backgroundColor: color.surface, borderRadius: radius.full, paddingHorizontal: 16, paddingVertical: 12 }}>
          <T v="bodyStrong">Tx 9f3a…c21e</T>
          <Icon name="external" size={16} />
        </View>
      </View>
    </Screen>
  );
}
