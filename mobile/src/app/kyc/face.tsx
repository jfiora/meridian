import { CameraView } from "expo-camera";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Platform, View } from "react-native";
import Svg, { Circle, Line } from "react-native-svg";

import { CameraBar, CameraGate, circle, Dim, useArea } from "@/components/Camera";
import { Icon } from "@/components/Icon";
import { T } from "@/components/ui";
import { kyc } from "@/data/kyc";
import { color, space } from "@/theme";

// Face scan. A ring of small marks around the face turns green as the person
// turns their head right, up, left and down. On the test network the progress
// is paced by time, not by face tracking; the screen behaves like the real one.

const TICKS = 72;
const STEP = 360 / TICKS;
const START = 45; // degrees, screen coordinates (0 = right, 90 = down); fills counter-clockwise

type Turn = { prompt: string; arrow: number }; // arrow: rotation of a left-pointing arrow
const TURNS: Turn[] = [
  { prompt: "Turn your head slowly to the right", arrow: 180 },
  { prompt: "Now tilt it up", arrow: 90 },
  { prompt: "Now to the left", arrow: 0 },
  { prompt: "And down", arrow: -90 },
];

type Stage = "find" | number | "still" | "done";

const haptic = (kind: "tick" | "turn" | "done") => {
  if (Platform.OS === "web") return;
  if (kind === "tick") Haptics.selectionAsync();
  else if (kind === "turn") Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  else Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
};

export default function Face() {
  return (
    <CameraGate why="To check it’s really you holding the ID. Nothing is recorded.">
      <Scan />
    </CameraGate>
  );
}

function Scan() {
  const [area, onLayout] = useArea();
  const [stage, setStage] = useState<Stage>("find");
  const [filled, setFilled] = useState(0);

  useEffect(() => {
    let live = true;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    (async () => {
      await wait(2200); // "finding" the face
      const perTurn = TICKS / TURNS.length;
      for (let turn = 0; turn < TURNS.length && live; turn++) {
        setStage(turn);
        haptic("turn");
        await wait(900); // time to start moving
        const pause = 3 + Math.floor(Math.random() * (perTurn - 6)); // one short hesitation per turn
        for (let i = 0; i < perTurn && live; i++) {
          await wait(55 + Math.random() * 90 + (i === pause ? 550 : 0));
          setFilled((n) => n + 1);
          if (i % 3 === 0) haptic("tick");
        }
      }
      if (!live) return;
      setStage("still");
      await wait(1300);
      if (!live) return;
      setStage("done");
      haptic("done");
      await wait(1400);
      if (!live) return;
      kyc.startedAt = Date.now();
      router.replace("/verify");
    })();
    return () => {
      live = false;
    };
  }, []);

  const cx = area.w / 2;
  const cy = area.h * 0.42;
  const r = Math.min(area.w * 0.36, area.h * 0.25);
  const turn = typeof stage === "number" ? TURNS[stage] : null;
  const current = typeof stage === "number" ? stage : -1;
  const perTurn = TICKS / TURNS.length;

  const title =
    stage === "find" ? "Put your face in the circle"
    : stage === "still" ? "Look straight at the camera"
    : stage === "done" ? "Face scanned"
    : turn!.prompt;
  const hint =
    stage === "find" ? "Finding your face…"
    : stage === "still" ? "Hold still…"
    : stage === "done" ? "Thanks, that’s all we need."
    : "Keep going until the marks turn green.";

  return (
    <View style={{ flex: 1, backgroundColor: "#000" }} onLayout={onLayout}>
      <CameraView style={{ flex: 1 }} facing="front" mirror />
      <Dim w={area.w} h={area.h} hole={circle(cx, cy, r)} />

      {area.w > 0 && (
        <Svg width={area.w} height={area.h} style={{ position: "absolute", top: 0, left: 0 }} pointerEvents="none">
          <Circle cx={cx} cy={cy} r={r} stroke={stage === "done" ? color.scan : "rgba(238,234,244,0.25)"} strokeWidth={2} fill="none" />
          {Array.from({ length: TICKS }, (_, k) => {
            const a = ((START - k * STEP) * Math.PI) / 180;
            const on = k < filled || stage === "done";
            const next = !on && Math.floor(k / perTurn) === current; // where to turn now
            return (
              <Line
                key={k}
                x1={cx + Math.cos(a) * (r + 12)}
                y1={cy + Math.sin(a) * (r + 12)}
                x2={cx + Math.cos(a) * (r + (on ? 30 : 26))}
                y2={cy + Math.sin(a) * (r + (on ? 30 : 26))}
                stroke={on ? color.scan : next ? color.textMuted : color.lineStrong}
                strokeWidth={4}
                strokeLinecap="round"
              />
            );
          })}
        </Svg>
      )}

      {stage === "done" && area.w > 0 && (
        <View style={{ position: "absolute", left: cx - 44, top: cy - 44, width: 88, height: 88, borderRadius: 44, backgroundColor: "rgba(20,19,24,0.75)", alignItems: "center", justifyContent: "center" }}>
          <Icon name="check" size={52} tint={color.scan} weight={2.5} />
        </View>
      )}

      <CameraBar step="Step 3 of 3" />

      {area.w > 0 && (
        <View
          accessibilityLiveRegion="polite"
          style={{ position: "absolute", left: space.lg, right: space.lg, top: cy + r + 52, gap: space.xs, alignItems: "center" }}
        >
          {turn && (
            <View style={{ transform: [{ rotate: `${turn.arrow}deg` }], marginBottom: space.xxs }}>
              <Icon name="arrow-left" size={28} tint={color.text} weight={2} />
            </View>
          )}
          <T v="title" center>{title}</T>
          <T v="body" c={color.textMuted} center>{hint}</T>
        </View>
      )}
    </View>
  );
}
