import { useState } from "react";
import { LayoutAnimation, View } from "react-native";

import { NoteCard } from "@/components/cards";
import { FadeIn } from "@/components/motion";
import { InfoLine, PillTabs, Screen, T } from "@/components/ui";
import { money, useStore } from "@/data/store";
import { color, space } from "@/theme";

const FILTERS = ["Raising now", "Closing soon", "Paid back"] as const;

export default function Invest() {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("Raising now");
  const { notes: all, error, refresh } = useStore();
  const min = Math.min(...all.filter((n) => n.open).map((n) => n.unitPrice), 100);
  // Companies open for investment on-chain first.
  const notes = [...all].sort((a, b) => Number(b.open) - Number(a.open)).filter((n) =>
    filter === "Paid back" ? n.stage === "Repaid" : n.stage === "Funding" && (filter === "Raising now" || n.closesInDays <= 10),
  );

  return (
    <Screen back={false} largeTitle="Invest" onRefresh={refresh}>
      <T v="bodyL" c={color.textMuted} style={{ marginTop: -space.sm }}>
        Companies raising money now. They pay you back from their monthly sales.
      </T>
      <PillTabs
        options={FILTERS.map((f) => ({ key: f, label: f }))}
        value={filter}
        onChange={(f) => {
          // Cards that stay move to their new place; the rest fade.
          LayoutAnimation.configureNext(LayoutAnimation.create(280, "easeInEaseOut", "opacity"));
          setFilter(f);
        }}
      />
      <View style={{ gap: space.sm }}>
        {notes.map((n, i) => <FadeIn key={n.id} delay={i * 60}><NoteCard note={n} /></FadeIn>)}
        {error && <T c={color.risk}>{error}</T>}
        {notes.length === 0 && !error && (
          <T c={color.textMuted}>No companies here right now. Check “Raising now” for open investments.</T>
        )}
      </View>
      <InfoLine>Start with {money(min)}. Estimates are not guaranteed: a company can pay late or fail.</InfoLine>
    </Screen>
  );
}
