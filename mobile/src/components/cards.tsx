// Composite components: the investor's position, a company raising money, and
// one line of activity. Plain language per mobile/DESIGN.md.
import { router } from "expo-router";
import { useRef, type ComponentRef } from "react";
import { View } from "react-native";

import { Icon, type IconName } from "@/components/Icon";
import { useExpand } from "@/components/expand";
import { CompanyImage, PaperCard, paper, serif } from "@/components/paper";
import { PHOTOS } from "@/data/photos";
import { T, s, statusOf, type Status } from "@/components/ui";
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

/** A slanted ink stamp: the note's status, printed on the paper. */
function Stamp({ status }: { status: Status }) {
  const ink = status === "Raising" ? paper.gold : status === "Late" ? "#B4493A" : status === "Paid back" ? paper.muted : paper.green;
  return (
    <View style={{ transform: [{ rotate: "-6deg" }], borderWidth: 1.5, borderColor: ink, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2 }}
      accessibilityLabel={`Status: ${status}`}>
      <T v="caption" c={ink} style={{ letterSpacing: 1.4, fontSize: 11 }}>{status.toUpperCase()}</T>
    </View>
  );
}

const Eyebrow = ({ children }: { children: string }) => (
  <T v="caption" c={paper.muted} style={{ letterSpacing: 1.6, fontSize: 10 }}>{children}</T>
);

function Bar({ value, tint }: { value: number; tint: string }) {
  return (
    <View style={{ height: 6, borderRadius: 3, backgroundColor: paper.track, overflow: "hidden" }}>
      <View style={{ width: `${Math.min(100, Math.max(1, value * 100))}%`, height: 6, borderRadius: 3, backgroundColor: tint }} />
    </View>
  );
}

const GRADE = { A: "Lower risk", B: "Moderate risk", C: "Higher risk", D: "High risk" } as const;

/** The back of every paper card: the company behind the note. */
function CompanyBack({ note }: { note: Note }) {
  const p = note.profile;
  return (
    <View style={{ gap: space.sm, flex: 1 }}>
      <Eyebrow>THE COMPANY</Eyebrow>
      <T v="heading" c={paper.ink} style={{ fontFamily: serif, fontSize: 20 }}>{note.company}</T>
      <T v="bodyS" c={paper.ink} lines={3}>{note.blurb}</T>
      {p && (
        <>
          <T v="bodyS" c={paper.muted}>{`Since ${p.founded} · ${p.employees} people · ${p.customers}`}</T>
          <View style={{ gap: 6 }}>
            <T v="caption" c={paper.muted}>WHERE THE MONEY GOES</T>
            <View style={{ flexDirection: "row", height: 8, borderRadius: 4, overflow: "hidden", gap: 2 }}>
              {p.useOfFunds.map((f, i) => (
                <View key={f.label} style={{ flex: f.pct, backgroundColor: [paper.ink, paper.gold, paper.green, paper.muted][i % 4] }} />
              ))}
            </View>
            <T v="bodyS" c={paper.ink} lines={1}>{`${p.useOfFunds[0].pct}% ${p.useOfFunds[0].label.toLowerCase()}`}</T>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs, paddingRight: 44 }}>
            <View style={{ width: 26, height: 26, borderRadius: 7, borderWidth: 1.5, borderColor: paper.ink, alignItems: "center", justifyContent: "center" }}>
              <T v="bodyStrong" c={paper.ink}>{p.risk.grade}</T>
            </View>
            <T v="bodyS" c={paper.ink} style={{ flex: 1 }} lines={1}>{GRADE[p.risk.grade]}</T>
          </View>
          <T v="bodyS" c={paper.muted} style={{ paddingRight: 44 }} lines={2}>{`Run by ${p.team[0].name}, ${p.team[0].role}. ${p.team[0].bio}`}</T>
        </>
      )}
    </View>
  );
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
    <PaperCard
      label={`${note.company}, ${status}. Open`}
      onOpen={() => router.push(raising ? `/note/${note.id}` : `/position/${note.id}`)}
      back={<CompanyBack note={note} />}
      front={
        <View style={{ gap: space.sm }}>
          <View style={{ flexDirection: "row", gap: space.sm, alignItems: "center" }}>
            <View style={{ width: 56 }}><CompanyImage note={note} height={56} round={12} /></View>
            <View style={{ flex: 1, gap: 2 }}>
              <Eyebrow>{`YOUR NOTE · ${note.code}`}</Eyebrow>
              <T v="heading" c={paper.ink} lines={1} style={{ fontFamily: serif, fontSize: 20 }}>{note.company}</T>
            </View>
            <Stamp status={status} />
          </View>
          {raising ? (
            <>
              <T c={paper.muted}>You invested <T v="bodyStrong" c={paper.ink}>{money(position.invested)}</T></T>
              <Bar value={progress} tint={paper.gold} />
              <T v="bodyS" c={paper.muted} style={{ paddingRight: 44 }}>{`${pct}% raised · closes in ${note.closesInDays} days`}</T>
            </>
          ) : (
            <>
              <View style={s.baseline}>
                <T v="heading" c={paper.green}>{money(Math.min(position.received, back), false)}</T>
                <T c={paper.muted}>of {money(back, false)} back</T>
              </View>
              <Bar value={progress} tint={paper.green} />
              <T v="bodyS" c={paper.muted} style={{ paddingRight: 44 }}>
                {status === "Paid back" ? "Paid back in full" : `${pct}% paid back · you invested ${money(position.invested)}`}
              </T>
            </>
          )}
        </View>
      }
    />
  );
}

export function NoteCard({ note }: { note: Note }) {
  const status = statusOf(note.stage);
  const raising = status === "Raising";
  const expand = useExpand();
  const photo = useRef<ComponentRef<typeof View>>(null);
  return (
    <PaperCard
      label={`${note.company}, ${industry(note)} in ${place(note)}. ${status}. Open`}
      onOpen={() => expand(
        { id: note.id, src: PHOTOS[note.company]?.src ?? null, tint: note.profile?.tint ?? "#6F687E", letter: note.company[0] },
        photo.current,
      )}
      back={<CompanyBack note={note} />}
      front={
        <View style={{ gap: space.sm }}>
          <View ref={photo} collapsable={false}><CompanyImage note={note} height={124} /></View>
          <View style={[s.between, { alignItems: "flex-start" }]}>
            <View style={{ gap: 2, flex: 1 }}>
              <Eyebrow>{`REVENUE NOTE · ${note.code}`}</Eyebrow>
              <T v="title" c={paper.ink} style={{ fontFamily: serif, fontSize: 24, lineHeight: 30 }}>{note.company}</T>
              <T v="bodyS" c={paper.muted}>{`${industry(note)} · ${note.profile?.city ?? place(note)}`}</T>
            </View>
            <Stamp status={status} />
          </View>
          <View style={{ flexDirection: "row", gap: space.lg, borderTopWidth: 1, borderBottomWidth: 1, borderColor: paper.line, paddingVertical: space.sm }}>
            {[
              ["You get back", multiple(note), paper.gold],
              ["In about", months(note.months), paper.ink],
              ["Per year", `≈ ${note.estYearly}%`, paper.ink],
            ].map(([l, v, c]) => (
              <View key={l} style={{ gap: 2 }}>
                <T v="bodyS" c={paper.muted}>{l}</T>
                <T v="heading" c={c}>{v}</T>
              </View>
            ))}
          </View>
          {raising ? (
            <View style={{ gap: space.xs, paddingRight: 44 }}>
              <Bar value={note.raised / note.goal} tint={paper.gold} />
              <T v="bodyS" c={paper.muted}>{`${k(note.raised)} of ${k(note.goal)} raised · ${note.closesInDays} days left`}</T>
            </View>
          ) : (
            <T v="bodyS" c={paper.muted} style={{ paddingRight: 44 }}>{status === "Paid back" ? "Paid back in full" : "Paying investors every month"}</T>
          )}
        </View>
      }
    />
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
