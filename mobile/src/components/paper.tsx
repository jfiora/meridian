// Investments as paper: each note is drawn like a printed certificate, cream
// paper with a fine engraved frame, and it turns over to show the company
// behind it. Tap the card to open it; tap the turn button to flip it.
import type { ReactNode } from "react";
import { useState } from "react";
import { Animated, Image, Platform, Pressable, View, type ImageSourcePropType } from "react-native";
import Svg, { Path } from "react-native-svg";

import { Icon } from "@/components/Icon";
import { PressScale } from "@/components/motion";
import { T, tap } from "@/components/ui";
import { PHOTOS } from "@/data/photos";
import type { Note } from "@/lib/api";
import { radius, space } from "@/theme";

export const paper = {
  bg: "#F3EDE2",
  bgBack: "#ECE4D6",
  ink: "#1E1B24",
  muted: "#6B6475",
  line: "rgba(30,27,36,0.14)",
  gold: "#A8681C",
  green: "#2F8A5B",
  track: "rgba(30,27,36,0.10)",
} as const;

export const serif = Platform.select({ ios: "Georgia", default: "serif" });

/** Engraved wavy lines in a corner, like the guilloche on a printed bond. */
function Guilloche({ w }: { w: number }) {
  const lines = Array.from({ length: 7 }, (_, i) => {
    const y = 10 + i * 7;
    let d = `M${w * 0.45} ${y}`;
    for (let x = w * 0.45; x <= w; x += 12) d += ` Q${x + 6} ${y + (i % 2 ? 5 : -5)} ${x + 12} ${y}`;
    return <Path key={i} d={d} stroke={paper.gold} strokeWidth={0.6} opacity={0.22} fill="none" />;
  });
  return <Svg width={w} height={64} style={{ position: "absolute", top: 0, left: 0 }} pointerEvents="none">{lines}</Svg>;
}

/** One face of the paper: cream stock, a double engraved frame. */
function Sheet({ children, back, w }: { children: ReactNode; back?: boolean; w: number }) {
  return (
    <View style={{
      flex: back ? 1 : undefined, backgroundColor: back ? paper.bgBack : paper.bg, borderRadius: radius.xl, padding: 6,
      shadowColor: "#000", shadowOpacity: 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 6,
    }}>
      <View style={{ flex: back ? 1 : undefined, borderRadius: radius.xl - 4, borderWidth: 1, borderColor: paper.line, padding: 14, gap: space.sm, overflow: "hidden" }}>
        {w > 0 && <Guilloche w={w} />}
        {children}
      </View>
    </View>
  );
}

/** A company's picture; while there is none, its colour with its initial. */
export function CompanyImage({ note, height, round }: { note: Note; height: number; round?: number }) {
  const src: ImageSourcePropType | null = PHOTOS[note.company]?.src ?? (note.profile?.image ? { uri: note.profile.image } : null);
  const tint = note.profile?.tint ?? "#6F687E";
  return (
    <View style={{ height, borderRadius: round ?? radius.lg, overflow: "hidden", backgroundColor: tint }}>
      {src
        ? <Image source={src} resizeMode="cover" style={{ width: "100%", height: "100%" }} accessibilityIgnoresInvertColors />
        : <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}><T v="display" c="rgba(20,19,24,0.55)">{note.company[0]}</T></View>}
    </View>
  );
}

/**
 * A two-sided paper card. The front is what the list is about; the back is
 * the company. Flips on a spring, and can be flipped back mid-turn.
 */
export function PaperCard({ front, back, onOpen, label }: { front: ReactNode; back: ReactNode; onOpen: () => void; label: string }) {
  const [flipped, setFlipped] = useState(false);
  const [w, setW] = useState(0);
  const turn = useState(() => new Animated.Value(0))[0];
  const flip = () => {
    tap();
    Animated.spring(turn, { toValue: flipped ? 0 : 1, useNativeDriver: true, speed: 9, bounciness: 5 }).start();
    setFlipped((f) => !f);
  };
  const face = (from: string, to: string) => ({
    backfaceVisibility: "hidden" as const,
    transform: [{ perspective: 1200 }, { rotateY: turn.interpolate({ inputRange: [0, 1], outputRange: [from, to] }) }],
  });
  // A little lift in the middle of the turn.
  const lift = turn.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0.96, 1] });

  return (
    <Animated.View style={{ transform: [{ scale: lift }] }} onLayout={(e) => setW(e.nativeEvent.layout.width - 32)}>
      <PressScale accessibilityRole="button" accessibilityLabel={label} accessibilityHint="Opens the company" onPress={onOpen}>
        <Animated.View style={face("0deg", "180deg")} pointerEvents={flipped ? "none" : "auto"}>
          <Sheet w={w}>{front}</Sheet>
        </Animated.View>
        <Animated.View style={[{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }, face("180deg", "360deg")]} pointerEvents={flipped ? "auto" : "none"}>
          <Sheet back w={w}>{back}</Sheet>
        </Animated.View>
      </PressScale>
      {/* Outside the card's own button: a button can't sit inside another. */}
      <Pressable
          accessibilityRole="button"
          accessibilityLabel={flipped ? "Turn back to the front" : "Turn over to see the company"}
          hitSlop={10}
          onPress={flip}
          style={{
            position: "absolute", right: 14, bottom: 14, width: 36, height: 36, borderRadius: 18,
            backgroundColor: paper.ink, alignItems: "center", justifyContent: "center",
          }}
        >
          <Icon name="rotate" size={18} tint={paper.bg} weight={2} />
      </Pressable>
    </Animated.View>
  );
}
