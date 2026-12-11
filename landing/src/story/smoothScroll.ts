import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";

export interface SmoothScrollController {
  lenis: Lenis;
  scrollToTarget: (target: HTMLElement) => void;
  getActiveNavTarget: () => HTMLElement | null;
  destroy: () => void;
}

function isPlainLeftClick(event: Event): boolean {
  if (!(event.target instanceof Element)) return false;
  if (!(event instanceof MouseEvent)) return true;
  if (event.button !== 0) return false;
  return !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);
}

function resolveHashTarget(event: Event): { id: string; target: HTMLElement } | null {
  if (!isPlainLeftClick(event) || !(event.target instanceof Element)) return null;
  const link = event.target.closest("a[href^='#']");
  if (!(link instanceof HTMLAnchorElement)) return null;
  const id = link.getAttribute("href");
  if (!id || id === "#") return null;
  const target = document.querySelector(id);
  if (!(target instanceof HTMLElement)) return null;
  return { id, target };
}

export function setupSmoothScroll(
  scope: HTMLElement,
  getHeaderHeight: () => number,
  onBeforeNavigate: () => void,
): SmoothScrollController {
  const lenis = new Lenis({ duration: 0.75, smoothWheel: true });
  lenis.on("scroll", ScrollTrigger.update);

  const tick = (time: number) => lenis.raf(time * 1000);
  gsap.ticker.add(tick);
  gsap.ticker.lagSmoothing(0);

  let activeNavTarget: HTMLElement | null = null;

  const scrollToTarget = (target: HTMLElement) => {
    const margin = parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
    const offset = -(getHeaderHeight() - margin);
    activeNavTarget = target;
    lenis.scrollTo(target, {
      offset,
      onComplete: () => {
        activeNavTarget = null;
      },
    });
  };

  const onClick = (event: Event) => {
    const resolved = resolveHashTarget(event);
    if (!resolved) return;
    event.preventDefault();
    history.pushState(null, "", resolved.id);
    onBeforeNavigate();
    scrollToTarget(resolved.target);
  };

  scope.addEventListener("click", onClick);

  return {
    lenis,
    scrollToTarget,
    getActiveNavTarget: () => activeNavTarget,
    destroy: () => {
      scope.removeEventListener("click", onClick);
      gsap.ticker.remove(tick);
      lenis.destroy();
    },
  };
}
