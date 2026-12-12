// Composite components: the investor's position, a company raising money, and
// one line of activity. Plain language per mobile/DESIGN.md.
import { Link } from "expo-router";
import { View } from "react-native";

import { Logo } from "@/components/charts";
import { Icon, type IconName } from "@/components/Icon";
import { PressScale } from "@/components/motion";
import { Badge, Card, Progress, T, s, statusOf, type Status } from "@/components/ui";
import { money, useStore, type Activity, type Note, type Position } from "@/data/store";
import { color, space } from "@/theme";

const k = (n: number) => (n < 1000 ? `$${Math.round(n)}` : `$${Math.round(n / 1000)}K`);
export const place = (note: Note) => note.sector.split(" · ")[1] ?? "";
export const industry = (note: Note) => note.sector.split(" · ")[0];
export const multiple = (note: Note) => `${note.cap.toFixed(2)}x`;
export const months = (n: number) => `${n % 1 ? n : n.toFixed(0)} months`;

export function positionStatus(position: Position, note: Note): Status {
  if (note.stage === "Funding") return "Raising";
  return position.received >= position.invested * note.cap ? "Paid back" : "Paying back";
}

export function PositionCard({ position }: { position: Position }) {
  const note = useStore().note(position.noteId);
  if (!note) return null;
  const back = position.invested * note.cap;
  const status = positionStatus(position, note);
  const raising = status === "Raising";
  const progress = raising ? note.raised / note.goal : position.received / back;
  const pct = Math.round(progress * 100);
  return (
    <Link href={raising ? `/note/${note.id}` : `/position/${note.id}`} asChild>
      <PressScale accessibilityRole="button" accessibilityLabel={`${note.company}, ${status}. Open`}>
        <Card style={{ padding: space.md, gap: space.sm }}>
          <View style={s.between}>
            {note.profile && <Logo name={note.company} tint={note.profile.tint} size={36} />}
            <T v="heading" style={{ flex: 1 }} lines={1}>{note.company}</T>
            <Badge status={status} />
          </View>
          {raising ? (
            <>
              <T c={color.textMuted}>You invested <T v="bodyStrong">{money(position.invested)}</T></T>
              <Progress value={progress} tint={color.highlight} label="Raised so far" />
              <T v="bodyS" c={color.textMuted}>{pct}% raised · closes in {note.closesInDays} days</T>
            </>
          ) : (
            <>
              <View style={s.baseline}>
                <T v="heading" c={status === "Paid back" ? color.text : color.highlight}>{money(Math.min(position.received, back), false)}</T>
                <T c={color.textMuted}>of {money(back, false)} back</T>
              </View>
              <Progress value={progress} label="Paid back so far" />
              <T v="bodyS" c={color.textMuted}>
                {status === "Paid back" ? "Paid back in full" : `${pct}% paid back · you invested ${money(position.invested)}`}
              </T>
            </>
          )}
        </Card>
      </PressScale>
    </Link>
  );
}

export function NoteCard({ note }: { note: Note }) {
  const status = statusOf(note.stage);
  const raising = status === "Raising";
  return (
    <Link href={`/note/${note.id}`} asChild>
      <PressScale accessibilityRole="button" accessibilityLabel={`${note.company}, ${industry(note)} in ${place(note)}. ${status}. Open`}>
        <Card style={{ padding: 20, gap: space.md }}>
          <View style={[s.between, { alignItems: "flex-start" }]}>
            {note.profile && <Logo name={note.company} tint={note.profile.tint} size={44} />}
            <View style={{ gap: 2, flex: 1 }}>
              <T v="heading">{note.company}</T>
              <T v="bodyS" c={color.textMuted}>{industry(note)} · {place(note)}</T>
            </View>
            <Badge status={status} />
          </View>
          <View style={{ flexDirection: "row", gap: space.lg }}>
            <View style={{ gap: 2 }}>
              <T v="bodyS" c={color.textMuted}>You get back</T>
              <T v="heading" c={color.highlight}>{multiple(note)}</T>
            </View>
            <View style={{ gap: 2 }}>
              <T v="bodyS" c={color.textMuted}>In about</T>
              <T v="heading">{months(note.months)}</T>
            </View>
            <View style={{ gap: 2 }}>
              <T v="bodyS" c={color.textMuted}>Est. per year</T>
              <T v="heading">≈ {note.estYearly}%</T>
            </View>
          </View>
          {raising && (
            <View style={{ gap: space.xs }}>
              <Progress value={note.raised / note.goal} tint={color.highlight} label="Raised so far" />
              <View style={s.between}>
                <T v="bodyS" c={color.textMuted}>{k(note.raised)} of {k(note.goal)} raised</T>
                <T v="bodyS" c={note.closesInDays <= 5 ? color.highlight : color.textMuted}>{note.closesInDays} days left</T>
              </View>
            </View>
          )}
        </Card>
      </PressScale>
    </Link>
  );
}

const ACTIVITY_ICON: Record<Activity["kind"], IconName> = {
  claim: "arrow-down", invest: "briefcase", refund: "check", deposit: "plus", withdraw: "arrow-up",
};

export function ActivityRow({ title, detail, date, amount, icon, ready }: {
  title: string; detail: string; date?: string; amount: number; icon: IconName; ready?: boolean;
}) {
  return (
    <View accessible accessibilityLabel={`${title}. ${detail}. ${amount >= 0 ? "Plus" : "Minus"} ${money(Math.abs(amount))}${date ? `, ${date}` : ""}`}
      style={{ flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 12, minHeight: 64 }}>
      <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: ready ? "rgba(227,160,74,0.16)" : color.surface, alignItems: "center", justifyContent: "center" }}>
        <Icon name={icon} size={20} tint={ready ? color.highlight : color.textMuted} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <T v="bodyStrong">{title}</T>
        <T v="bodyS" c={ready ? color.highlight : color.textMuted}>{detail}{date ? ` · ${date}` : ""}</T>
      </View>
      <T v="bodyStrong" c={amount >= 0 ? color.text : color.textMuted}>{amount >= 0 ? "+" : "−"}{money(Math.abs(amount))}</T>
    </View>
  );
}

export const activityIcon = (a: Activity) => ACTIVITY_ICON[a.kind];
