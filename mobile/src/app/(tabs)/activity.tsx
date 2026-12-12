import { useState } from "react";
import { ScrollView, View } from "react-native";

import { ActivityRow, activityIcon } from "@/components/cards";
import { Pill, Screen, T } from "@/components/ui";
import { useStore, type Activity as Item } from "@/data/store";
import { color, space } from "@/theme";

const FILTERS: [string, Item["kind"][]][] = [
  ["All", ["claim", "invest", "refund", "deposit", "withdraw"]],
  ["Payments", ["claim", "refund"]],
  ["Investments", ["invest"]],
  ["Money in and out", ["deposit", "withdraw"]],
];

export default function Activity() {
  const { activity, refresh } = useStore();
  const [filter, setFilter] = useState("All");
  const kinds = FILTERS.find(([f]) => f === filter)![1];
  const items = activity.filter((a) => kinds.includes(a.kind));
  const groups = [...new Set(items.map((a) => a.group))];

  return (
    <Screen back={false} largeTitle="Activity" onRefresh={refresh}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs }} style={{ marginHorizontal: -space.lg }}>
        <View style={{ width: space.lg - space.xs }} />
        {FILTERS.map(([f]) => <Pill key={f} label={f} active={f === filter} onPress={() => setFilter(f)} />)}
        <View style={{ width: space.lg - space.xs }} />
      </ScrollView>
      {groups.map((g) => (
        <View key={g} style={{ gap: 2 }}>
          <T v="bodyStrong" c={color.textMuted}>{g}</T>
          {items.filter((a) => a.group === g).map((a) => (
            <ActivityRow key={a.id} title={a.title} detail={a.detail} date={a.date} amount={a.amount} icon={activityIcon(a)} />
          ))}
        </View>
      ))}
      {items.length === 0 && (
        <T c={color.textMuted} style={{ marginTop: space.lg }}>Nothing here yet. Your payments and investments will show up here.</T>
      )}
    </Screen>
  );
}
