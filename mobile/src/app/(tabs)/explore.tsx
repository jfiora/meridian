import { useState } from "react";
import { ScrollView, View } from "react-native";

import { NoteCard } from "@/components/cards";
import { InfoLine, Pill, Screen, T } from "@/components/ui";
import { MIN_TICKET, NOTES } from "@/data/mock";
import { money } from "@/data/store";
import { color, space } from "@/theme";

const FILTERS = ["Raising now", "Closing soon", "Paid back"] as const;

export default function Invest() {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("Raising now");
  const notes = NOTES.filter((n) =>
    filter === "Paid back" ? n.stage === "Repaid" : n.stage === "Funding" && (filter === "Raising now" || n.closesInDays <= 10),
  );

  return (
    <Screen back={false} largeTitle="Invest">
      <T v="bodyL" c={color.textMuted} style={{ marginTop: -space.sm }}>
        Companies raising money now. They pay you back from their monthly sales.
      </T>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs }} style={{ marginHorizontal: -space.lg }}>
        <View style={{ width: space.lg - space.xs }} />
        {FILTERS.map((f) => <Pill key={f} label={f} active={f === filter} onPress={() => setFilter(f)} />)}
        <View style={{ width: space.lg - space.xs }} />
      </ScrollView>
      <View style={{ gap: space.sm }}>
        {notes.map((n) => <NoteCard key={n.id} note={n} />)}
        {notes.length === 0 && (
          <T c={color.textMuted}>No companies here right now. Check “Raising now” for open investments.</T>
        )}
      </View>
      <InfoLine>Minimum investment {money(MIN_TICKET)}. Estimates are not guaranteed: a company can pay late or fail.</InfoLine>
    </Screen>
  );
}
