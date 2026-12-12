// Shared pieces of the identity check's camera screens: the permission gate,
// the dimmed overlay with a cut-out, and the top bar.
import { useCameraPermissions } from "expo-camera";
import { router } from "expo-router";
import { useState, type ReactNode } from "react";
import { Linking, Pressable, View, type LayoutChangeEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import { Icon } from "@/components/Icon";
import { Button, Screen, T } from "@/components/ui";
import { color, space } from "@/theme";

export const DIM = "rgba(20,19,24,0.86)";

/** Asks for the camera before showing a camera screen. */
export function CameraGate({ why, children }: { why: string; children: ReactNode }) {
  const [permission, request] = useCameraPermissions();
  if (!permission) return <View style={{ flex: 1, backgroundColor: color.bg }} />;
  if (permission.granted) return <>{children}</>;
  const blocked = !permission.canAskAgain;
  return (
    <Screen
      scroll={false}
      cta={
        <Button
          label={blocked ? "Open Settings" : "Allow camera"}
          onPress={() => (blocked ? Linking.openSettings() : request())}
        />
      }
    >
      <View style={{ flex: 1, justifyContent: "center", gap: space.md }}>
        <Icon name="face-id" size={48} tint={color.accent} />
        <T v="title">We need your camera</T>
        <T v="bodyL" c={color.textMuted}>{why}</T>
        {blocked && <T v="body" c={color.textMuted}>Turn on Camera for Meridian in Settings.</T>}
      </View>
    </Screen>
  );
}

/** The size of the area a camera screen draws on. */
export function useArea() {
  const [area, setArea] = useState({ w: 0, h: 0 });
  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setArea({ w: width, h: height });
  };
  return [area, onLayout] as const;
}

/** A dimmed layer with a clear hole in it, drawn as one even-odd path. */
export function Dim({ w, h, hole }: { w: number; h: number; hole: string }) {
  if (!w) return null;
  return (
    <Svg width={w} height={h} style={{ position: "absolute", top: 0, left: 0 }} pointerEvents="none">
      <Path d={`M0 0H${w}V${h}H0Z ${hole}`} fill={DIM} fillRule="evenodd" />
    </Svg>
  );
}

export const roundedRect = (x: number, y: number, w: number, h: number, r: number) =>
  `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}` +
  `H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;

export const circle = (cx: number, cy: number, r: number) =>
  `M${cx - r} ${cy}A${r} ${r} 0 1 0 ${cx + r} ${cy}A${r} ${r} 0 1 0 ${cx - r} ${cy}Z`;

/** Back arrow and a step count over the camera. */
export function CameraBar({ step }: { step: string }) {
  const inset = useSafeAreaInsets();
  return (
    <View style={{ position: "absolute", top: inset.top, left: 0, right: 0, flexDirection: "row", alignItems: "center", paddingHorizontal: space.md, minHeight: 52 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back"
        hitSlop={10}
        style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", marginLeft: -10 }}
        onPress={() => (router.canGoBack() ? router.back() : router.replace("/kyc"))}
      >
        <Icon name="arrow-left" tint={color.text} />
      </Pressable>
      <T v="caption" c={color.textMuted} style={{ flex: 1, textAlign: "center", marginRight: 34 }}>{step}</T>
    </View>
  );
}
