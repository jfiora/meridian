import { router, useLocalSearchParams } from "expo-router";
import { useRef, useState, type ReactNode } from "react";
import { View } from "react-native";

import { industry, months, multiple, place } from "@/components/cards";
import { Facts, LiveRaise, PaymentHistory, PayoutSim, RiskGrade, SalesChart, Team, UseOfFunds } from "@/components/charts";
import { FadeIn, useCountUp } from "@/components/motion";
import { CompanyImage } from "@/components/paper";
import { Badge, Button, Card, Details, ExpandingButton, Row, Screen, SectionTitle, T, statusOf } from "@/components/ui";
import { PHOTOS } from "@/data/photos";
import { money, PAYMENT_EVERY, useStore } from "@/data/store";
import { color, radius, space } from "@/theme";

// Company detail. What it is → the promise in one number → the live raise →
// what your money could do → sales → where the money goes → track record →
// risk → who runs it. Expert terms open on tap.
export default function NoteDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { positions, note: noteOf, refresh } = useStore();
  const note = noteOf(id);
  const back = useCountUp(note ? 1000 * note.cap : 0, 900);
  // The invest button tucks away while the page scrolls and opens when it stops.
  const [still, setStill] = useState(true);
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrolled = () => {
    setStill(false);
    if (idle.current) clearTimeout(idle.current);
    idle.current = setTimeout(() => setStill(true), 450);
  };
  if (!note) return <Screen title="Company"><T>We couldn’t find this company.</T></Screen>;
  const p = note.profile;
  const mine = positions.find((x) => x.noteId === note.id);
  const raising = note.stage === "Funding";
  const k = (n: number) => (n < 1000 ? `$${Math.round(n)}` : `$${Math.round(n / 1000)}K`);
  // Sections are separated by a hairline and whitespace, not boxed in cards:
  // the one card on this page is the promise.
  const section = (title: string, body: ReactNode) => (
    <View style={{ gap: space.md, borderTopWidth: 1, borderTopColor: color.line, paddingTop: space.lg }}>
      <SectionTitle title={title} />
      {body}
    </View>
  );

  const invest = raising && note.open;
  const cta = raising && !note.open
    ? <Button label="Opens soon" disabled />
    : raising
    ? undefined
    : mine
      ? <Button kind="secondary" label="See my investment" onPress={() => router.push(`/position/${note.id}`)} />
      : undefined;

  return (
    <Screen
      cta={cta}
      onRefresh={refresh}
      onScroll={invest ? scrolled : undefined}
      floating={invest
        ? <ExpandingButton open={still} icon="trend-up" label={mine ? "Invest more" : `Invest from ${money(note.unitPrice)}`}
            a11y={`Invest in ${note.company}`} onPress={() => router.push(`/invest/${note.id}`)} />
        : undefined}
    >
      {/* Not faded in: when opened from a card, the photo has just grown into this spot. */}
      <View style={{ gap: 4 }}>
        <CompanyImage note={note} height={190} round={radius.xl} />
        {PHOTOS[note.company] && <T v="caption" c={color.textMuted} style={{ fontSize: 10, textAlign: "right" }}>{`Photo: ${PHOTOS[note.company].credit}`}</T>}
      </View>
      <FadeIn style={{ gap: space.md }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
          <View style={{ flex: 1, gap: 4 }}>
            <T v="display">{note.company}</T>
            <T v="bodyS" c={color.textMuted}>{`${industry(note)} · ${p?.city ?? place(note)}`}</T>
          </View>
          <Badge status={statusOf(note.stage)} />
        </View>
        <T v="bodyL" c={color.textMuted}>{note.blurb}</T>
        {p && <Facts p={p} />}
      </FadeIn>

      <FadeIn delay={80}>
        <Card style={{ gap: space.md, padding: 24 }}>
          <View style={{ gap: 4 }}>
            <T c={color.textMuted}>For every $1,000 you invest, you get back up to</T>
            <T v="figureXL" c={color.highlight}>{money(Math.round(back), false)}</T>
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
      </FadeIn>

      {raising && section("Raised so far", <LiveRaise note={note} />)}

      {raising && section("What your money could do", <PayoutSim note={note} />)}

      {section("How you get paid", (
        <View style={{ gap: space.md }}>
          {[
            `${note.company} shares ${note.share}% of its monthly sales with investors.`,
            `It pays every ${PAYMENT_EVERY}. You collect your part whenever you want.`,
            `Payments stop once you’ve received ${multiple(note)} what you put in.`,
          ].map((text, n) => (
            <View key={n} style={{ flexDirection: "row", gap: space.md, alignItems: "flex-start" }}>
              <View style={{ width: 28, height: 28, borderRadius: radius.full, backgroundColor: color.surface, alignItems: "center", justifyContent: "center" }}>
                <T v="bodyStrong" c={color.accent}>{n + 1}</T>
              </View>
              <T style={{ flex: 1, paddingTop: 3 }}>{text}</T>
            </View>
          ))}
        </View>
      ))}

      {note.revenue.length > 0 && section("Monthly sales", <SalesChart note={note} />)}

      {p && section("Where the money goes", <UseOfFunds note={note} p={p} />)}

      {p?.paid && section(note.stage === "Repaid" ? "How it paid back" : "Payments so far", <PaymentHistory note={note} p={p} />)}

      {p
        ? section("Risk", <RiskGrade note={note} p={p} />)
        : (
          <Card border={color.risk} style={{ backgroundColor: "transparent", gap: space.xs }}>
            <T v="bodyStrong" c={color.risk}>What could go wrong</T>
            <T>If sales drop, payments slow down. If the company fails, you can lose part or all of your money.</T>
          </Card>
        )}

      {p && section("Who runs it", <Team p={p} />)}

      <Details title="All terms">
        <Row label="Share of sales" value={`${note.share}% a month`} />
        <Row label="Minimum monthly payment" value={note.minPayment.replace(" every 30 days", "")} />
        <Row label="Minimum investment" value={money(note.unitPrice)} />
        <Row label="Get back (cap)" value={`${multiple(note)} · ${k(note.goal * note.cap)} in total`} />
        {p && <Row label="Website" value={p.website} />}
        <Row label="Note" value={note.code} last={!note.noteId} />
        {note.noteId && <Row label="Note ID on Cardano" value={`${note.noteId.slice(0, 10)}…`} last />}
      </Details>
    </Screen>
  );
}
