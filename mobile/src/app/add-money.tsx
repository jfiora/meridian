import { router } from "expo-router";
import { useState } from "react";
import { Linking, View } from "react-native";

import { Icon } from "@/components/Icon";
import { Button, Card, InfoLine, Pill, Screen, T } from "@/components/ui";
import { money, num, problem, useStore } from "@/data/store";
import { color, radius, space } from "@/theme";

const AMOUNTS = [500, 1000, 5000, 10000];
const CARDANO_FAUCET = "https://docs.cardano.org/cardano-testnets/tools/faucet";

// Add money. Meridian runs on Cardano's test network for now, so this is a
// faucet: it mints free test dollars (tUSDCx) to the investor's wallet, and
// can top up the test ADA that pays network fees. At launch it becomes Apple
// Pay or a bank transfer.
export default function AddMoney() {
  const { addMoney, getTestAda, ada, user } = useStore();
  const [amount, setAmount] = useState(1000);
  const [busy, setBusy] = useState<"usd" | "ada" | null>(null);
  const [note, setNote] = useState<{ text: string; ok: boolean } | null>(null);
  const settingUp = !user?.funded && ada === 0;

  const add = async () => {
    setBusy("usd");
    setNote(null);
    try {
      await addMoney(amount);
      router.back();
    } catch (e) {
      const text = problem(e);
      if (text) setNote({ text, ok: false });
      setBusy(null);
    }
  };

  const topUp = async () => {
    setBusy("ada");
    setNote(null);
    try {
      await getTestAda();
      setNote({ text: "25 test ADA added for network fees.", ok: true });
    } catch (e) {
      setNote({ text: problem(e) ?? "Couldn’t get test ADA.", ok: false });
    }
    setBusy(null);
  };

  return (
    <Screen
      title="Add money"
      cta={
        <>
          <Button
            label={busy === "usd" ? "Adding…" : `Get ${money(amount)} in test dollars`}
            icon="face-id"
            disabled={!!busy || settingUp}
            onPress={add}
          />
          {note && <T v="bodyS" c={note.ok ? color.accent : color.risk} center>{note.text}</T>}
        </>
      }
    >
      <Card border={color.highlight} style={{ gap: space.xs }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
          <Icon name="info" size={20} tint={color.highlight} />
          <T v="bodyStrong" c={color.highlight}>You’re on the test network</T>
        </View>
        <T v="body" c={color.textMuted}>
          Meridian is in testing. The money here isn’t real: get free test dollars to try investing, collecting and withdrawing.
        </T>
      </Card>

      <View style={{ alignItems: "center", gap: space.xs }}>
        <T v="bodyL" c={color.textMuted}>How many test dollars?</T>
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

      <View style={{ gap: space.sm }}>
        <T v="heading">Network fees</T>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md }}>
          <View style={{ flex: 1, gap: 2 }}>
            <T v="bodyStrong">{`${num(ada)} test ADA`}</T>
            <T v="bodyS" c={color.textMuted}>Every move on Cardano costs a few cents of ADA.</T>
          </View>
          <View style={{ width: 132 }}>
            <Pill flex label={busy === "ada" ? "Sending…" : "Get 25 ADA"} onPress={busy ? undefined : topUp} />
          </View>
        </View>
        <Button kind="ghost" label="Open Cardano’s test faucet" icon="external" onPress={() => Linking.openURL(CARDANO_FAUCET)} />
      </View>

      <View style={{ gap: space.xs }}>
        <View
          accessibilityLabel="Apple Pay, available at launch"
          style={{
            height: 56, borderRadius: radius.full, backgroundColor: "#000", borderWidth: 1, borderColor: color.line,
            alignItems: "center", justifyContent: "center", opacity: 0.45,
          }}
        >
          <T v="button">Apple Pay</T>
        </View>
        <T v="bodyS" c={color.textMuted} center>At launch: add dollars with Apple Pay or a bank transfer.</T>
      </View>
    </Screen>
  );
}
