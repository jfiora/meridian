import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { useEffect, useState } from "react";
import { Animated, Easing, Platform, Pressable, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { Icon } from "@/components/Icon";
import { T } from "@/components/ui";
import { color, radius } from "@/theme";

const AnimatedPath = Animated.createAnimatedComponent(Path);
const CHECK = 22; // length of the check's stroke, for drawing it in

/**
 * Copies text. The copy icon turns and shrinks away while a check draws
 * itself in its place; after a moment it turns back.
 */
export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  const t = useState(() => new Animated.Value(0))[0];

  useEffect(() => {
    Animated.timing(t, { toValue: done ? 1 : 0, duration: done ? 420 : 260, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
    if (!done) return;
    const back = setTimeout(() => setDone(false), 1800);
    return () => clearTimeout(back);
  }, [done, t]);

  const copy = async () => {
    await Clipboard.setStringAsync(text);
    if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setDone(true);
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={done ? "Copied" : label}
      onPress={copy}
      style={{ flexDirection: "row", alignItems: "center", gap: 8, alignSelf: "flex-start", minHeight: 40, paddingHorizontal: 14, borderRadius: radius.full, borderWidth: 1, borderColor: done ? color.accent : color.line }}
    >
      <View style={{ width: 20, height: 20 }}>
        <Animated.View style={{
          position: "absolute",
          opacity: t.interpolate({ inputRange: [0, 0.4], outputRange: [1, 0], extrapolate: "clamp" }),
          transform: [
            { scale: t.interpolate({ inputRange: [0, 0.4], outputRange: [1, 0.4], extrapolate: "clamp" }) },
            { rotate: t.interpolate({ inputRange: [0, 0.4], outputRange: ["0deg", "-90deg"], extrapolate: "clamp" }) },
          ],
        }}>
          <Icon name="copy" size={20} tint={color.accent} />
        </Animated.View>
        <Svg width={20} height={20} viewBox="0 0 24 24" style={{ position: "absolute" }}>
          <AnimatedPath
            d="m5 12 5 5 9-10"
            stroke={color.accent}
            strokeWidth={2.4}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
            strokeDasharray={CHECK}
            strokeDashoffset={t.interpolate({ inputRange: [0.3, 1], outputRange: [CHECK, 0], extrapolate: "clamp" })}
          />
        </Svg>
      </View>
      <T v="bodyStrong" c={done ? color.accent : color.accent}>{done ? "Copied" : label}</T>
    </Pressable>
  );
}
