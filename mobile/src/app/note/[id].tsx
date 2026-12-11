import { router, useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { months, multiple } from "@/components/cards";
import { Badge, Button, Card, Details, Progress, Row, Screen, SectionTitle, T, s, statusOf } from "@/components/ui";
import { money, PAYMENT_EVERY, useStore } from "@/data/store";
import { color, radius, space } from "@/theme";

// Company detail. Order: what it is → the promise in one number → the four
// terms the brand always shows together → how you get paid → sales → risk.
// Expert details (revenue share, minimums, on-chain) open on tap.
export default function NoteDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { positions, note: noteOf } = useStore();
  const note = noteOf(id);
  if (!note) return <Screen title="Company"><T>We couldn’t find this company.</T></Screen>;
  const mine = positions.find((p) => p.noteId === note.id);
  const sales = note.revenue.length > 0;
  const max = Math.max(...note.revenue.map((r) => r.value), 1);
  const avg = sales ? Math.round(note.revenue.reduce((t, r) => t + r.value, 0) / note.revenue.length) : 0;
  const first = sales ? note.revenue[0].value : 0;
  const last = sales ? note.revenue[note.revenue.length - 1].value : 0;
  const growth = first ? Math.round(((last - first) / first) * 100) : 0;
  const open = note.stage === "Funding";
  const k = (n: number) => `$${Math.round(n / 1000)}K`;

  const cta = open && !note.open
    ? <Button label="Opens soon" disabled />
    : open
    ? <Button label={mine ? "Invest more" : "Invest"} a11y={`Invest in ${note.company}`} onPress={() => router.push(`/invest/${note.id}`)} />
    : mine && note.stage !== "Funding"
      ? <Button kind="secondary" label="See my investment" onPress={() => router.push(`/position/${note.id}`)} />
      : undefined;

  return (
    <Screen cta={cta}>
      <View style={{ gap: space.xs }}>
        <Badge status={statusOf(note.stage)} />
        <T v="display">{note.company}</T>
        <T v="bodyL" c={color.textMuted}>{note.blurb}</T>
      </View>

      <Card style={{ gap: space.md, padding: 24 }}>
        <View style={{ gap: 4 }}>
          <T c={color.textMuted}>For every $1,000 you invest, you get back up to</T>
          <View style={s.baseline}>
            <T v="figureXL" c={color.highlight}>{money(1000 * note.cap)}</T>
          </View>
          <T c={color.textMuted}>in about {months(note.months)}, paid every {PAYMENT_EVERY}.</T>
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: space.md }}>
          {[
            ["You get back", multiple(note)],
            ["Est. per year", `≈ ${note.estYearly}%`],
            ["Expected time", `≈ ${months(note.months)}`],
            ["Latest by", note.maturity],
          ].map(([l, v]) => (
            <View key={l} style={{ width: "50%", gap: 2 }} accessible accessibilityLabel={`${l}: ${v}`}>
              <T v="bodyS" c={color.textMuted}>{l}</T>
              <T v="heading">{v}</T>
            </View>
          ))}
        </View>
      </Card>

      {open && (
        <View style={{ gap: space.sm }}>
          <View style={s.between}>
            <T v="bodyStrong">{k(note.raised)} of {k(note.goal)} raised</T>
            <T v="bodyStrong" c={note.closesInDays <= 5 ? color.highlight : color.textMuted}>{note.closesInDays} days left</T>
          </View>
          <Progress value={note.raised / note.goal} tint={color.highlight} label="Raised so far" />
          <T v="bodyS" c={color.textMuted}>{note.investors} people have invested. If the goal isn’t reached, everyone gets their money back.</T>
        </View>
      )}

      <View style={{ gap: space.md }}>
        <SectionTitle title="How you get paid" />
        {[
          `${note.company} shares ${note.share}% of its monthly sales with investors.`,
          `It pays every ${PAYMENT_EVERY}. You collect your part whenever you want.`,
          `Payments stop once you’ve received ${multiple(note)} what you put in.`,
        ].map((text, i) => (
          <View key={i} style={{ flexDirection: "row", gap: space.md, alignItems: "flex-start" }}>
            <View style={{ width: 28, height: 28, borderRadius: radius.full, backgroundColor: color.surface, alignItems: "center", justifyContent: "center" }}>
              <T v="bodyStrong" c={color.accent}>{i + 1}</T>
            </View>
            <T style={{ flex: 1, paddingTop: 3 }}>{text}</T>
          </View>
        ))}
      </View>

      {sales && <View style={{ gap: space.sm }}>
        <SectionTitle title="Monthly sales" />
        <View style={s.baseline}>
          <T v="heading">{`$${avg}K`}</T>
          <T c={color.textMuted}>average</T>
          {growth > 0 && <T v="bodyStrong" c={color.accent}>· up {growth}% in 6 months</T>}
        </View>
        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 10, height: 112 }} accessible accessibilityLabel={`Monthly sales from ${note.revenue[0].month} to ${note.revenue[note.revenue.length - 1].month}, average ${avg} thousand dollars`}>
          {note.revenue.map((r, i) => (
            <View key={r.month} style={{ flex: 1, alignItems: "center", gap: 6 }}>
              <View style={{ alignSelf: "stretch", height: (r.value / max) * 88, backgroundColor: i === note.revenue.length - 1 ? color.chart[0] : "rgba(157,138,213,0.45)", borderTopLeftRadius: 4, borderTopRightRadius: 4 }} />
              <T v="bodyS" c={color.textMuted}>{r.month}</T>
            </View>
          ))}
        </View>
        <T v="bodyS" c={color.textMuted}>Reported by the company and checked by Meridian. Past sales don’t guarantee future payments.</T>
      </View>}

      <Card border={color.risk} style={{ backgroundColor: "transparent", gap: space.xs }}>
        <T v="bodyStrong" c={color.risk}>What could go wrong</T>
        <T>If sales drop, payments slow down. If the company fails, you can lose part or all of your money.</T>
        <T v="bodyS" c={color.textMuted}>
          The estimate already assumes about {note.expectedLoss}% of money invested is lost. A reserve covers some missed payments.
        </T>
      </Card>

      <Details title="All terms">
        <Row label="Share of sales" value={`${note.share}% a month`} />
        <Row label="Minimum monthly payment" value={note.minPayment.replace(" every 30 days", "")} />
        <Row label="Minimum investment" value={money(note.unitPrice)} />
        <Row label="Get back (cap)" value={`${multiple(note)} · ${k(note.goal * note.cap)} in total`} />
        <Row label="Note" value={note.code} last={!note.noteId} />
        {note.noteId && <Row label="Note ID on Cardano" value={`${note.noteId.slice(0, 10)}…`} last />}
      </Details>
    </Screen>
  );
}
