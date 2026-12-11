import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Platform, Pressable, View } from "react-native";

import { months } from "@/components/cards";
import { Icon } from "@/components/Icon";
import { Button, Card, InfoLine, Row, Screen, T, tap , Loading } from "@/components/ui";
import { type Note, money, num, PAYMENT_EVERY, problem, useStore } from "@/data/store";
import { color, radius, space } from "@/theme";

// Face ID unlocks the key in the keychain (src/lib/wallet.ts), which signs the
// Buy transaction the server built. The server then sends it to Cardano.
function ReviewBody({ note }: { note: Note }) {
  const { amount: raw } = useLocalSearchParams<{ amount: string }>();
  const amount = Number(raw);
  const { invest } = useStore();
  const [agreed, setAgreed] = useState(false);
  const [signing, setSigning] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const confirm = async () => {
    setSigning(true);
    setFailed(null);
    try {
      const tx = await invest(note.id, amount);
      if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.dismissAll();
      router.replace({ pathname: "/invested/[id]", params: { id: note.id, amount: String(tx.amount), tx: tx.txHash } });
    } catch (e) {
      setFailed(problem(e));
      setSigning(false);
    }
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
          {failed && <T v="bodyS" c={color.risk} center>{failed}</T>}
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

export default function Review() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const note = useStore().note(id);
  return note ? <ReviewBody note={note} /> : <Loading />;
}
