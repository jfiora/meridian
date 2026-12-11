import Constants, { ExecutionEnvironment } from "expo-constants";
import * as Haptics from "expo-haptics";
import * as LocalAuthentication from "expo-local-authentication";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Platform, Pressable, View } from "react-native";

import { Icon } from "@/components/Icon";
import { Button, Card, Eyebrow, Row, Screen, T, s } from "@/components/ui";
import { noteById } from "@/data/mock";
import { num, useStore } from "@/data/store";
import { color, radius, space } from "@/theme";

// Biometric confirmation is real in a native build (expo run:ios) and skipped in
// Expo Go. The transaction itself is still simulated: the real flow builds a Buy
// tx with the off-chain library and signs with the embedded wallet.
const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
export default function Review() {
  const { id, amount: raw } = useLocalSearchParams<{ id: string; amount: string }>();
  const amount = Number(raw);
  const note = noteById(id)!;
  const { invest } = useStore();
  const [agreed, setAgreed] = useState(false);
  const [signing, setSigning] = useState(false);
  const bio = Platform.OS === "ios" ? "Face ID" : "fingerprint";

  const confirm = async () => {
    // Native build: real Face ID / fingerprint prompt. Expo Go on iOS can't show
    // Face ID, so there (or with no biometrics enrolled) the prompt is skipped.
    const canAsk = (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
    if (canAsk && !isExpoGo) {
      const res = await LocalAuthentication.authenticateAsync({ promptMessage: `Invest ${num(amount)} USDCx in ${note.company}` });
      if (!res.success) return;
    }
    setSigning(true);
    setTimeout(() => {
      invest(note.id, amount);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.dismissAll();
      router.replace({ pathname: "/invested/[id]", params: { id: note.id, amount: String(amount) } });
    }, 900);
  };

  return (
    <Screen
      title="Review"
      cta={
        <>
          {signing ? (
            <View style={{ height: 52, alignItems: "center", justifyContent: "center" }}><ActivityIndicator color={color.accent} /></View>
          ) : (
            <Button label={`Confirm with ${bio}`} disabled={!agreed} onPress={confirm} />
          )}
          <T v="caption" c={color.textMuted} center>Available to eligible investors only. Not investment advice.</T>
        </>
      }
    >
      <View style={{ gap: 4 }}>
        <Eyebrow>{note.company} · Note {note.code}</Eyebrow>
        <View style={s.baseline}>
          <T v="figureL">{num(amount)}</T>
          <T v="bodyStrong" c={color.textMuted}>USDCx</T>
        </View>
      </View>
      <Card style={{ paddingVertical: 4, gap: 0 }}>
        <Row label="You receive" value={`${note.token} note units`} />
        <Row label={`Back at cap (${note.cap.toFixed(2)}x)`} value={`${(amount * note.cap).toLocaleString("en-US")} USDCx`} />
        <Row label="Payouts" value="Every epoch, 5 days" />
        <Row label="Network fee" value="≈ 0.4 ADA" last />
      </Card>
      <Pressable onPress={() => setAgreed((a) => !a)} style={{ flexDirection: "row", gap: space.sm }}>
        <View style={{ width: 22, height: 22, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", backgroundColor: agreed ? color.accent : "transparent", borderWidth: agreed ? 0 : 1.5, borderColor: color.lineStrong }}>
          {agreed && <Icon name="check" size={16} tint={color.bg} weight={2.2} />}
        </View>
        <T style={{ flex: 1 }}>I understand that payments depend on {note.company}{note.company.endsWith("s") ? "'" : "'s"} revenue and that I can lose part or all of my capital.</T>
      </Pressable>
      <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
        <Icon name="shield" size={20} />
        <T v="bodyS" c={color.textMuted} style={{ flex: 1 }}>Signed by your Meridian wallet on this device. Your keys never leave it.</T>
      </View>
    </Screen>
  );
}
