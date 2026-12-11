import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { Button, InfoLine, Pill, Screen, T } from "@/components/ui";
import { money, problem, useStore } from "@/data/store";
import { color, space } from "@/theme";

const AMOUNTS = [500, 1000, 5000, 10000];

// Add money. On the test network this mints test dollars (tUSDCx) to the
// investor's wallet; in production it is a card or bank top-up.
export default function AddMoney() {
  const { addMoney, ada, user } = useStore();
  const [amount, setAmount] = useState(1000);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const settingUp = !user?.funded && ada === 0;

  const add = async () => {
    setBusy(true);
    setFailed(null);
    try {
      await addMoney(amount);
      router.back();
    } catch (e) {
      setFailed(problem(e));
      setBusy(false);
    }
  };

  return (
    <Screen
      title="Add money"
      cta={
        <>
          <Button label={busy ? "Adding…" : `Add ${money(amount)}`} icon="face-id" disabled={busy || settingUp} onPress={add} />
          {failed && <T v="bodyS" c={color.risk} center>{failed}</T>}
        </>
      }
    >
      <View style={{ alignItems: "center", gap: space.xs, paddingTop: space.sm }}>
        <T v="bodyL" c={color.textMuted}>How much do you want to add?</T>
        <T v="figureXL" style={{ fontSize: 52, lineHeight: 58 }}>{money(amount)}</T>
      </View>
      <View style={{ flexDirection: "row", gap: space.xs }}>
        {AMOUNTS.map((v) => (
          <View key={v} style={{ flex: 1 }}>
            <Pill flex label={v >= 1000 ? `$${v / 1000}K` : `$${v}`} active={amount === v} onPress={() => setAmount(v)} />
          </View>
        ))}
      </View>
      {settingUp && <InfoLine icon="clock">We’re still setting up your account. This takes about a minute.</InfoLine>}
      <InfoLine icon="shield">Test network: these are test dollars with no real value. They work exactly like the real ones.</InfoLine>
    </Screen>
  );
}
