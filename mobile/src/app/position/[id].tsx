import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { ActivityRow, activityIcon, multiple, positionStatus } from "@/components/cards";
import { Icon } from "@/components/Icon";
import { Badge, Button, Card, Details, Progress, Row, Screen, SectionTitle, T, s } from "@/components/ui";
import { money, num, problem, useStore } from "@/data/store";
import { color, space } from "@/theme";

// One investment. The star is how much has come back so far.
export default function PositionDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { positions, claimable, claim, note: noteOf, activity } = useStore();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const p = positions.find((x) => x.noteId === id);
  const note = noteOf(id);
  if (!p || !note) return <Screen title="Investment"><T>We couldn’t find this investment.</T></Screen>;
  const payments = activity.filter((a) => a.noteId === note.id && a.kind === "claim");
  const back = p.invested * note.cap;
  const ready = claimable(note.id);
  const status = positionStatus(p, note);
  const done = status === "Paid back";
  const progress = Math.min(1, p.received / back);
  const monthsLeft = Math.max(1, Math.round(note.months * (1 - progress)));

  const collect = async () => {
    setBusy(true);
    setFailed(null);
    try {
      const got = await claim(note.id);
      router.push({ pathname: "/claimed", params: { amount: num(got) } });
    } catch (e) {
      setFailed(problem(e));
    } finally {
      setBusy(false);
    }
  };

  const cta = ready > 0 ? (
    <>
      <Button label={busy ? "Collecting…" : `Collect ${money(ready, true)}`} icon="face-id" disabled={busy} onPress={collect} />
      {failed && <T v="bodyS" c={color.risk} center>{failed}</T>}
    </>
  ) : undefined;

  return (
    <Screen cta={cta}>
      <View style={{ gap: space.xs }}>
        <Badge status={status} />
        <T v="display">{note.company}</T>
      </View>

      <View style={{ gap: space.sm }}>
        <T c={color.textMuted}>Paid back to you</T>
        <View style={s.baseline}>
          <T v="figureXL" c={done ? color.text : color.highlight}>{money(Math.min(p.received, back), false)}</T>
          <T v="bodyL" c={color.textMuted}>of {money(back, false)}</T>
        </View>
        <Progress value={progress} label="Paid back so far" />
        <T c={color.textMuted}>
          {done ? `Done. You got back ${multiple(note)} what you invested.` : `${Math.round(progress * 100)}% done · about ${monthsLeft} ${monthsLeft === 1 ? "month" : "months"} to go`}
        </T>
      </View>

      <Card style={{ flexDirection: "row", gap: space.md, alignItems: "center" }}>
        <Icon name="check-circle" size={28} tint={color.accent} />
        <View style={{ flex: 1, gap: 2 }}>
          <T v="bodyStrong">{done ? "Paid back in full" : ready > 0 ? "Money ready to collect" : "Paying back"}</T>
          <T v="bodyS" c={color.textMuted}>
            {done ? `${note.company} finished paying.` : ready > 0 ? "Collect it now, or whenever you want." : `About ${monthsLeft} ${monthsLeft === 1 ? "month" : "months"} to go, if sales hold up.`}
          </T>
        </View>
      </Card>

      <View>
        <SectionTitle title="Payments" />
        {ready > 0 && <ActivityRow title="Payment" detail="Ready to collect" amount={ready} icon="arrow-down" ready />}
        {payments.map((a) => (
          <ActivityRow key={a.id} title="Payment" detail="Collected" date={a.date} amount={a.amount} icon={activityIcon(a)} />
        ))}
        {ready === 0 && payments.length === 0 && <T c={color.textMuted}>No payments yet. They start once the company shares its sales.</T>}
      </View>

      <Details title="Investment details">
        <Row label="You invested" value={money(p.invested)} />
        <Row label="Still to receive" value={money(Math.max(0, back - p.received), false)} />
        <Row label="Note" value={note.code} />
        <Row label="Your units" value={`${Math.round(p.invested / note.unitPrice)} × ${money(note.unitPrice)}`} last />
      </Details>
    </Screen>
  );
}
