import { CameraView } from "expo-camera";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, Platform, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";

import { CameraBar, CameraGate, Dim, roundedRect, useArea } from "@/components/Camera";
import { Icon } from "@/components/Icon";
import { Button, T } from "@/components/ui";
import { color, radius, space } from "@/theme";

type Side = "front" | "back";
type Phase = "aim" | "reading" | "review";

const SIDES: Record<Side, { title: string; hint: string }> = {
  front: { title: "Front of your ID", hint: "Fit your ID inside the frame. Avoid glare." },
  back: { title: "Back of your ID", hint: "Now turn it over and fit the back inside the frame." },
};

// Photo of the ID, front then back. The photo is shown back for a quick
// "is it readable" look, the way real ID checks do.
export default function Document() {
  return (
    <CameraGate why="To take a photo of your ID. The photo is only used for this check.">
      <Capture />
    </CameraGate>
  );
}

function Capture() {
  const inset = useSafeAreaInsets();
  const camera = useRef<CameraView>(null);
  const [area, onLayout] = useArea();
  const [side, setSide] = useState<Side>("front");
  const [phase, setPhase] = useState<Phase>("aim");
  const [photo, setPhoto] = useState<string | null>(null);

  // The card frame: ID-1 proportions, a little above the middle.
  const fw = area.w - space.lg * 2;
  const fh = fw / 1.586;
  const fx = space.lg;
  const fy = area.h * 0.42 - fh / 2;

  useEffect(() => {
    if (phase !== "reading") return;
    const t = setTimeout(() => {
      if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setPhase("review");
    }, 1400);
    return () => clearTimeout(t);
  }, [phase]);

  const shoot = async () => {
    if (Platform.OS !== "web") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      const shot = await camera.current?.takePictureAsync({ quality: 0.4, skipProcessing: true });
      setPhoto(shot?.uri ?? null);
    } catch {
      setPhoto(null); // no camera (a simulator): carry on without the picture
    }
    setPhase("reading");
  };

  const retake = () => {
    setPhoto(null);
    setPhase("aim");
  };

  const next = () => {
    if (side === "front") {
      setSide("back");
      retake();
    } else {
      router.push("/kyc/face");
    }
  };

  const done = phase === "review";
  const edge = done ? color.scan : color.text;

  return (
    <View style={{ flex: 1, backgroundColor: "#000" }} onLayout={onLayout}>
      <CameraView ref={camera} style={{ flex: 1 }} facing="back" animateShutter={false} />
      {photo && area.w > 0 && (
        <Image source={{ uri: photo }} resizeMode="cover" style={{ position: "absolute", top: 0, left: 0, width: area.w, height: area.h }} />
      )}
      <Dim w={area.w} h={area.h} hole={roundedRect(fx, fy, fw, fh, radius.lg)} />

      {area.w > 0 && (
        <Svg width={area.w} height={area.h} style={{ position: "absolute", top: 0, left: 0 }} pointerEvents="none">
          <Path
            d={corners(fx, fy, fw, fh, 28)}
            stroke={edge}
            strokeWidth={4}
            strokeLinecap="round"
            fill="none"
          />
        </Svg>
      )}

      {phase === "reading" && area.w > 0 && (
        <View style={{ position: "absolute", left: fx, top: fy, width: fw, height: fh, alignItems: "center", justifyContent: "center" }}>
          <View style={{ backgroundColor: "rgba(20,19,24,0.8)", borderRadius: radius.full, paddingHorizontal: 16, paddingVertical: 10, flexDirection: "row", gap: 10, alignItems: "center" }}>
            <ActivityIndicator color={color.text} />
            <T v="bodyStrong">Reading your ID…</T>
          </View>
        </View>
      )}

      <CameraBar step={side === "front" ? "Step 1 of 3" : "Step 2 of 3"} />

      <View style={{ position: "absolute", left: space.lg, right: space.lg, top: fy - 96, gap: space.xs }}>
        <T v="title" center>{done ? "Is everything readable?" : SIDES[side].title}</T>
        <T v="body" c={color.textMuted} center>
          {done ? "Check that the text is sharp and nothing is cut off." : SIDES[side].hint}
        </T>
      </View>

      <View style={{ position: "absolute", left: 0, right: 0, bottom: Math.max(inset.bottom, space.md) + space.md, paddingHorizontal: space.lg, gap: space.xs, alignItems: "center" }}>
        {done ? (
          <View style={{ alignSelf: "stretch", gap: space.xs }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginBottom: space.xs }}>
              <Icon name="check-circle" size={20} tint={color.scan} />
              <T v="bodyStrong" c={color.scan}>{side === "front" ? "Front captured" : "Back captured"}</T>
            </View>
            <Button label={side === "front" ? "Use this photo" : "Continue"} onPress={next} />
            <Button kind="ghost" label="Retake" onPress={retake} />
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Take photo"
            disabled={phase !== "aim"}
            onPress={shoot}
            style={{
              width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: color.text,
              alignItems: "center", justifyContent: "center", opacity: phase !== "aim" ? 0.4 : 1,
            }}
          >
            {({ pressed }) => <View style={{ width: pressed ? 56 : 62, height: pressed ? 56 : 62, borderRadius: 31, backgroundColor: color.text }} />}
          </Pressable>
        )}
      </View>
    </View>
  );
}

/** Four corner brackets around the card frame. */
function corners(x: number, y: number, w: number, h: number, l: number) {
  const r = radius.lg;
  return [
    `M${x} ${y + l}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}H${x + l}`,
    `M${x + w - l} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + l}`,
    `M${x + w} ${y + h - l}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + w - l}`,
    `M${x + l} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + h - l}`,
  ].join(" ");
}
