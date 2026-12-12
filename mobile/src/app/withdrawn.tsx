import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Image, View } from "react-native";

import { AppleWalletIcon } from "@/components/AppleWallet";
import { Button, Screen, T } from "@/components/ui";
import { money } from "@/data/store";
import { color, radius, space } from "@/theme";

// After a withdrawal to Apple Wallet: a Meridian card with the amount drops
// into the wallet, so people see where their money went.
export default function Withdrawn() {
  const { amount } = useLocalSearchParams<{ amount: string }>();
  const drop = useState(() => new Animated.Value(0))[0];
  const text = useState(() => new Animated.Value(0))[0];

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) { drop.setValue(1); text.setValue(1); return; }
      Animated.sequence([
        Animated.delay(250),
        Animated.timing(drop, { toValue: 1, duration: 900, easing: Easing.bezier(0.5, 0, 0.2, 1), useNativeDriver: true }),
        Animated.timing(text, { toValue: 1, duration: 300, useNativeDriver: true }),
      ]).start();
    });
  }, [drop, text]);

  const W = 168;
  return (
    <Screen back={false} scroll={false} cta={<Button label="Done" onPress={() => router.dismissAll()} />}>
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: space.xl }}>
        <View style={{ width: W, height: W, alignItems: "center", justifyContent: "flex-end" }}>
          {/* The card slides down behind the wallet's front and disappears into it. */}
          <Animated.View style={{
            position: "absolute", top: 0, width: W * 0.62, height: W * 0.4, borderRadius: radius.md,
            backgroundColor: color.surface, borderWidth: 1, borderColor: color.lineStrong, padding: 10, justifyContent: "space-between",
            transform: [{ translateY: drop.interpolate({ inputRange: [0, 1], outputRange: [-40, W * 0.42] }) }],
            opacity: drop.interpolate({ inputRange: [0, 0.75, 1], outputRange: [1, 1, 0] }),
          }}>
            <Image source={require("../../assets/brand/meridian-symbol-dark.png")} style={{ width: 22, height: 22 }} />
            <T v="bodyStrong" c={color.highlight}>{money(Number(amount))}</T>
          </Animated.View>
          <AppleWalletIcon size={W * 0.62} />
        </View>
        <Animated.View style={{ alignItems: "center", gap: space.xs, opacity: text, transform: [{ translateY: text.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }}>
          <T v="bodyL" c={color.textMuted} center>Sent to Apple Wallet</T>
          <T v="figureXL" center>{money(Number(amount))}</T>
          <T c={color.textMuted} center>It usually reaches your card within minutes.</T>
        </Animated.View>
      </View>
      <T v="bodyS" c={color.textMuted} center>Test network: no real money moved.</T>
    </Screen>
  );
}
