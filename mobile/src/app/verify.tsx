import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";

import { Icon, type IconName } from "@/components/Icon";
import { Steps } from "@/components/Steps";
import { Button, InfoLine, Progress, Screen, T } from "@/components/ui";
import { kyc } from "@/data/kyc";
import { useStore } from "@/data/store";
import { color, space } from "@/theme";

// Checking the identity, about a minute. The first four checks are paced by
// time (the test network has no ID provider). The last two are real: the server
// sends test ADA for network fees, then adds the investor's key to the on-chain
// allow-list, which investing requires.

const MINUTE = 60;
type Check = { icon: IconName; title: string; detail: string; from: number; to: number };
const CHECKS: Check[] = [
  { icon: "briefcase", title: "Reading your ID", detail: "Name, date of birth, document number", from: 0, to: 10 },
  { icon: "shield", title: "Checking it’s genuine", detail: "Security features and expiry date", from: 10, to: 24 },
  { icon: "face-id", title: "Matching your face", detail: "Your face scan against the ID photo", from: 24, to: 38 },
  { icon: "user", title: "Checking sanctions lists", detail: "Required by anti-money-laundering rules", from: 38, to: 50 },
];

export default function Verify() {
  const { user, refresh } = useStore();
  const [now, setNow] = useState(() => Date.now());
  // Opened again later (after looking around, or a restart): the checks already ran.
  const started = kyc.startedAt || now - MINUTE * 1000;
  const elapsed = (now - started) / 1000;

  const checked = elapsed >= 50;
  const funded = !!user?.funded && checked;
  const verified = user?.kyc === "verified" && elapsed >= MINUTE;

  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), 500);
    const poll = setInterval(refresh, 5_000);
    return () => {
      clearInterval(clock);
      clearInterval(poll);
    };
  }, [refresh]);

  useEffect(() => {
    if (verified) router.replace("/wallet-ready");
  }, [verified]);

  const rows: { icon: IconName; title: string; detail: string; done: boolean; working: boolean }[] = [
    ...CHECKS.map((c) => ({ ...c, done: elapsed >= c.to, working: elapsed >= c.from && elapsed < c.to })),
    { icon: "wallet", title: "Money for network fees", detail: "A little test ADA, on us", done: funded, working: checked && !funded },
    { icon: "check-circle", title: "Adding you to verified investors", detail: "Recorded on Cardano", done: verified, working: funded && !verified },
  ];
  const progress = verified ? 1 : Math.min(elapsed / MINUTE, 0.96);

  return (
    <Screen
      back={false}
      header={<Steps at={2} />}
      cta={<Button kind="ghost" label="Look around meanwhile" onPress={() => router.replace("/explore")} />}
    >
      <View style={{ gap: space.sm }}>
        <T v="title">Checking your identity</T>
        <T v="bodyL" c={color.textMuted}>It takes about a minute. You can look around meanwhile.</T>
      </View>
      <Progress value={progress} label={`Identity check ${Math.round(progress * 100)}% done`} />
      <View style={{ gap: space.md }}>
        {rows.map(({ icon, title, detail, done, working }) => (
          <View key={title} accessible accessibilityLabel={`${title}: ${done ? "done" : working ? "in progress" : "waiting"}`}
            style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: color.surface, alignItems: "center", justifyContent: "center" }}>
              {working ? <ActivityIndicator color={color.accent} /> : <Icon name={done ? "check" : icon} tint={done ? color.scan : color.textMuted} />}
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <T v="bodyStrong" c={done || working ? color.text : color.textMuted}>{title}</T>
              <T v="bodyS" c={color.textMuted}>{detail}</T>
            </View>
          </View>
        ))}
      </View>
      {user?.kyc === "failed" && <InfoLine icon="clock">That took longer than expected. We’re trying again.</InfoLine>}
    </Screen>
  );
}
