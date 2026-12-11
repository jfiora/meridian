import { router, useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { ActivityRow } from "@/components/cards";
import { Icon } from "@/components/Icon";
import { Badge, Button, Card, Eyebrow, Progress, Row, Screen, T, s } from "@/components/ui";
import { noteById } from "@/data/mock";
import { num, usd, useStore } from "@/data/store";
import { color, space } from "@/theme";

export default function PositionDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { positions, claimable, claim } = useStore();
  const p = positions.find((x) => x.noteId === id);
  const note = noteById(id);
  if (!p || !note) return <Screen title="Position"><T>Position not found.</T></Screen>;
  const cap = p.invested * note.cap;
  const ready = claimable(note.id);
  const repaid = p.received >= cap;

  return (
    <Screen
      title={note.company}
      cta={ready > 0 ? <Button label={`Claim ${usd(ready)}`} onPress={() => { const got = claim(note.id); router.push({ pathname: "/claimed", params: { amount: num(got) } }); }} /> : undefined}
    >
      <View style={{ gap: space.xs }}>
        <Badge stage={repaid ? "Repaid" : "Active"} />
        <View style={s.baseline}>
          <T v="figureL">{usd(p.received, 0)}</T>
          <T c={color.textMuted}>received of {usd(cap, 0)} cap</T>
        </View>
        <Progress value={p.received / cap} />
        <View style={[s.between, { paddingTop: space.xs }]}>
          {[["Invested", usd(p.invested, 0), color.text], ["Left to cap", usd(Math.max(0, cap - p.received), 0), color.text], ["Claimable", usd(ready), ready > 0 ? color.highlight : color.text]].map(([l, v, c]) => (
            <View key={l} style={{ gap: 2 }}>
              <T v="bodyS" c={color.textMuted}>{l}</T>
              <T v="bodyStrong" c={c}>{v}</T>
            </View>
          ))}
        </View>
      </View>

      <Card style={{ flexDirection: "row", gap: space.sm, padding: space.md }}>
        <Icon name="shield" size={20} />
        <View style={{ flex: 1, gap: 2 }}>
          <T v="bodyStrong">{repaid ? "Repaid in full" : "On track · reserve covers 2 payments"}</T>
          <T v="bodyS" c={color.textMuted}>
            {repaid ? `${note.company} reached the ${note.cap.toFixed(2)}x cap.` : `${note.company} has paid every 30-day minimum on time. Last payment 3 days ago.`}
          </T>
        </View>
      </Card>

      <View>
        <View style={s.between}>
          <Eyebrow>Payouts</Eyebrow>
          <T v="bodyS" c={color.textMuted}>{p.payouts.length} shown</T>
        </View>
        {p.payouts.map((x) => (
          <ActivityRow key={x.epoch} title={x.claimed ? "Claimed" : "Ready to claim"} detail={`Epoch ${x.epoch} · ${x.date}`} amount={x.amount} icon={x.claimed ? "check" : "arrow-down"} />
        ))}
      </View>

      <View>
        <Eyebrow>On-chain</Eyebrow>
        <Row label="Position token" value={`${note.token} · ${p.invested.toLocaleString("en-US")}`} />
        <Row label="Vault" value={note.vault} last />
      </View>
    </Screen>
  );
}
