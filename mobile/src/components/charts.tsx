// The company page's visuals: sales, a payout simulator, use of funds, payment
// history, the risk grade, the team and the live raise. Charts are drawn with
// views and SVG, and grow in when they appear.
import { useState } from "react";
import { Pressable, View } from "react-native";
import Svg, { Circle, G } from "react-native-svg";

import { Icon } from "@/components/Icon";
import { FadeIn, Pulse, useCountUp } from "@/components/motion";
import { Pill, T, s, tap } from "@/components/ui";
import type { Note, Profile } from "@/lib/api";
import { money } from "@/data/store";
import { color, radius, space } from "@/theme";

const ease = (k: number) => Math.max(0, Math.min(1, k));
const initials = (name: string) => name.replace(/^(Dr|Dra)\.\s*/, "").split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();

/** A company's initials on its colour: stands in for a logo. */
export function Logo({ name, tint, size = 56 }: { name: string; tint: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.28, backgroundColor: tint, alignItems: "center", justifyContent: "center" }}>
      <T v="heading" c="#141318" style={{ fontSize: size * 0.36, lineHeight: size * 0.44 }}>{initials(name)}</T>
    </View>
  );
}

/** Facts in a row of chips. */
export function Facts({ p }: { p: Profile }) {
  const facts = [`Since ${p.founded}`, `${p.employees} people`, p.customers];
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.xs }}>
      {facts.map((f) => (
        <View key={f} style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.full, backgroundColor: color.surface }}>
          <T v="bodyS" c={color.text}>{f}</T>
        </View>
      ))}
    </View>
  );
}

// ------------------------------------------------------------------ sales

/** 12 months of sales; tap a month to read it. */
export function SalesChart({ note }: { note: Note }) {
  const r = note.revenue;
  const [at, setAt] = useState(r.length - 1);
  const k = useCountUp(1, 900);
  const max = Math.max(...r.map((x) => x.value), 1);
  // Bars start a little below the lowest month, so month-to-month changes show.
  const base = Math.min(...r.map((x) => x.value)) * 0.6;
  const yearAgo = r[0]?.value ?? 0;
  const latest = r[r.length - 1]?.value ?? 0;
  const growth = yearAgo ? Math.round(((latest - yearAgo) / yearAgo) * 100) : 0;
  const toInvestors = (latest * note.share) / 100;
  const sel = r[at];
  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: "row", gap: space.lg }}>
        <View style={{ gap: 2 }}>
          <T v="bodyS" c={color.textMuted}>{sel?.month === r[r.length - 1]?.month ? "Last month" : sel?.month}</T>
          <T v="heading">{`$${sel?.value ?? 0}K`}</T>
        </View>
        {growth !== 0 && (
          <View style={{ gap: 2 }}>
            <T v="bodyS" c={color.textMuted}>In a year</T>
            <T v="heading" c={growth > 0 ? color.scan : color.risk}>{`${growth > 0 ? "▲" : "▼"} ${Math.abs(growth)}%`}</T>
          </View>
        )}
        <View style={{ gap: 2 }}>
          <T v="bodyS" c={color.textMuted}>To investors</T>
          <T v="heading" c={color.highlight}>{`$${Math.round(toInvestors)}K/mo`}</T>
        </View>
      </View>
      <View
        style={{ flexDirection: "row", alignItems: "flex-end", gap: 5, height: 120 }}
        accessible
        accessibilityLabel={`Monthly sales over the last year, from ${yearAgo} to ${latest} thousand dollars`}
      >
        {r.map((m, i) => {
          const grow = ease(k * 1.6 - i * 0.05);
          const on = i === at;
          return (
            <Pressable key={m.month} hitSlop={4} style={{ flex: 1, alignItems: "center", gap: 6, height: "100%", justifyContent: "flex-end" }}
              onPress={() => { tap(); setAt(i); }}>
              <View style={{
                alignSelf: "stretch", height: Math.max(2, ((m.value - base) / (max - base || 1)) * 92 * grow),
                backgroundColor: on ? color.chart[0] : "rgba(157,138,213,0.38)", borderRadius: 4,
              }} />
              <T v="caption" c={on ? color.text : color.textMuted} style={{ fontSize: 10 }}>{m.month[0]}</T>
            </Pressable>
          );
        })}
      </View>
      <T v="bodyS" c={color.textMuted}>
        {`${note.share}% of each month’s sales goes to investors. Reported by the company and checked by Meridian.`}
      </T>
    </View>
  );
}

// -------------------------------------------------------------- simulator

const SCENARIOS = [
  { key: "drop", label: "Sales drop", g: -0.04 },
  { key: "steady", label: "Steady", g: 0 },
  { key: "grow", label: "Sales grow", g: 0.03 },
] as const;
const AMOUNTS = [500, 1000, 5000, 10000];

/** What an amount could pay back, month by month, in three sales scenarios. */
export function PayoutSim({ note }: { note: Note }) {
  const [amount, setAmount] = useState(1000);
  const [sc, setSc] = useState<(typeof SCENARIOS)[number]["key"]>("steady");
  const g = SCENARIOS.find((x) => x.key === sc)!.g;
  const cap = amount * note.cap;
  const first = cap / note.months; // the stated term, at today's sales
  const latestBy = parseInt(note.maturity, 10) || 18;

  const bars: number[] = [];
  let total = 0;
  for (let m = 0; total < cap && m < latestBy; m++) {
    total = Math.min(cap, total + first * Math.pow(1 + g, m));
    bars.push(total);
  }
  const reached = total >= cap - 0.01;
  const monthsTo = bars.length;

  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: "row", gap: space.xs }}>
        {AMOUNTS.map((v) => (
          <View key={v} style={{ flex: 1 }}>
            <Pill flex label={v >= 1000 ? `$${v / 1000}K` : `$${v}`} active={v === amount} onPress={() => setAmount(v)} />
          </View>
        ))}
      </View>
      <View style={{ flexDirection: "row", backgroundColor: color.surface, borderRadius: radius.full, padding: 4 }}>
        {SCENARIOS.map((x) => (
          <Pressable key={x.key} accessibilityRole="button" accessibilityState={{ selected: x.key === sc }}
            onPress={() => { tap(); setSc(x.key); }}
            style={{ flex: 1, minHeight: 36, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: x.key === sc ? color.accent : "transparent" }}>
            <T v="bodyStrong" c={x.key === sc ? color.accentInk : color.textMuted} style={{ fontSize: 13 }}>{x.label}</T>
          </Pressable>
        ))}
      </View>
      <SimBars key={`${amount}-${sc}`} bars={bars} cap={cap} />
      <View style={s.between}>
        <View style={{ gap: 2 }}>
          <T v="bodyS" c={color.textMuted}>You get back</T>
          <T v="heading" c={color.highlight}>{money(cap, false)}</T>
        </View>
        <View style={{ gap: 2, alignItems: "flex-end" }}>
          <T v="bodyS" c={color.textMuted}>In about</T>
          <T v="heading">{`${monthsTo} months`}</T>
        </View>
      </View>
      <T v="bodyS" c={color.textMuted}>
        {reached
          ? `About ${money(first, false)} a month at first. If sales ${g < 0 ? "fall" : g > 0 ? "rise" : "hold"}, payments ${g < 0 ? "shrink and it takes longer" : g > 0 ? "grow and it’s faster" : "stay about the same"}.`
          : `At this pace it isn’t paid back by month ${latestBy}: the company must pay the rest then. If it can’t, you could lose part of your money.`}
      </T>
    </View>
  );
}

function SimBars({ bars, cap }: { bars: number[]; cap: number }) {
  const k = useCountUp(1, 800);
  return (
    <View style={{ height: 110 }}>
      <View style={{ position: "absolute", left: 0, right: 0, top: 4, borderTopWidth: 1, borderStyle: "dashed", borderColor: color.highlight, opacity: 0.6 }} />
      <View style={{ flex: 1, flexDirection: "row", alignItems: "flex-end", gap: 3, paddingTop: 4 }}>
        {bars.map((b, i) => (
          <View key={i} style={{
            flex: 1, height: Math.max(2, (b / cap) * 100 * ease(k * 1.5 - i * 0.03)), borderRadius: 3,
            backgroundColor: i === bars.length - 1 && b >= cap - 0.01 ? color.highlight : "rgba(227,160,74,0.45)",
          }} />
        ))}
      </View>
    </View>
  );
}

// ---------------------------------------------------------- use of funds

const FUND_TINTS = [color.chart[0], color.chart[1], color.chart[2], color.chart[3]];

export function UseOfFunds({ note, p }: { note: Note; p: Profile }) {
  const k = useCountUp(1, 1000);
  const size = 132;
  const sw = 18;
  const r = (size - sw) / 2;
  const c = 2 * Math.PI * r;
  // Where each slice starts along the ring.
  const starts = p.useOfFunds.map((_, i) => p.useOfFunds.slice(0, i).reduce((t, f) => t + (f.pct / 100) * c * k, 0));
  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.lg }}>
        <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
          <Svg width={size} height={size} style={{ position: "absolute" }}>
            <G transform={`rotate(-90 ${size / 2} ${size / 2})`}>
              <Circle cx={size / 2} cy={size / 2} r={r} stroke={color.track} strokeWidth={sw} fill="none" />
              {p.useOfFunds.map((f, i) => {
                const len = (f.pct / 100) * c * k;
                return (
                  <Circle key={f.label} cx={size / 2} cy={size / 2} r={r} stroke={FUND_TINTS[i % 4]} strokeWidth={sw} fill="none"
                    strokeDasharray={`${Math.max(0, len - 3)} ${c}`} strokeDashoffset={-starts[i]} />
                );
              })}
            </G>
          </Svg>
          <T v="heading">{`$${Math.round(note.goal / 1000)}K`}</T>
        </View>
        <View style={{ flex: 1, gap: space.sm }}>
          {p.useOfFunds.map((f, i) => (
            <View key={f.label} style={{ flexDirection: "row", gap: space.xs, alignItems: "flex-start" }}>
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: FUND_TINTS[i % 4], marginTop: 5 }} />
              <View style={{ flex: 1 }}>
                <T v="bodyStrong">{`${f.pct}%`}</T>
                <T v="bodyS" c={color.textMuted}>{f.label}</T>
              </View>
            </View>
          ))}
        </View>
      </View>
      <View style={{ gap: space.xs }}>
        <T v="bodyStrong">What they expect to achieve</T>
        {p.milestones.map((m) => (
          <View key={m} style={{ flexDirection: "row", gap: space.xs, alignItems: "flex-start" }}>
            <Icon name="check" size={18} tint={color.scan} weight={2} />
            <T style={{ flex: 1 }} c={color.text}>{m}</T>
          </View>
        ))}
      </View>
    </View>
  );
}

// -------------------------------------------------------- payment history

export function PaymentHistory({ note, p }: { note: Note; p: Profile }) {
  if (!p.paid) return null;
  const total = note.stage === "Repaid" ? p.paid.months : Math.max(p.paid.months, Math.ceil(note.months));
  const late = p.paid.late.length;
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {Array.from({ length: total }, (_, i) => {
          const paid = i < p.paid!.months;
          const wasLate = p.paid!.late.includes(i);
          return (
            <FadeIn key={i} delay={i * 40}>
              <View style={{
                width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center",
                backgroundColor: paid ? (wasLate ? "rgba(227,160,74,0.18)" : "rgba(95,211,154,0.16)") : "transparent",
                borderWidth: paid ? 0 : 1.5, borderColor: color.line,
              }}>
                {paid
                  ? <Icon name={wasLate ? "clock" : "check"} size={16} tint={wasLate ? color.highlight : color.scan} weight={2.2} />
                  : <T v="caption" c={color.textMuted} style={{ fontSize: 10 }}>{i + 1}</T>}
              </View>
            </FadeIn>
          );
        })}
      </View>
      <T v="bodyS" c={color.textMuted}>
        {note.stage === "Repaid"
          ? `Paid back in full in ${p.paid.months} monthly payments${late ? `, ${late} late` : ", all on time"}.`
          : `${p.paid.months} monthly payments made${late ? `, ${late} a few days late` : ", all on time"}.`}
      </T>
    </View>
  );
}

// ------------------------------------------------------------------ risk

const GRADE_TINT = { A: color.scan, B: color.accent, C: color.highlight, D: color.risk } as const;
const GRADE_TEXT = { A: "Lower risk", B: "Moderate risk", C: "Higher risk", D: "High risk" } as const;

export function RiskGrade({ note, p }: { note: Note; p: Profile }) {
  const g = p.risk.grade;
  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
        <View style={{ width: 64, height: 64, borderRadius: 18, borderWidth: 2, borderColor: GRADE_TINT[g], alignItems: "center", justifyContent: "center" }}>
          <T v="display" c={GRADE_TINT[g]}>{g}</T>
        </View>
        <View style={{ flex: 1, gap: 6 }}>
          <T v="heading">{GRADE_TEXT[g]}</T>
          <View style={{ flexDirection: "row", gap: 4 }} accessibilityLabel={`Risk grade ${g}, on a scale from A (lower) to D (high)`}>
            {(["A", "B", "C", "D"] as const).map((x) => (
              <View key={x} style={{ flex: 1, gap: 4, alignItems: "center" }}>
                <View style={{ alignSelf: "stretch", height: 6, borderRadius: 3, backgroundColor: x === g ? GRADE_TINT[x] : color.track }} />
                <T v="caption" c={x === g ? color.text : color.textMuted} style={{ fontSize: 10 }}>{x}</T>
              </View>
            ))}
          </View>
        </View>
      </View>
      {p.risk.reasons.map((r) => (
        <View key={r} style={{ flexDirection: "row", gap: space.xs, alignItems: "flex-start" }}>
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color.textMuted, marginTop: 8 }} />
          <T style={{ flex: 1 }}>{r}</T>
        </View>
      ))}
      <View style={{ gap: space.xs, padding: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: color.risk }}>
        <T v="bodyStrong" c={color.risk}>What could go wrong</T>
        <T>If sales drop, payments slow down. If the company fails, you can lose part or all of your money.</T>
        <T v="bodyS" c={color.textMuted}>
          {`The estimate already assumes about ${note.expectedLoss}% of money invested is lost. 5% of the money raised is kept as a reserve to cover missed payments.`}
        </T>
      </View>
    </View>
  );
}

// ------------------------------------------------------------------ team

export function Team({ p }: { p: Profile }) {
  return (
    <View style={{ gap: space.md }}>
      {p.team.map((m) => (
        <View key={m.name} style={{ flexDirection: "row", gap: space.md, alignItems: "flex-start" }}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: color.surface, borderWidth: 1.5, borderColor: p.tint, alignItems: "center", justifyContent: "center" }}>
            <T v="bodyStrong" c={p.tint}>{initials(m.name)}</T>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <T v="bodyStrong">{m.name} <T c={color.textMuted}>{`· ${m.role}`}</T></T>
            <T v="bodyS" c={color.textMuted}>{m.bio}</T>
          </View>
        </View>
      ))}
    </View>
  );
}

// ------------------------------------------------------------- live raise

const ago = (at: number) => {
  const m = Math.max(1, Math.round((Date.now() - at) / 60_000));
  return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

export function LiveRaise({ note }: { note: Note }) {
  const raised = useCountUp(note.raised, 1000);
  const pct = note.goal ? Math.round((note.raised / note.goal) * 100) : 0;
  const k = (n: number) => (n < 1000 ? `$${Math.round(n)}` : `$${Math.round(n / 1000)}K`);
  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
        <Pulse color={color.scan} />
        <T v="caption" c={color.scan} style={{ letterSpacing: 1 }}>LIVE ON CARDANO</T>
      </View>
      <View style={s.baseline}>
        <T v="figureL" c={color.highlight}>{money(raised, false)}</T>
        <T c={color.textMuted}>{`of ${k(note.goal)} · ${pct}%`}</T>
      </View>
      <View style={{ flexDirection: "row", gap: space.lg }}>
        <View style={{ gap: 2 }}>
          <T v="bodyS" c={color.textMuted}>Investors</T>
          <T v="heading">{note.investors}</T>
        </View>
        <View style={{ gap: 2 }}>
          <T v="bodyS" c={color.textMuted}>Closes in</T>
          <T v="heading" c={note.closesInDays <= 5 ? color.highlight : color.text}>{`${note.closesInDays} days`}</T>
        </View>
        <View style={{ gap: 2 }}>
          <T v="bodyS" c={color.textMuted}>Left to raise</T>
          <T v="heading">{k(Math.max(0, note.goal - note.raised))}</T>
        </View>
      </View>
      {note.recent.length > 0 ? (
        <View style={{ gap: space.sm }}>
          <T v="bodyStrong">Latest investments</T>
          {note.recent.map((r, i) => (
            <FadeIn key={`${r.at}-${i}`} delay={i * 80}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
                <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: color.surface, alignItems: "center", justifyContent: "center" }}>
                  <T v="caption" c={color.accent}>{initials(r.name)}</T>
                </View>
                <T style={{ flex: 1 }}>{r.name} <T c={color.textMuted}>invested</T> {money(r.amount, false)}</T>
                <T v="bodyS" c={color.textMuted}>{ago(r.at)}</T>
              </View>
            </FadeIn>
          ))}
        </View>
      ) : (
        <T v="bodyS" c={color.textMuted}>Be the first to invest from the app.</T>
      )}
      <T v="bodyS" c={color.textMuted}>If the goal isn’t reached, everyone gets their money back.</T>
    </View>
  );
}
