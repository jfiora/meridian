import { Link, router } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { NoteCard, PositionCard } from "@/components/cards";
import { FadeIn, useCountUp } from "@/components/motion";
import { Icon } from "@/components/Icon";
import { Button, Card, InfoLine, Progress, Screen, SectionTitle, T, s } from "@/components/ui";
import { money, num, problem, useStore } from "@/data/store";
import { color, space } from "@/theme";

// Home. The star is the money waiting to be collected, when there is any;
// otherwise the summary of what the investor has been paid back.
export default function Home() {
  const { positions, claimable, claim, note, notes, user, balance, error, refresh } = useStore();
  const shownBalance = useCountUp(balance);
  // Companies open now that the investor isn't in yet: all of them before the
  // first investment, two after.
  const open = notes.filter((n) => n.open && !positions.some((p) => p.noteId === n.id));
  const raising = positions.length === 0 ? open : open.slice(0, 2);
  const min = Math.min(...open.map((n) => n.unitPrice), 100);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const invested = positions.reduce((t, p) => t + p.invested, 0);
  const received = positions.reduce((t, p) => t + p.received, 0);
  const expected = positions.reduce((t, p) => t + p.invested * (note(p.noteId)?.cap ?? 1), 0);
  const ready = claimable();
  const paying = positions.filter((p) => p.pending > 0).length;
  const first = (user?.name ?? "").split(" ")[0];
  const initials = (user?.name ?? "").split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();

  const collect = async () => {
    setBusy(true);
    setFailed(null);
    try {
      const got = await claim();
      router.push({ pathname: "/claimed", params: { amount: num(got) } });
    } catch (e) {
      setFailed(problem(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      back={false}
      onRefresh={refresh}
      largeTitle={first ? `Hi, ${first}` : "Home"}
      right={
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.xs }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Notifications" style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
            <Icon name="bell" />
          </Pressable>
          <Link href="/profile" asChild>
            <Pressable accessibilityRole="button" accessibilityLabel="Your profile" style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: color.surface, alignItems: "center", justifyContent: "center" }}>
              <T v="bodyStrong" c={color.accent}>{initials || "·"}</T>
            </Pressable>
          </Link>
        </View>
      }
    >
      {ready > 0 ? (
        <Card border={color.highlight} style={{ gap: space.md, padding: 24 }}>
          <View style={{ gap: 4 }}>
            <T v="bodyStrong" c={color.highlight}>Ready to collect</T>
            <T v="figureXL">{money(ready, true)}</T>
            <T c={color.textMuted}>{paying} {paying === 1 ? "company has" : "companies have"} paid you.</T>
          </View>
          <Button label={busy ? "Collecting…" : `Collect ${money(ready, true)}`} icon="face-id" disabled={busy} onPress={collect} />
          {failed && <T v="bodyS" c={color.risk}>{failed}</T>}
        </Card>
      ) : positions.length > 0 ? (
        <InfoLine icon="clock">Companies pay monthly. Money to collect shows up here.</InfoLine>
      ) : null}

      {error && <InfoLine icon="clock">{error}</InfoLine>}

      {positions.length === 0 && (
        <FadeIn>
          <Card border={balance > 0 ? color.highlight : undefined} style={{ gap: space.md, padding: 24 }}>
            <View style={{ gap: 4 }}>
              <T v="bodyStrong" c={balance > 0 ? color.highlight : color.textMuted}>
                {balance > 0 ? "Ready to invest" : "Make your first investment"}
              </T>
              {balance > 0
                ? <T v="figureXL">{money(Math.round(shownBalance), false)}</T>
                : <T c={color.textMuted}>Add test dollars, then pick a company that’s raising.</T>}
              {balance > 0 && <T c={color.textMuted}>Pick a company below. You can start with {money(min)}.</T>}
            </View>
            {balance <= 0 && <Button label="Get test dollars" onPress={() => router.push("/add-money")} />}
          </Card>
        </FadeIn>
      )}

      {positions.length > 0 && <Card style={{ gap: space.md }}>
        <View style={[s.between, { alignItems: "flex-end" }]}>
          <View style={{ gap: 2 }}>
            <T v="bodyS" c={color.textMuted}>Paid back to you</T>
            <T v="figureL">{money(received, false)}</T>
          </View>
          <View style={{ gap: 2, alignItems: "flex-end" }}>
            <T v="bodyS" c={color.textMuted}>You invested</T>
            <T v="heading">{money(invested, false)}</T>
          </View>
        </View>
        <Progress value={received / expected} label="Paid back so far" />
        <T v="bodyS" c={color.textMuted}>
          {Math.round((received / expected) * 100)}% of the {money(expected, false)} you expect to get back
        </T>
      </Card>}

      {positions.length > 0 && <View style={{ gap: space.sm }}>
        <SectionTitle title="Your investments" action="Invest more" onAction={() => router.push("/explore")} />
        {positions.map((p, i) => <FadeIn key={p.noteId} delay={i * 70}><PositionCard position={p} /></FadeIn>)}
      </View>}

      {raising.length > 0 && <View style={{ gap: space.sm }}>
        <SectionTitle title="Raising now" action="See all" onAction={() => router.push("/explore")} />
        {raising.map((n, i) => <FadeIn key={n.id} delay={120 + i * 80}><NoteCard note={n} /></FadeIn>)}
      </View>}
    </Screen>
  );
}
