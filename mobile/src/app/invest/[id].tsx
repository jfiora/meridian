import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { months } from "@/components/cards";
import { Button, Card, InfoLine, Pill, Screen, T , Loading } from "@/components/ui";
import { type Note, money, PAYMENT_EVERY, useStore } from "@/data/store";
import { color, space } from "@/theme";

// Pick an amount. The star is what the investor could get back, in dollars,
// with a rough per-payment figure so "1.10x" turns into something concrete.
function InvestAmountBody({ note }: { note: Note }) {
  const { balance } = useStore();
  // Amounts go in whole units of the note: the unit price is the minimum and the step.
  const unit = note.unitPrice;
  const remaining = note.goal - note.raised;
  const max = Math.floor(Math.min(balance, remaining) / unit) * unit;
  const label = (n: number) => (n >= 1000 ? `$${n / 1000}K` : `$${n}`);
  const options: [string, number][] = [[label(unit), unit], [label(5 * unit), 5 * unit], [label(10 * unit), 10 * unit], ["Max", max]];
  const [amount, setAmount] = useState(unit);
  const short = amount > balance;
  const ok = amount >= unit && !short && amount <= remaining;
  const back = amount * note.cap;
  const payments = Math.max(1, Math.round(note.months));

  return (
    <Screen
      title={`Invest in ${note.company}`}
      cta={<Button label="Continue" disabled={!ok} onPress={() => router.push({ pathname: "/review/[id]", params: { id: note.id, amount: String(amount) } })} />}
    >
      <View style={{ alignItems: "center", gap: space.xs, paddingTop: space.sm }}>
        <T v="bodyL" c={color.textMuted}>How much do you want to invest?</T>
        <T v="figureXL" style={{ fontSize: 52, lineHeight: 58 }}>{money(amount)}</T>
        <T c={short ? color.risk : color.textMuted}>
          {short ? `You only have ${money(balance, true)} available` : `You have ${money(balance, true)} available`}
        </T>
      </View>

      <View style={{ flexDirection: "row", gap: space.xs }}>
        {options.map(([label, v]) => (
          <View key={label} style={{ flex: 1 }}>
            <Pill flex label={label} active={amount === v} onPress={() => v >= unit && setAmount(v)} />
          </View>
        ))}
      </View>

      <Card border={color.highlight} style={{ gap: 4, padding: 24 }}>
        <T c={color.textMuted}>You could get back up to</T>
        <T v="figureL" c={color.highlight}>{money(back)}</T>
        <T c={color.textMuted}>
          in about {months(note.months)}: roughly {money(back / payments, false)} every {PAYMENT_EVERY}.
        </T>
      </Card>

      <InfoLine>
        If {note.company} doesn’t close its raise in the next {note.closesInDays} days, you can get all your money back. It can close before reaching {money(note.goal)}.
      </InfoLine>
      {short && <Button kind="ghost" label="Add money" onPress={() => router.push("/add-money")} />}
    </Screen>
  );
}

export default function InvestAmount() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const note = useStore().note(id);
  return note ? <InvestAmountBody note={note} /> : <Loading />;
}
