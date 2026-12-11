import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import type Lenis from "lenis";

import type { Motion } from "../world.ts";

export interface GateIntroOptions {
  scope: HTMLElement;
  gate: Element | null;
  motion: Motion;
  lenis: Lenis;
  scrollToTarget: (target: HTMLElement) => void;
  hasEntered: boolean;
  onEntered: () => void;
}

export interface GateIntroController {
  skipIfRunning: () => void;
  destroy: () => void;
}

export function applyReducedMotionGate(gate: Element | null) {
  document.documentElement.classList.remove("is-loading");
  document.documentElement.classList.add("is-revealed");
  gate?.setAttribute("hidden", "");
  gsap.set(".hero-copy > *", { clearProps: "all" });
}

function blurIfInsideGate(gate: Element | null) {
  if (document.activeElement instanceof HTMLElement && gate?.contains(document.activeElement)) {
    document.activeElement.blur();
  }
}

function scrollToInitialHash(hash: string, scrollToTarget: (target: HTMLElement) => void) {
  if (!hash || hash === "#") return;
  const target = document.querySelector(hash);
  if (target instanceof HTMLElement) {
    scrollToTarget(target);
  }
}

function applyDockedMotionState(motion: Motion) {
  motion.gather = 1;
  motion.spin = -Math.PI / 2;
  motion.meridian = 1;
  motion.open = 1;
  motion.dock = 1;
  gsap.set([".gate-copy", ".gate-skip", ".gate-veil"], { autoAlpha: 0 });
  gsap.set(".hero-copy > *", { autoAlpha: 1, y: 0 });
}

function buildIntroTimeline(
  motion: Motion,
  gate: Element | null,
  figure: Element | null,
  onComplete: () => void,
): gsap.core.Timeline {
  const reading = { deg: 180 };
  const intro = gsap.timeline({
    defaults: { ease: "power3.inOut" },
    onComplete,
  });

  intro
    .to(motion, { gather: 1, spin: -Math.PI / 2, duration: 1.7 }, 0)
    .to(motion, { meridian: 1, duration: 1.2, ease: "power2.inOut" }, 0.85)
    .to(
      reading,
      {
        deg: 0,
        duration: 1.2,
        ease: "power2.inOut",
        onUpdate: () => {
          if (figure) figure.textContent = String(Math.round(reading.deg));
        },
      },
      0.85,
    )
    .to(".gate-line-fill", { scaleX: 1, duration: 1.2, ease: "power2.inOut" }, 0.85)
    .to(motion, { open: 1, duration: 0.85, ease: "power3.inOut" }, 2.05)
    .to(".gate-copy", { autoAlpha: 0, y: -16, duration: 0.4, ease: "power2.in" }, 2.15)
    .to(".gate-skip", { autoAlpha: 0, duration: 0.3 }, 3.45)
    .to(".gate-veil", { autoAlpha: 0, duration: 0.85, ease: "power2.inOut" }, 3.55)
    .to(motion, { dock: 1, duration: 1.2, ease: "power3.inOut" }, 3.55)
    .call(() => gate?.classList.add("is-open"), undefined, 3.55)
    .to(
      ".hero-copy > *",
      {
        autoAlpha: 1,
        y: 0,
        duration: 0.8,
        stagger: 0.1,
        ease: "power3.out",
      },
      3.75,
    );

  return intro;
}

export function setupGateIntro({
  scope,
  gate,
  motion,
  lenis,
  scrollToTarget,
  hasEntered,
  onEntered,
}: GateIntroOptions): GateIntroController {
  const figure = scope.querySelector(".gate-figure");
  const skipButton = scope.querySelector(".gate-skip");
  const hash = window.location.hash;

  const finishGate = () => {
    onEntered();
    document.documentElement.classList.remove("is-loading");
    document.documentElement.classList.add("is-revealed");
    gate?.classList.add("is-open");
    gate?.setAttribute("aria-hidden", "true");
    blurIfInsideGate(gate);
    lenis.resize();
    ScrollTrigger.refresh();
    lenis.start();
    scrollToInitialHash(hash, scrollToTarget);
  };

  if (hasEntered) {
    // Returning from a responsive matchMedia switch: keep the docked hero state without replaying the gate.
    applyDockedMotionState(motion);
    finishGate();
    return {
      skipIfRunning: () => {},
      destroy: () => {},
    };
  }

  lenis.stop();
  document.documentElement.classList.add("is-loading");
  gsap.set(".hero-copy > *", { autoAlpha: 0, y: 28 });
  document.documentElement.classList.add("is-revealed");

  const intro = buildIntroTimeline(motion, gate, figure, finishGate);

  const skipIfRunning = () => {
    if (intro.progress() < 1) intro.progress(1);
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") skipIfRunning();
  };

  skipButton?.addEventListener("click", skipIfRunning);
  window.addEventListener("keydown", onKey);

  return {
    skipIfRunning,
    destroy: () => {
      skipButton?.removeEventListener("click", skipIfRunning);
      window.removeEventListener("keydown", onKey);
      intro.kill();
    },
  };
}
