import { Link, router } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { PositionCard } from "@/components/cards";
import { Icon } from "@/components/Icon";
import { Button, Card, InfoLine, Progress, Screen, SectionTitle, T, s } from "@/components/ui";
import { money, num, problem, useStore } from "@/data/store";
import { color, space } from "@/theme";

// Home. The star is the money waiting to be collected, when there is any;
// otherwise the summary of what the investor has been paid back.
export default function Home() {
  const { positions, claimable, claim, note, user, balance, error } = useStore();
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
        <Card style={{ gap: space.md, padding: 24 }}>
          <View style={{ gap: 4 }}>
            <T v="heading">Make your first investment</T>
            <T c={color.textMuted}>
              {balance > 0 ? `You have ${money(balance, true)} ready to invest.` : "Add money, then pick a company that’s raising."}
            </T>
          </View>
          <Button label={balance > 0 ? "See companies" : "Add money"} onPress={() => router.push(balance > 0 ? "/explore" : "/add-money")} />
        </Card>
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
        {positions.map((p) => <PositionCard key={p.noteId} position={p} />)}
      </View>}
    </Screen>
  );
}
