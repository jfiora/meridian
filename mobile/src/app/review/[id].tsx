import Constants, { ExecutionEnvironment } from "expo-constants";
import * as Haptics from "expo-haptics";
import * as LocalAuthentication from "expo-local-authentication";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Platform, Pressable, View } from "react-native";

import { months } from "@/components/cards";
import { Icon } from "@/components/Icon";
import { Button, Card, InfoLine, Row, Screen, T, tap } from "@/components/ui";
import { PAYMENT_EVERY, noteById } from "@/data/mock";
import { money, num, useStore } from "@/data/store";
import { color, radius, space } from "@/theme";

// Biometric confirmation is real in a native build (expo run:ios) and skipped in
// Expo Go and on the web. The transaction itself is still simulated: the real
// flow builds a Buy tx with the off-chain library and signs with the wallet.
const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

async function faceId(prompt: string) {
  if (isExpoGo || Platform.OS === "web") return true;
  try {
    const can = (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
    if (!can) return true;
    return (await LocalAuthentication.authenticateAsync({ promptMessage: prompt })).success;
  } catch {
    return true;
  }
}

export default function Review() {
  const { id, amount: raw } = useLocalSearchParams<{ id: string; amount: string }>();
  const amount = Number(raw);
  const note = noteById(id)!;
  const { invest } = useStore();
  const [agreed, setAgreed] = useState(false);
  const [signing, setSigning] = useState(false);

  const confirm = async () => {
    if (!(await faceId(`Invest ${money(amount)} in ${note.company}`))) return;
    setSigning(true);
    setTimeout(() => {
      invest(note.id, amount);
      if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.dismissAll();
      router.replace({ pathname: "/invested/[id]", params: { id: note.id, amount: String(amount) } });
    }, 900);
  };

  return (
    <Screen
      title="Check and confirm"
      cta={
        <>
          {signing ? (
            <View style={{ height: 56, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: space.sm }}>
              <ActivityIndicator color={color.accent} />
              <T c={color.textMuted}>Confirming…</T>
            </View>
          ) : (
            <Button label="Confirm with Face ID" icon="face-id" disabled={!agreed} onPress={confirm} />
          )}
          {!agreed && !signing && <T v="bodyS" c={color.textMuted} center>Tick the box above to continue.</T>}
        </>
      }
    >
      <View style={{ gap: 4 }}>
        <T c={color.textMuted}>You’re investing in {note.company}</T>
        <T v="figureXL">{money(amount)}</T>
      </View>

      <Card style={{ paddingVertical: 4, gap: 0 }}>
        <Row label="You could get back" value={money(amount * note.cap)} valueColor={color.highlight} />
        <Row label="In about" value={months(note.months)} />
        <Row label="Payments" value={`Every ${PAYMENT_EVERY}`} />
        <Row label="Network fee" value="Less than $1" last />
      </Card>

      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: agreed }}
        onPress={() => { tap(); setAgreed((a) => !a); }}
        style={{ flexDirection: "row", gap: space.md, alignItems: "flex-start", padding: space.md, borderRadius: radius.lg, borderWidth: 1.5, borderColor: agreed ? color.accent : color.line }}
      >
        <View style={{ width: 26, height: 26, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", backgroundColor: agreed ? color.accent : "transparent", borderWidth: agreed ? 0 : 1.5, borderColor: color.lineStrong }}>
          {agreed && <Icon name="check" size={18} tint={color.bg} weight={2.4} />}
        </View>
        <T style={{ flex: 1 }}>I understand that payments depend on {note.company}{note.company.endsWith("s") ? "’" : "’s"} sales and that I could lose some or all of this money.</T>
      </Pressable>

      <InfoLine icon="shield">Paid from your wallet as {num(amount, 0)} USDCx, a digital dollar. This is not investment advice.</InfoLine>
    </Screen>
  );
}
