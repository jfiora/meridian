import { useState } from "react";
import { ScrollView, View } from "react-native";

import { ActivityRow, activityIcon } from "@/components/cards";
import { Pill, Screen, T } from "@/components/ui";
import type { Activity as Item } from "@/data/mock";
import { useStore } from "@/data/store";
import { color, space } from "@/theme";

const FILTERS: [string, Item["kind"][]][] = [
  ["All", ["payout", "claim", "invest", "repaid", "deposit"]],
  ["Payments", ["payout", "claim", "repaid"]],
  ["Investments", ["invest"]],
  ["Added money", ["deposit"]],
];

export default function Activity() {
  const { activity, claimable } = useStore();
  const [filter, setFilter] = useState("All");
  const kinds = FILTERS.find(([f]) => f === filter)![1];
  const items = activity.filter((a) => kinds.includes(a.kind));
  const groups = [...new Set(items.map((a) => a.group))];
  // A payment stays "ready to collect" until the investor collects it.
  const stillReady = claimable() > 0;

  return (
    <Screen back={false} largeTitle="Activity">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs }} style={{ marginHorizontal: -space.lg }}>
        <View style={{ width: space.lg - space.xs }} />
        {FILTERS.map(([f]) => <Pill key={f} label={f} active={f === filter} onPress={() => setFilter(f)} />)}
        <View style={{ width: space.lg - space.xs }} />
      </ScrollView>
      {groups.map((g) => (
        <View key={g} style={{ gap: 2 }}>
          <T v="bodyStrong" c={color.textMuted}>{g}</T>
          {items.filter((a) => a.group === g).map((a) => {
            const ready = a.kind === "payout" && stillReady;
            return (
              <ActivityRow key={a.id} title={a.title} detail={a.kind === "payout" ? (ready ? "Ready to collect" : "Collected") : a.detail}
                date={a.date} amount={a.amount} icon={activityIcon(a)} ready={ready} />
            );
          })}
        </View>
      ))}
      {items.length === 0 && (
        <T c={color.textMuted} style={{ marginTop: space.lg }}>Nothing here yet. Your payments and investments will show up here.</T>
      )}
    </Screen>
  );
}
