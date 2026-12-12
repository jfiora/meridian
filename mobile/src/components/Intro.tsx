// On launch, the Meridian symbol draws itself in the middle of the screen,
// holds a beat, then the overlay fades to reveal the app already loaded below.
import { useState } from "react";
import { Animated, StyleSheet, View } from "react-native";

import { DrawnSymbol } from "@/components/DrawnSymbol";
import { color } from "@/theme";

export function Intro() {
  const [shown, setShown] = useState(true);
  const fade = useState(() => new Animated.Value(1))[0];
  if (!shown) return null;
  const done = () =>
    Animated.timing(fade, { toValue: 0, duration: 380, delay: 350, useNativeDriver: true }).start(() => setShown(false));
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: color.bg, opacity: fade }]}>
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <DrawnSymbol size={148} duration={1400} delay={150} onDone={done} />
      </View>
    </Animated.View>
  );
}
