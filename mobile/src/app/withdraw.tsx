import { router } from "expo-router";
import { useState } from "react";
import { TextInput, View } from "react-native";

import { Button, InfoLine, Pill, Screen, T } from "@/components/ui";
import { money, problem, useStore } from "@/data/store";
import { color, mono, radius, space } from "@/theme";

// Withdraw: send dollars to another Cardano wallet (an exchange, another app).
export default function Withdraw() {
  const { withdraw, balance } = useStore();
  const [to, setTo] = useState("");
  // Until the investor picks an amount, offer everything they have (the balance may still be loading).
  const [picked, setAmount] = useState<number | null>(null);
  const amount = picked ?? Math.floor(balance);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const valid = to.trim().startsWith("addr_test1") && amount > 0 && amount <= balance;

  const send = async () => {
    setBusy(true);
    setFailed(null);
    try {
      await withdraw(to.trim(), amount);
      router.back();
    } catch (e) {
      setFailed(problem(e));
      setBusy(false);
    }
  };

  const options: [string, number][] = [["25%", 0.25], ["50%", 0.5], ["All", 1]];

  return (
    <Screen
      title="Withdraw"
      cta={
        <>
          <Button label={busy ? "Sending…" : `Withdraw ${money(amount)}`} icon="face-id" disabled={busy || !valid} onPress={send} />
          {failed && <T v="bodyS" c={color.risk} center>{failed}</T>}
        </>
      }
    >
      <View style={{ alignItems: "center", gap: space.xs, paddingTop: space.sm }}>
        <T v="figureXL" style={{ fontSize: 52, lineHeight: 58 }}>{money(amount)}</T>
        <T c={color.textMuted}>You have {money(balance, true)}</T>
      </View>
      <View style={{ flexDirection: "row", gap: space.xs }}>
        {options.map(([label, f]) => (
          <View key={label} style={{ flex: 1 }}>
            <Pill flex label={label} active={amount === Math.floor(balance * f)} onPress={() => setAmount(Math.floor(balance * f))} />
          </View>
        ))}
      </View>
      <View style={{ gap: space.xs }}>
        <T v="bodyStrong">Send to</T>
        <TextInput
          accessibilityLabel="Cardano address to send to"
          value={to}
          onChangeText={setTo}
          placeholder="addr_test1…"
          placeholderTextColor={color.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardAppearance="dark"
          style={{
            fontFamily: mono, fontSize: 15, color: color.text, backgroundColor: color.surface, minHeight: 56,
            borderRadius: radius.lg, borderWidth: 1.5, borderColor: to ? color.accent : color.line, paddingHorizontal: 16,
          }}
        />
      </View>
      <InfoLine icon="shield">Check the address. Money sent to a wrong address can’t be recovered.</InfoLine>
    </Screen>
  );
}
