import { router } from "expo-router";
import { useEffect } from "react";
import { ActivityIndicator, View } from "react-native";

import { Icon, type IconName } from "@/components/Icon";
import { Steps } from "@/components/Steps";
import { Button, InfoLine, Screen, T } from "@/components/ui";
import { useStore } from "@/data/store";
import { color, space } from "@/theme";

// Account setup, live. The server sends test ADA for network fees, then adds
// the investor's key to the on-chain allow-list (the testnet stand-in for an
// identity check), which investing requires. It takes a few minutes.
export default function Verify() {
  const { user, refresh } = useStore();
  const funded = !!user?.funded;
  const verified = user?.kyc === "verified";

  useEffect(() => {
    const t = setInterval(refresh, 5_000);
    return () => clearInterval(t);
  }, [refresh]);

  useEffect(() => {
    if (verified) router.replace("/wallet-ready");
  }, [verified]);

  const steps: [IconName, string, string, boolean, boolean][] = [
    ["face-id", "Your wallet", "Created and protected by Face ID", true, false],
    ["shield", "Money for network fees", "A little test ADA, on us", funded, !funded],
    ["user", "Identity check", "Adding you to the list of verified investors", verified, funded && !verified],
  ];

  return (
    <Screen
      back={false}
      header={<Steps at={2} />}
      cta={<Button kind="ghost" label="Look around meanwhile" onPress={() => router.replace("/explore")} />}
    >
      <View style={{ gap: space.sm }}>
        <T v="title">Setting up your account</T>
        <T v="bodyL" c={color.textMuted}>It takes about 3 minutes. You can look around meanwhile.</T>
      </View>
      <View style={{ gap: space.md }}>
        {steps.map(([icon, title, detail, done, working]) => (
          <View key={title} accessible accessibilityLabel={`${title}: ${done ? "done" : working ? "in progress" : "waiting"}`}
            style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
            <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: color.surface, alignItems: "center", justifyContent: "center" }}>
              {working ? <ActivityIndicator color={color.accent} /> : <Icon name={done ? "check" : icon} tint={done ? color.accent : color.textMuted} />}
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <T v="bodyStrong" style={{ fontSize: 17 }} c={done || working ? color.text : color.textMuted}>{title}</T>
              <T v="bodyS" c={color.textMuted}>{detail}</T>
            </View>
          </View>
        ))}
      </View>
      {user?.kyc === "failed" && <InfoLine icon="clock">That took longer than expected. We’re trying again.</InfoLine>}
      <InfoLine icon="shield">Test network: in the real app this step is a quick ID and selfie check.</InfoLine>
    </Screen>
  );
}
