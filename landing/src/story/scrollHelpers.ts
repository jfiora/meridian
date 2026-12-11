import type { ScrollTrigger } from "gsap/ScrollTrigger";

const DEFAULT_HEADER_HEIGHT = 88;

export function createHeaderHeightReader(scope: HTMLElement): () => number {
  const headerEl = scope.querySelector<HTMLElement>(".site-header");
  return () => headerEl?.offsetHeight || DEFAULT_HEADER_HEIGHT;
}

export function revealTrigger(trigger: Element, start = "top 85%"): ScrollTrigger.Vars {
  return {
    trigger,
    start,
    end: "bottom top",
    toggleActions: "play complete none none",
    fastScrollEnd: true,
    onRefresh: (self) => {
      if (self.progress >= 1) {
        self.animation?.progress(1);
      } else if (self.isActive) {
        self.animation?.play();
      }
    },
  };
}
