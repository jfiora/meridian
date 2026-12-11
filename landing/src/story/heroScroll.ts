import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

import type { Motion } from "../world.ts";

export interface HeroScrollOptions {
  scope: HTMLElement;
  gate: Element | null;
  motion: Motion;
  desktop: boolean;
  getHeaderHeight: () => number;
  setDrawWorld: (active: boolean) => void;
}

function setupHeroWorldVisibility(
  hero: HTMLElement,
  gate: Element | null,
  setDrawWorld: (active: boolean) => void,
) {
  ScrollTrigger.create({
    trigger: hero,
    start: "top bottom",
    end: "bottom top",
    onToggle: (self) => {
      setDrawWorld(self.isActive);
      gate?.classList.toggle("is-parked", !self.isActive);
    },
  });
}

function setupHeroMotionScrub(
  hero: HTMLElement,
  stage: HTMLElement | null,
  motion: Motion,
  getHeaderHeight: () => number,
) {
  gsap.to(motion, {
    focus: 1,
    scrollSpin: 0.4,
    loosen: 0.16,
    ease: "none",
    scrollTrigger: {
      trigger: hero,
      start: () => `top ${getHeaderHeight()}px`,
      endTrigger: stage ?? hero,
      end: "top 46%",
      scrub: true,
      invalidateOnRefresh: true,
    },
  });
}

function setupHeroCopyFade(hero: HTMLElement, getHeaderHeight: () => number) {
  const copy = hero.querySelector(".hero-copy");
  if (!copy) return;

  gsap.to(copy, {
    autoAlpha: 0,
    y: -28,
    ease: "none",
    scrollTrigger: {
      trigger: hero,
      start: () => `top ${getHeaderHeight()}px`,
      end: () => `+=${Math.max(240, hero.offsetHeight * 0.52)}`,
      scrub: true,
      invalidateOnRefresh: true,
    },
  });
}

function setupStageWorldFade(
  stage: HTMLElement,
  motion: Motion,
  desktop: boolean,
  getHeaderHeight: () => number,
) {
  gsap.to(motion, {
    alpha: 0,
    ease: "none",
    scrollTrigger: {
      trigger: stage,
      start: desktop ? "top 46%" : "top 86%",
      end: desktop ? () => `top ${getHeaderHeight()}px` : "top 40%",
      scrub: true,
      invalidateOnRefresh: true,
    },
  });
}

export function setupHeroScroll({
  scope,
  gate,
  motion,
  desktop,
  getHeaderHeight,
  setDrawWorld,
}: HeroScrollOptions) {
  const hero = scope.querySelector<HTMLElement>(".hero");
  const stage = scope.querySelector<HTMLElement>(".stage");

  if (hero) {
    setupHeroWorldVisibility(hero, gate, setDrawWorld);
    setupHeroMotionScrub(hero, stage, motion, getHeaderHeight);
    setupHeroCopyFade(hero, getHeaderHeight);
  }

  if (stage) {
    setupStageWorldFade(stage, motion, desktop, getHeaderHeight);
  }
}
