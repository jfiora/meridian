import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

import type { Motion } from "../world.ts";

export interface HeroScrollOptions {
  scope: HTMLElement;
  motion: Motion;
  desktop: boolean;
  getHeaderHeight: () => number;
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
  motion,
  desktop,
  getHeaderHeight,
}: HeroScrollOptions) {
  const hero = scope.querySelector<HTMLElement>(".hero");
  const stage = scope.querySelector<HTMLElement>(".stage");

  if (hero) {
    setupHeroMotionScrub(hero, stage, motion, getHeaderHeight);
    setupHeroCopyFade(hero, getHeaderHeight);
  }

  if (stage) {
    setupStageWorldFade(stage, motion, desktop, getHeaderHeight);
  }
}
