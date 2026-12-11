import { useState } from "react";
import { ScrollView, View } from "react-native";

import { NoteCard } from "@/components/cards";
import { Icon } from "@/components/Icon";
import { Pill, Screen, T, s } from "@/components/ui";
import { NOTES } from "@/data/mock";
import { color, space } from "@/theme";

const FILTERS = ["Open now", "Closing soon", "Repaid"] as const;

export default function Explore() {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("Open now");
  const notes = NOTES.filter((n) =>
    filter === "Repaid" ? n.stage === "Repaid" : n.stage === "Funding" && (filter === "Open now" || n.closesInDays <= 10),
  );
  const open = NOTES.filter((n) => n.stage === "Funding");
  const left = open.reduce((t, n) => t + n.goal - n.raised, 0);

  return (
    <Screen back={false}>
      <View style={s.between}>
        <T v="title">Explore</T>
        <Icon name="filter" />
      </View>
      <View style={{ gap: space.md }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs }}>
          {FILTERS.map((f) => <Pill key={f} label={f} active={f === filter} onPress={() => setFilter(f)} />)}
        </ScrollView>
        <T v="bodyS" c={color.textMuted}>{open.length} notes open · ${Math.round(left / 1000)}K left to raise</T>
        <View style={{ gap: space.sm }}>
          {notes.map((n) => <NoteCard key={n.id} note={n} />)}
          {notes.length === 0 && <T c={color.textMuted}>No notes here yet.</T>}
        </View>
      </View>
    </Screen>
  );
}
