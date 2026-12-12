import { useState } from "react";
import { LayoutAnimation, View } from "react-native";

import { ActivityRow, activityIcon } from "@/components/cards";
import { PillTabs, Screen, T } from "@/components/ui";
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
      <PillTabs
        options={FILTERS.map(([f]) => ({ key: f, label: f }))}
        value={filter}
        onChange={(f) => {
          LayoutAnimation.configureNext(LayoutAnimation.create(260, "easeInEaseOut", "opacity"));
          setFilter(f);
        }}
      />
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
