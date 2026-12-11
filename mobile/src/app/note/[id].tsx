import { router, useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { Badge, Button, Card, Eyebrow, Progress, Row, Screen, T, s } from "@/components/ui";
import { MIN_TICKET, noteById } from "@/data/mock";
import { usd, useStore } from "@/data/store";
import { color, space } from "@/theme";

export default function NoteDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { positions } = useStore();
  const note = noteById(id);
  if (!note) return <Screen title="Note"><T>Note not found.</T></Screen>;
  const mine = positions.find((p) => p.noteId === note.id);
  const max = Math.max(...note.revenue.map((r) => r.value));
  const avg = Math.round(note.revenue.reduce((t, r) => t + r.value, 0) / note.revenue.length);
  const open = note.stage === "Funding";

  return (
    <Screen
      title={`Note ${note.code}`}
      cta={open && !mine ? <Button label="Invest" onPress={() => router.push(`/invest/${note.id}`)} /> : mine ? <Button kind="secondary" label="View my position" onPress={() => router.push(`/position/${note.id}`)} /> : undefined}
    >
      <View style={{ gap: space.xs }}>
        <Badge stage={note.stage} />
        <T v="display">{note.company}</T>
        <T c={color.textMuted}>{note.blurb}</T>
      </View>

      {open && (
        <Card>
          <View style={s.baseline}>
            <T v="figureL">{usd(note.raised, 0)}</T>
            <T c={color.textMuted}>of {usd(note.goal, 0)}</T>
          </View>
          <Progress value={note.raised / note.goal} tint={color.highlight} />
          <T v="bodyS" c={color.textMuted}>
            {Math.round((note.raised / note.goal) * 100)}% funded · {note.investors} investors · closes in {note.closesInDays} days
          </T>
        </Card>
      )}

      <View>
        <Eyebrow>Terms</Eyebrow>
        <Row label="Revenue share" value={`${note.share}% of monthly revenue`} />
        <Row label="Repayment cap" value={`${note.cap.toFixed(2)}x · ${usd(note.goal * note.cap, 0)}`} />
        <Row label="Expected term" value={note.term} />
        <Row label="Minimum payment" value={note.minPayment} />
        <Row label="Maturity" value={note.maturity} />
        <Row label="Minimum ticket" value={`${MIN_TICKET.toLocaleString("en-US")} USDCx`} last />
      </View>

      <View style={{ gap: space.sm }}>
        <View style={s.between}>
          <Eyebrow>Monthly revenue</Eyebrow>
          <T v="bodyStrong">avg ${avg}K</T>
        </View>
        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 10, height: 120 }}>
          {note.revenue.map((r) => (
            <View key={r.month} style={{ flex: 1, alignItems: "center", gap: 6 }}>
              <View style={{ alignSelf: "stretch", height: (r.value / max) * 96, backgroundColor: color.chart[0], borderTopLeftRadius: 4, borderTopRightRadius: 4 }} />
              <T v="caption" c={color.textMuted}>{r.month}</T>
            </View>
          ))}
        </View>
        <T v="bodyS" c={color.textMuted}>Reported by the company and reviewed by Meridian. Past revenue does not guarantee future payments.</T>
      </View>

      <Card border={color.risk} style={{ backgroundColor: "transparent" }}>
        <Eyebrow c={color.risk}>Risks</Eyebrow>
        <T>Payments follow the company's sales. If revenue falls, payments slow down; if the company fails, you can lose part or all of your capital.</T>
        <T v="bodyS" c={color.textMuted}>A reserve and half of the issue fee sit in escrow to cover missed payments. Cardano records every payment; it does not guarantee them.</T>
      </Card>

      <View>
        <Eyebrow>On-chain</Eyebrow>
        <Row label="Vault" value={note.vault} />
        <Row label="Note token" value={note.token} last />
      </View>
    </Screen>
  );
}
