// Composite components from Figma: Position card, Note card, Activity row.
import { Link } from "expo-router";
import { Pressable, View } from "react-native";

import { Icon, type IconName } from "@/components/Icon";
import { Badge, Card, Progress, T, s } from "@/components/ui";
import { noteById, type Activity, type Note, type Position } from "@/data/mock";
import { num, usd } from "@/data/store";
import { color, space } from "@/theme";

export function PositionCard({ position }: { position: Position }) {
  const note = noteById(position.noteId)!;
  const cap = position.invested * note.cap;
  const funding = note.stage === "Funding";
  const stage = position.received >= cap ? "Repaid" : funding ? "Funding" : "Active";
  const progress = funding ? note.raised / note.goal : position.received / cap;
  return (
    <Link href={funding ? `/note/${note.id}` : `/position/${note.id}`} asChild>
      <Pressable>
        <Card style={{ padding: space.md }}>
          <View style={s.between}>
            <View style={{ gap: 2, flex: 1 }}>
              <T v="bodyStrong">{note.company}</T>
              <T v="bodyS" c={color.textMuted}>
                Note {note.code} · {stage === "Repaid" ? `repaid in ${note.term}` : `${note.share}% revenue share`}
              </T>
            </View>
            <Badge stage={stage} />
          </View>
          <Progress value={progress} tint={funding ? color.highlight : color.accent} />
          <View style={s.between}>
            <T v="bodyS">{funding ? `${usd(position.invested, 0)} committed` : `${usd(position.received, 0)} of ${usd(cap, 0)} cap`}</T>
            <T v="bodyS" c={color.textMuted}>
              {funding ? `${Math.round(progress * 100)}% funded` : stage === "Repaid" ? "1.10x reached" : `${Math.round(progress * 100)}% to ${note.cap.toFixed(2)}x`}
            </T>
          </View>
        </Card>
      </Pressable>
    </Link>
  );
}

export function NoteCard({ note }: { note: Note }) {
  const k = (n: number) => `$${Math.round(n / 1000)}K`;
  return (
    <Link href={`/note/${note.id}`} asChild>
      <Pressable>
        <Card style={{ padding: 18, gap: 14 }}>
          <View style={[s.between, { alignItems: "flex-start" }]}>
            <View style={{ gap: 2, flex: 1 }}>
              <T v="heading">{note.company}</T>
              <T v="bodyS" c={color.textMuted}>{note.sector}</T>
            </View>
            <Badge stage={note.stage} />
          </View>
          <View style={s.between}>
            {[["Revenue share", `${note.share}%`], ["Cap", `${note.cap.toFixed(2)}x`], ["Expected term", note.term.replace("months", "mo")]].map(([l, v]) => (
              <View key={l} style={{ gap: 2 }}>
                <T v="caption" c={color.textMuted}>{l}</T>
                <T v="bodyStrong">{v}</T>
              </View>
            ))}
          </View>
          <Progress value={note.raised / note.goal} tint={color.highlight} />
          <T v="bodyS" c={color.textMuted}>{k(note.raised)} of {k(note.goal)} · closes in {note.closesInDays} days</T>
        </Card>
      </Pressable>
    </Link>
  );
}

const ACTIVITY_ICON: Record<Activity["kind"], IconName> = {
  payout: "arrow-down", claim: "check", invest: "coins", repaid: "check", deposit: "plus",
};

export function ActivityRow({ title, detail, amount, icon }: { title: string; detail: string; amount: number; icon: IconName }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 12 }}>
      <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: color.surface, alignItems: "center", justifyContent: "center" }}>
        <Icon name={icon} size={20} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <T v="bodyStrong">{title}</T>
        <T v="bodyS" c={color.textMuted}>{detail}</T>
      </View>
      <View style={{ alignItems: "flex-end", gap: 2 }}>
        <T v="bodyStrong">{amount >= 0 ? "+" : "−"}{num(Math.abs(amount))}</T>
        <T v="bodyS" c={color.textMuted}>USDCx</T>
      </View>
    </View>
  );
}

export const activityIcon = (a: Activity) => ACTIVITY_ICON[a.kind];
