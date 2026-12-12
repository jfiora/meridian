import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";

import { CopyButton } from "@/components/CopyButton";
import { Icon } from "@/components/Icon";
import { useCountUp } from "@/components/motion";
import { Button, Card, Details, InfoLine, Row, Screen, T } from "@/components/ui";
import { money, num, useStore } from "@/data/store";
import { color, mono, space } from "@/theme";

// Wallet. The star is the money available to invest. Two actions cover what
// a new investor needs (add, withdraw); Cardano specifics sit in Details.
export default function Wallet() {
  const { balance, ada, address, claimable, positions, refresh } = useStore();
  const shown = useCountUp(balance);
  const ready = claimable();
  const invested = positions.reduce((t, p) => t + p.invested, 0);
  return (
    <Screen back={false} largeTitle="Wallet" onRefresh={refresh}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="You’re on the test network. Get free test dollars."
        onPress={() => router.push("/add-money")}
        style={{ flexDirection: "row", alignItems: "center", gap: space.sm, borderWidth: 1, borderColor: color.highlight, borderRadius: 16, padding: space.md }}
      >
        <Icon name="info" size={20} tint={color.highlight} />
        <View style={{ flex: 1 }}>
          <T v="bodyStrong" c={color.highlight}>Test network</T>
          <T v="bodyS" c={color.textMuted}>Money here isn’t real. Get free test dollars to try Meridian.</T>
        </View>
        <Icon name="chevron-right" size={20} tint={color.highlight} />
      </Pressable>
      <Card style={{ gap: space.md, padding: 24 }}>
        <View style={{ gap: 4 }}>
          <T v="bodyS" c={color.textMuted}>Available to invest</T>
          <T v="figureXL">{money(Math.round(shown * 100) / 100, true)}</T>
          {ready > 0 && (
            <Pressable accessibilityRole="button" onPress={() => router.push("/portfolio")} hitSlop={8}>
              <T v="bodyStrong" c={color.highlight}>+ {money(ready, true)} ready to collect</T>
            </Pressable>
          )}
        </View>
        <View style={{ flexDirection: "row", gap: space.sm }}>
          <View style={{ flex: 1 }}><Button label="Get test dollars" onPress={() => router.push("/add-money")} /></View>
          <View style={{ flex: 1 }}><Button kind="secondary" label="Withdraw" disabled={balance <= 0} onPress={() => router.push("/withdraw")} /></View>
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
        <Row label="Network fee balance" hint="Test ADA, used to pay network fees" value={`${num(ada)} ADA`} last />
        <View style={{ paddingTop: space.sm, gap: space.sm }}>
          <T v="bodyS" c={color.textMuted}>Your Cardano address (preprod test network)</T>
          <Text selectable style={{ color: color.text, fontSize: 14, lineHeight: 21, fontFamily: mono }}>{address}</Text>
          {address && <CopyButton text={address} label="Copy address" />}
          <InfoLine>Use your address to receive USDCx from another Cardano wallet.</InfoLine>
        </View>
      </Details>
    </Screen>
  );
}
