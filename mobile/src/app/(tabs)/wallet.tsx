import { router } from "expo-router";
import { Pressable, View } from "react-native";

import { Icon } from "@/components/Icon";
import { Button, Card, Details, InfoLine, Row, Screen, T } from "@/components/ui";
import { money, num, useStore } from "@/data/store";
import { color, space } from "@/theme";

// Wallet. The star is the money available to invest. Two actions cover what
// a new investor needs (add, withdraw); Cardano specifics sit in Details.
export default function Wallet() {
  const { balance, claimable, positions } = useStore();
  const ready = claimable();
  const invested = positions.reduce((t, p) => t + p.invested, 0);
  return (
    <Screen back={false} largeTitle="Wallet">
      <Card style={{ gap: space.md, padding: 24 }}>
        <View style={{ gap: 4 }}>
          <T v="bodyS" c={color.textMuted}>Available to invest</T>
          <T v="figureXL">{money(balance, true)}</T>
          {ready > 0 && (
            <Pressable accessibilityRole="button" onPress={() => router.push("/portfolio")} hitSlop={8}>
              <T v="bodyStrong" c={color.highlight}>+ {money(ready, true)} ready to collect</T>
            </Pressable>
          )}
        </View>
        <View style={{ flexDirection: "row", gap: space.sm }}>
          <View style={{ flex: 1 }}><Button label="Add money" /></View>
          <View style={{ flex: 1 }}><Button kind="secondary" label="Withdraw" /></View>
        </View>
      </Card>

      <View>
        <Row label="Cash" hint="Ready to invest or withdraw" value={money(balance, true)} />
        <Row label="Invested" hint={`In ${positions.length} companies`} value={money(invested, false)} last />
      </View>

      <Card style={{ flexDirection: "row", gap: space.md, alignItems: "center" }}>
        <Icon name="face-id" size={28} tint={color.accent} />
        <View style={{ flex: 1, gap: 2 }}>
          <T v="bodyStrong">Only you can move your money</T>
          <T v="bodyS" c={color.textMuted}>Every move needs your Face ID. Not even Meridian can do it for you.</T>
        </View>
      </Card>

      <Details title="On-chain details">
        <Row label="Your dollars" hint="Held as USDCx, a digital dollar" value={`${num(balance)} USDCx`} />
        <Row label="Network fee balance" hint="ADA, used to pay network fees" value="4.20 ADA" />
        <Row label="Cardano address" value="addr1q9x7…m48kfz" last />
        <View style={{ paddingTop: space.sm, gap: space.sm }}>
          <Button kind="secondary" label="Copy address" icon="copy" />
          <InfoLine>Use your address to receive USDCx from another Cardano wallet.</InfoLine>
        </View>
      </Details>
    </Screen>
  );
}
