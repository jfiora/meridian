import { Link, router } from "expo-router";
import { Pressable, View } from "react-native";

import { PositionCard } from "@/components/cards";
import { Icon, Symbol } from "@/components/Icon";
import { Button, Card, Eyebrow, Screen, T, s } from "@/components/ui";
import { NEXT_EPOCH_IN, noteById } from "@/data/mock";
import { num, usd, useStore } from "@/data/store";
import { color, space } from "@/theme";

export default function Portfolio() {
  const { positions, claimable, claim } = useStore();
  const invested = positions.reduce((t, p) => t + p.invested, 0);
  const received = positions.reduce((t, p) => t + p.received, 0);
  const atCap = positions.reduce((t, p) => t + p.invested * (noteById(p.noteId)?.cap ?? 1), 0);
  const ready = claimable();
  const paying = positions.filter((p) => p.payouts.some((x) => !x.claimed)).length;

  return (
    <Screen back={false}>
      <View style={s.between}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Symbol size={28} />
          <T v="title">Portfolio</T>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <Icon name="bell" />
          <Link href="/profile" asChild>
            <Pressable style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: color.track, alignItems: "center", justifyContent: "center" }}>
              <T v="caption" c={color.accent}>AM</T>
            </Pressable>
          </Link>
        </View>
      </View>

      <View style={{ gap: 4 }}>
        <Eyebrow>Total invested</Eyebrow>
        <T v="figureXL">{usd(invested)}</T>
        <View style={{ flexDirection: "row", gap: space.lg, paddingTop: space.sm }}>
          {[["Received", usd(received)], ["Expected at cap", usd(atCap)], ["Notes", String(positions.length)]].map(([l, v]) => (
            <View key={l} style={{ gap: 2 }}>
              <T v="bodyS" c={color.textMuted}>{l}</T>
              <T v="bodyStrong">{v}</T>
            </View>
          ))}
        </View>
      </View>

      <Card border={ready > 0 ? color.highlight : undefined} style={{ gap: space.md }}>
        <View style={{ gap: 4 }}>
          <Eyebrow c={ready > 0 ? color.highlight : color.textMuted}>{ready > 0 ? "Ready to claim" : "Nothing to claim"}</Eyebrow>
          <View style={s.baseline}>
            <T v="figureL">{usd(ready)}</T>
            <T v="bodyStrong" c={color.textMuted}>USDCx</T>
          </View>
          <T v="bodyS" c={color.textMuted}>
            {ready > 0 ? `Revenue share paid by ${paying} ${paying === 1 ? "company" : "companies"} this epoch` : `Next payout epoch in ${NEXT_EPOCH_IN}`}
          </T>
        </View>
        {ready > 0 && <Button label={`Claim ${usd(ready)}`} onPress={() => { const got = claim(); router.push({ pathname: "/claimed", params: { amount: num(got) } }); }} />}
      </Card>

      <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
        <Icon name="info" size={16} />
        <T v="bodyS" c={color.textMuted}>Next payout epoch in {NEXT_EPOCH_IN}</T>
      </View>

      <View style={{ gap: space.sm }}>
        <View style={s.between}>
          <T v="heading">Positions</T>
          <Link href="/explore"><T v="bodyStrong" c={color.accent}>Explore</T></Link>
        </View>
        {positions.map((p) => <PositionCard key={p.noteId} position={p} />)}
      </View>
    </Screen>
  );
}
