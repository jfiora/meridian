import { router } from "expo-router";
import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";

import { AppleWalletIcon } from "@/components/AppleWallet";
import { Icon } from "@/components/Icon";
import { Button, InfoLine, Pill, Screen, T } from "@/components/ui";
import { money, problem, useStore } from "@/data/store";
import { color, mono, radius, space } from "@/theme";

// Withdraw: to the card in Apple Wallet (the default), or to another Cardano
// wallet (an exchange, another app).
export default function Withdraw() {
  const { withdraw, balance } = useStore();
  const [dest, setDest] = useState<"wallet" | "address">("wallet");
  const [to, setTo] = useState("");
  // Until the investor picks an amount, offer everything they have (the balance may still be loading).
  const [picked, setAmount] = useState<number | null>(null);
  const amount = picked ?? Math.floor(balance);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const valid = (dest === "wallet" || to.trim().startsWith("addr_test1")) && amount > 0 && amount <= balance;

  const send = async () => {
    setBusy(true);
    setFailed(null);
    try {
      await withdraw(dest === "wallet" ? "wallet" : to.trim(), amount);
      if (dest === "wallet") router.replace({ pathname: "/withdrawn", params: { amount: String(amount) } });
      else router.back();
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
          <Button label={busy ? "Sending…" : dest === "wallet" ? `Withdraw ${money(amount)} to Wallet` : `Withdraw ${money(amount)}`} icon="face-id" disabled={busy || !valid} onPress={send} />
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
        <Dest on={dest === "wallet"} onPress={() => setDest("wallet")} icon={<AppleWalletIcon size={40} />}
          title="Apple Wallet" hint="Your debit card · usually within minutes" />
        <Dest on={dest === "address"} onPress={() => setDest("address")}
          icon={<View style={{ width: 40, height: 40, borderRadius: 9, backgroundColor: color.bg, alignItems: "center", justifyContent: "center" }}><Icon name="wallet" size={22} tint={color.accent} /></View>}
          title="Cardano wallet" hint="An exchange or another app" />
      </View>
      {dest === "address" ? (
        <>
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
          <InfoLine icon="shield">Check the address. Money sent to a wrong address can’t be recovered.</InfoLine>
        </>
      ) : (
        <InfoLine icon="info">Test network: the test dollars go back to Meridian. At launch they land on your card in Apple Wallet.</InfoLine>
      )}
    </Screen>
  );
}

function Dest({ on, onPress, icon, title, hint }: { on: boolean; onPress: () => void; icon: React.ReactNode; title: string; hint: string }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      onPress={onPress}
      style={{
        flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, borderRadius: radius.lg,
        backgroundColor: color.surface, borderWidth: 1.5, borderColor: on ? color.accent : color.line,
      }}
    >
      {icon}
      <View style={{ flex: 1, gap: 2 }}>
        <T v="bodyStrong">{title}</T>
        <T v="bodyS" c={color.textMuted}>{hint}</T>
      </View>
      <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: on ? color.accent : color.lineStrong, alignItems: "center", justifyContent: "center" }}>
        {on && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color.accent }} />}
      </View>
    </Pressable>
  );
}
