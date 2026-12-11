import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";
import { MotionPathPlugin } from "gsap/MotionPathPlugin";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { type RefObject } from "react";

import { applyReducedMotionGate, setupGateIntro } from "./story/gateIntro.ts";
import { setupHeroScroll } from "./story/heroScroll.ts";
import { setupProtocolStageStory } from "./story/protocolStageStory.ts";
import { setupRoadmapChart } from "./story/roadmapChart.ts";
import { createHeaderHeightReader } from "./story/scrollHelpers.ts";
import {
  setupEconomicsReveal,
  setupLiveProofReveal,
  setupParticipantsReveal,
  setupRoomCuts,
} from "./story/sectionReveals.ts";
import { setupSmoothScroll } from "./story/smoothScroll.ts";
import { createMotion, mountWorld, type Motion } from "./world.ts";

gsap.registerPlugin(useGSAP, ScrollTrigger, DrawSVGPlugin, MotionPathPlugin);

function mountWorldLoop(canvas: HTMLCanvasElement, gate: Element | null, desktop: boolean) {
  const world = mountWorld(canvas, desktop ? 2200 : 900);
  const motion = createMotion();
  motion.compact = desktop ? 0 : 1;
  world.resize();

  let drawWorld = true;
  const paint = () => {
    if (!drawWorld) return;
    try {
      world.draw(motion);
      gate?.classList.toggle("is-cursor", motion.alpha < 0.08);
    } catch {
      /* a bad frame must not stop the scroll ticker */
    }
  };
  gsap.ticker.add(paint);

  const coastTween = gsap.to(motion, {
    coast: Math.PI * 2,
    duration: 110,
    repeat: -1,
    ease: "none",
  });

  const onResize = () => {
    world.resize();
    ScrollTrigger.refresh();
  };
  window.addEventListener("resize", onResize);

  return {
    motion: motion as Motion,
    setDrawWorld: (active: boolean) => {
      drawWorld = active;
    },
    destroy: () => {
      window.removeEventListener("resize", onResize);
      coastTween.kill();
      world.destroy();
      gsap.ticker.remove(paint);
    },
  };
}

export function useStory(root: RefObject<HTMLDivElement | null>) {
  useGSAP(
    () => {
      let hasEntered = false;
      let storySettled = false;
      let chartSettled = false;
      const mm = gsap.matchMedia();

      mm.add(
        {
          desktop: "(min-width: 900px)",
          mobile: "(max-width: 899px)",
          reduce: "(prefers-reduced-motion: reduce)",
        },
        (ctx) => {
          const scope = root.current;
          if (!scope) return;

          const desktop = Boolean(ctx.conditions?.desktop);
          const reduce = Boolean(ctx.conditions?.reduce);
          const gate = scope.querySelector(".gate");
          const getHeaderHeight = createHeaderHeightReader(scope);

          if (reduce) {
            hasEntered = true;
            applyReducedMotionGate(gate);
            return;
          }

          const canvas = scope.querySelector("canvas.world");
          if (!(canvas instanceof HTMLCanvasElement)) return;

          scope.classList.add("has-world");
          const worldLoop = mountWorldLoop(canvas, gate, desktop);

          let skipIntro = () => {};
          const smoothScroll = setupSmoothScroll(scope, getHeaderHeight, () => skipIntro());

          const gateIntro = setupGateIntro({
            scope,
            gate,
            motion: worldLoop.motion,
            lenis: smoothScroll.lenis,
            scrollToTarget: smoothScroll.scrollToTarget,
            hasEntered,
            onEntered: () => {
              hasEntered = true;
            },
          });
          skipIntro = gateIntro.skipIfRunning;

          setupHeroScroll({
            scope,
            gate,
            motion: worldLoop.motion,
            desktop,
            getHeaderHeight,
            setDrawWorld: worldLoop.setDrawWorld,
          });

          setupProtocolStageStory({
            scope,
            desktop,
            getHeaderHeight,
            lenis: smoothScroll.lenis,
            scrollToTarget: smoothScroll.scrollToTarget,
            getActiveNavTarget: smoothScroll.getActiveNavTarget,
            isSettled: () => storySettled,
            onSettled: () => {
              storySettled = true;
            },
          });

          setupRoomCuts(scope);
          setupParticipantsReveal(scope);
          setupEconomicsReveal(scope, desktop);
          setupLiveProofReveal(scope);
          setupRoadmapChart({
            scope,
            isSettled: () => chartSettled,
            onSettled: () => {
              chartSettled = true;
            },
          });

          return () => {
            document.documentElement.classList.remove("is-loading", "is-revealed");
            scope.classList.remove("has-world");
            scope.querySelector(".stage")?.classList.remove("is-story", "is-settled");
            scope.querySelector("#economics")?.classList.remove("is-datum");
            gateIntro.destroy();
            smoothScroll.destroy();
            worldLoop.destroy();
          };
        },
      );
    },
    { scope: root },
  );
}
