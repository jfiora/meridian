import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import type Lenis from "lenis";

import { revealTrigger } from "./scrollHelpers.ts";

export interface ProtocolStageStoryOptions {
  scope: HTMLElement;
  desktop: boolean;
  getHeaderHeight: () => number;
  lenis: Lenis;
  scrollToTarget: (target: HTMLElement) => void;
  getActiveNavTarget: () => HTMLElement | null;
  isSettled: () => boolean;
  onSettled: () => void;
}

const STORY_SPAN = 0.72;
const FINALE_START = 0.74;
const FINALE_DURATION = 0.22;

const STAGE_ORBIT_MOVES = [
  { scale: 1.14, rotation: 14 },
  { scale: 1.02, rotation: 46 },
  { scale: 0.84, rotation: 84 },
  { scale: 1.12, rotation: 126 },
  { scale: 0.96, rotation: 172 },
  { scale: 1.06, rotation: 216 },
] as const;

function initializeStepPositions(story: gsap.core.Timeline, steps: HTMLElement[]) {
  steps.forEach((el, i) => {
    story.set(
      el,
      {
        autoAlpha: i === 0 ? 1 : 0,
        y: () => (i === 0 ? 0 : -el.offsetTop + 16),
        scale: i === 0 ? 1.08 : 1.04,
        transformOrigin: "left top",
      },
      0,
    );
  });
}

function addStepTransitions(story: gsap.core.Timeline, steps: HTMLElement[], slice: number) {
  const n = steps.length;
  const fade = slice * 0.36;

  steps.forEach((el, i) => {
    const start = i * slice;
    const end = (i + 1) * slice;
    if (i > 0) {
      story.to(
        el,
        {
          autoAlpha: 1,
          y: () => -el.offsetTop,
          scale: 1.08,
          duration: fade * 0.72,
          ease: "power2.out",
          immediateRender: false,
        },
        start + fade * 0.25,
      );
    }
    if (i < n - 1) {
      story.to(
        el,
        {
          autoAlpha: 0,
          y: () => -el.offsetTop - 10,
          scale: 1.04,
          duration: fade * 0.55,
          ease: "power2.in",
          immediateRender: false,
        },
        end - fade * 0.35,
      );
    }
  });
}

function addStageOrbitKeyframes(story: gsap.core.Timeline, stageSpin: Element | null, slice: number) {
  if (!stageSpin) return;

  story.to(
    stageSpin,
    {
      keyframes: STAGE_ORBIT_MOVES.map((pose) => ({
        ...pose,
        duration: slice,
        ease: "sine.inOut",
      })),
      immediateRender: false,
    },
    0,
  );

  // Smoothly finish the orbit rotation into the settled resting angle.
  story.to(
    stageSpin,
    {
      scale: 1,
      rotation: 360,
      duration: FINALE_DURATION,
      ease: "power2.out",
      immediateRender: false,
    },
    FINALE_START,
  );
}

function addTrackAnimations(
  story: gsap.core.Timeline,
  track: HTMLElement,
  fill: Element,
  peak: Element,
  slice: number,
) {
  story.fromTo(
    fill,
    { scaleY: slice / STORY_SPAN },
    { scaleY: 1, duration: STORY_SPAN, immediateRender: false },
    0,
  );
  story.fromTo(
    peak,
    { y: 0, xPercent: -50 },
    {
      y: () => Math.max(0, track.offsetHeight - 16),
      xPercent: -50,
      duration: STORY_SPAN,
      immediateRender: false,
    },
    0,
  );
}

function addFinaleChoreography(
  story: gsap.core.Timeline,
  steps: HTMLElement[],
  track: HTMLElement,
  lifeList: HTMLElement | null,
) {
  // Phase 2 finale: track fades out, left border draws in, Step 6 glides to slot 06, Steps 1-5 cascade in.
  story.to(
    track,
    { autoAlpha: 0, duration: 0.06, ease: "power2.in", immediateRender: false },
    FINALE_START,
  );

  if (lifeList) {
    story.to(
      lifeList,
      {
        borderLeftColor: "rgba(111, 104, 126, 1)",
        duration: 0.1,
        ease: "power2.out",
        immediateRender: false,
      },
      FINALE_START + 0.02,
    );
  }

  const lastStep = steps[steps.length - 1];
  story.to(
    lastStep,
    {
      y: 0,
      scale: 1,
      duration: FINALE_DURATION * 0.52,
      ease: "power2.inOut",
      immediateRender: false,
    },
    FINALE_START,
  );

  steps.slice(0, -1).forEach((el, i) => {
    const staggerAt = FINALE_START + 0.08 + i * 0.022;
    story.fromTo(
      el,
      { autoAlpha: 0, y: -12, scale: 1 },
      {
        autoAlpha: 1,
        y: 0,
        scale: 1,
        duration: 0.07,
        ease: "power2.out",
        immediateRender: false,
      },
      staggerAt,
    );
  });
}

function setupMobileStepReveals(stage: HTMLElement | null, steps: HTMLElement[]) {
  stage?.classList.remove("is-story", "is-settled");
  steps.forEach((el) => {
    gsap.from(el, {
      autoAlpha: 0,
      y: 24,
      duration: 0.7,
      ease: "power2.out",
      scrollTrigger: revealTrigger(el, "top 88%"),
    });
  });
}

function compensateScrollAfterSettle(
  anchor: HTMLElement | null,
  anchorBeforeTop: number,
  lenis: Lenis,
) {
  if (anchor) {
    const anchorAfterTop = anchor.getBoundingClientRect().top;
    const corrected = Math.max(0, window.scrollY + (anchorAfterTop - anchorBeforeTop));
    window.scrollTo(0, corrected);
    lenis.scrollTo(corrected, { immediate: true, force: true });
  }
  ScrollTrigger.refresh();
}

export function setupProtocolStageStory({
  scope,
  desktop,
  getHeaderHeight,
  lenis,
  scrollToTarget,
  getActiveNavTarget,
  isSettled,
  onSettled,
}: ProtocolStageStoryOptions) {
  const stage = scope.querySelector<HTMLElement>(".stage");
  const steps = gsap.utils.toArray<HTMLElement>(".step", scope);
  const fill = scope.querySelector(".track-fill");
  const peak = scope.querySelector(".peak");
  const track = scope.querySelector<HTMLElement>(".track");
  const stageSpin = scope.querySelector(".stage-orbit .orbits-spin");

  if (!desktop || !stage || !steps.length || !fill || !peak || !track) {
    setupMobileStepReveals(stage, steps);
    return;
  }

  if (isSettled()) {
    stage.classList.remove("is-story");
    stage.classList.add("is-settled");
    gsap.set(steps, { clearProps: "all" });
    return;
  }

  const lifeList = stage.querySelector<HTMLElement>(".life");
  let story: gsap.core.Timeline | undefined;
  let storyST: ScrollTrigger | undefined;

  const settleStory = () => {
    if (isSettled()) return;
    onSettled();

    const anchor =
      scope.querySelector<HTMLElement>("#participants") ??
      (stage.nextElementSibling as HTMLElement | null);
    const anchorBeforeTop = anchor?.getBoundingClientRect().top ?? 0;

    story?.progress(1);
    storyST?.kill(true);
    story?.kill();
    stage.classList.remove("is-story");
    stage.classList.add("is-settled");
    gsap.set(steps, { clearProps: "all" });
    if (stageSpin) gsap.set(stageSpin, { clearProps: "all" });
    if (lifeList) gsap.set(lifeList, { clearProps: "all" });
    gsap.set([track, fill, peak], { clearProps: "all" });

    lenis.resize();

    const activeNavTarget = getActiveNavTarget();
    if (activeNavTarget) {
      ScrollTrigger.refresh();
      scrollToTarget(activeNavTarget);
    } else {
      compensateScrollAfterSettle(anchor, anchorBeforeTop, lenis);
    }
  };

  stage.classList.add("is-story");
  const slice = STORY_SPAN / steps.length;

  story = gsap.timeline({
    defaults: { ease: "none" },
    scrollTrigger: {
      trigger: stage,
      start: () => `top ${getHeaderHeight()}px`,
      end: "+=230%",
      pin: true,
      scrub: true,
      anticipatePin: 1,
      invalidateOnRefresh: true,
      onLeave: () => settleStory(),
      onRefresh: (self) => {
        if (self.progress >= 1 && storyST) {
          queueMicrotask(() => settleStory());
        }
      },
    },
  });
  storyST = story.scrollTrigger;

  if (lifeList) {
    story.set(lifeList, { borderLeftColor: "rgba(111, 104, 126, 0)" }, 0);
  }

  initializeStepPositions(story, steps);
  addStepTransitions(story, steps, slice);
  addStageOrbitKeyframes(story, stageSpin, slice);
  addTrackAnimations(story, track, fill, peak, slice);
  addFinaleChoreography(story, steps, track, lifeList);
}
