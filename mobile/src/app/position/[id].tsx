import { router, useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { ActivityRow, multiple, positionStatus } from "@/components/cards";
import { Icon } from "@/components/Icon";
import { Badge, Button, Card, Details, Progress, Row, Screen, SectionTitle, T, s } from "@/components/ui";
import { noteById } from "@/data/mock";
import { money, num, useStore } from "@/data/store";
import { color, space } from "@/theme";

// One investment. The star is how much has come back so far.
export default function PositionDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { positions, claimable, claim } = useStore();
  const p = positions.find((x) => x.noteId === id);
  const note = noteById(id);
  if (!p || !note) return <Screen title="Investment"><T>We couldn’t find this investment.</T></Screen>;
  const back = p.invested * note.cap;
  const ready = claimable(note.id);
  const status = positionStatus(p);
  const done = status === "Paid back";
  const progress = Math.min(1, p.received / back);
  const monthsLeft = Math.max(1, Math.round(note.months * (1 - progress)));

  const collect = () => {
    const got = claim(note.id);
    router.push({ pathname: "/claimed", params: { amount: num(got) } });
  };

  return (
    <Screen cta={ready > 0 ? <Button label={`Collect ${money(ready, true)}`} onPress={collect} /> : undefined}>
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
          <T v="bodyStrong">{done ? "Paid back in full" : "On track"}</T>
          <T v="bodyS" c={color.textMuted}>
            {done ? `${note.company} finished paying in ${note.term.replace("≈ ", "")}.` : "Every monthly payment has arrived on time. The last one was 3 days ago."}
          </T>
        </View>
      </Card>

      <View>
        <SectionTitle title="Payments" />
        {p.payouts.map((x) => (
          <ActivityRow key={x.epoch} title="Payment" detail={x.claimed ? "Collected" : "Ready to collect"} date={x.date}
            amount={x.amount} icon={x.claimed ? "check-circle" : "arrow-down"} ready={!x.claimed} />
        ))}
      </View>

      <Details title="Investment details">
        <Row label="You invested" value={money(p.invested)} />
        <Row label="Still to receive" value={money(Math.max(0, back - p.received), false)} />
        <Row label="Note" value={note.code} />
        <Row label="Your tokens" value={`${p.invested.toLocaleString("en-US")} ${note.token}`} />
        <Row label="Vault on Cardano" value={note.vault} last />
      </Details>
    </Screen>
  );
}
