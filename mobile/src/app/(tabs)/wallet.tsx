import { Platform, Pressable, View } from "react-native";

import { Icon, type IconName } from "@/components/Icon";
import { Card, Eyebrow, Row, Screen, T, s } from "@/components/ui";
import { num, useStore } from "@/data/store";
import { color, space } from "@/theme";

const ACTIONS: [string, IconName][] = [["Add funds", "plus"], ["Receive", "arrow-down"], ["Send", "arrow-up"], ["Withdraw", "external"]];

export default function Wallet() {
  const { balance, claimable, positions } = useStore();
  const ready = claimable();
  const backup = Platform.OS === "ios"
    ? "Stored in this iPhone's keychain, backed up with your Apple account."
    : "Stored in this phone's keystore, backed up with your Google account.";
  return (
    <Screen back={false}>
      <T v="title">Wallet</T>
      <Card style={{ gap: 4 }}>
        <Eyebrow>Available to invest</Eyebrow>
        <View style={s.baseline}>
          <T v="figureXL">{num(balance)}</T>
          <T v="heading" c={color.textMuted}>USDCx</T>
        </View>
        {ready > 0 && <T v="bodyS" c={color.highlight}>+ {num(ready)} USDCx ready to claim</T>}
        <View style={[s.between, { paddingTop: space.md }]}>
          {ACTIONS.map(([label, icon], i) => (
            <Pressable key={label} style={{ alignItems: "center", gap: space.xs }}>
              <View style={{ width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", backgroundColor: i === 0 ? color.accent : color.track }}>
                <Icon name={icon} tint={i === 0 ? color.bg : color.textMuted} />
              </View>
              <T v="caption">{label}</T>
            </Pressable>
          ))}
        </View>
      </Card>
      <View>
        <Eyebrow>Assets</Eyebrow>
        <Row label="USDCx" value={num(balance)} />
        <Row label="ADA · for network fees" value="4.20" />
        <Row label="Note tokens" value={`${positions.length} positions`} last />
      </View>
      <Card style={{ flexDirection: "row", gap: space.sm, padding: space.md }}>
        <Icon name="shield" size={20} />
        <View style={{ flex: 1, gap: 2 }}>
          <T v="bodyStrong">Protected by a passkey</T>
          <T v="bodyS" c={color.textMuted}>{backup} Meridian can't move your funds.</T>
        </View>
      </Card>
      <View style={s.between}>
        <View style={{ gap: 2 }}>
          <T v="bodyS" c={color.textMuted}>Cardano address</T>
          <T v="bodyStrong">addr1q9x7…m48kfz</T>
        </View>
        <Icon name="copy" />
      </View>
    </Screen>
  );
}
