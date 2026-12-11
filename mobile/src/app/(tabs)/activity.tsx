import { useState } from "react";
import { View } from "react-native";

import { ActivityRow, activityIcon } from "@/components/cards";
import { Eyebrow, Pill, Screen, T } from "@/components/ui";
import type { Activity as Item } from "@/data/mock";
import { useStore } from "@/data/store";
import { color, radius, space } from "@/theme";

const FILTERS: [string, Item["kind"][]][] = [
  ["All", ["payout", "claim", "invest", "repaid", "deposit"]],
  ["Payouts", ["payout", "claim", "repaid"]],
  ["Invested", ["invest"]],
  ["Wallet", ["deposit"]],
];

export default function Activity() {
  const { activity } = useStore();
  const [filter, setFilter] = useState("All");
  const kinds = FILTERS.find(([f]) => f === filter)![1];
  const items = activity.filter((a) => kinds.includes(a.kind));
  const groups = [...new Set(items.map((a) => a.group))];

  return (
    <Screen back={false}>
      <T v="title">Activity</T>
      <View style={{ flexDirection: "row", backgroundColor: color.surface, borderRadius: radius.full, padding: 4 }}>
        {FILTERS.map(([f]) => (
          <View key={f} style={{ flex: 1 }}>
            <Pill flex segment label={f} active={f === filter} onPress={() => setFilter(f)} />
          </View>
        ))}
      </View>
      {groups.map((g) => (
        <View key={g}>
          <Eyebrow>{g}</Eyebrow>
          {items.filter((a) => a.group === g).map((a) => (
            <ActivityRow key={a.id} title={a.title} detail={a.detail} amount={a.amount} icon={activityIcon(a)} />
          ))}
        </View>
      ))}
      {items.length === 0 && <T c={color.textMuted} style={{ marginTop: space.lg }}>Nothing here yet.</T>}
    </Screen>
  );
}
