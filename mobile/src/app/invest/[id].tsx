import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { Icon } from "@/components/Icon";
import { Button, Card, Eyebrow, Pill, Row, Screen, T, s } from "@/components/ui";
import { MIN_TICKET, noteById } from "@/data/mock";
import { num, useStore } from "@/data/store";
import { color, space } from "@/theme";

export default function InvestAmount() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { balance } = useStore();
  const note = noteById(id)!;
  const remaining = note.goal - note.raised;
  const max = Math.floor(Math.min(balance, remaining) / 1000) * 1000;
  const options: [string, number][] = [["5K", 5000], ["10K", 10000], ["25K", 25000], ["Max", max]];
  const [amount, setAmount] = useState(MIN_TICKET);
  const ok = amount >= MIN_TICKET && amount <= balance && amount <= remaining;

  return (
    <Screen
      title={`Invest in ${note.company}`}
      cta={<Button label="Review" disabled={!ok} onPress={() => router.push({ pathname: "/review/[id]", params: { id: note.id, amount: String(amount) } })} />}
    >
      <View style={{ alignItems: "center", gap: 6, paddingTop: space.md }}>
        <Eyebrow>You invest</Eyebrow>
        <View style={s.baseline}>
          <T v="figureXL">{amount.toLocaleString("en-US")}</T>
          <T v="heading" c={color.textMuted}>USDCx</T>
        </View>
        <T v="bodyS" c={amount > balance ? color.risk : color.textMuted}>Available {num(balance)} USDCx</T>
      </View>
      <View style={{ flexDirection: "row", gap: space.xs }}>
        {options.map(([label, v]) => (
          <View key={label} style={{ flex: 1 }}>
            <Pill flex label={label} active={amount === v} onPress={() => setAmount(v)} />
          </View>
        ))}
      </View>
      <Card style={{ paddingVertical: 4, gap: 0 }}>
        <Row label={`Back at cap (${note.cap.toFixed(2)}x)`} value={`${(amount * note.cap).toLocaleString("en-US")} USDCx`} />
        <Row label="Expected term" value={note.term} />
        <Row label="Your share of the note" value={`${((amount / note.goal) * 100).toFixed(1)}%`} last />
      </Card>
      <View style={{ flexDirection: "row", gap: space.xs }}>
        <Icon name="info" size={16} />
        <T v="bodyS" c={color.textMuted} style={{ flex: 1 }}>
          Minimum {MIN_TICKET.toLocaleString("en-US")} USDCx. Your USDCx stays in the note's vault until funding closes. If the raise isn't closed by its deadline, you can refund it in full.
        </T>
      </View>
    </Screen>
  );
}
