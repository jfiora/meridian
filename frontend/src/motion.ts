const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const pointer = matchMedia("(hover: hover) and (pointer: fine)");
const timers = getComputedStyle(document.documentElement);
const timing = (name: string) => Number.parseFloat(timers.getPropertyValue(`--motion-${name}`));
const ease = timers.getPropertyValue("--motion-out").trim();
const animations = new WeakMap<Element, Animation>();
const values = new WeakMap<HTMLElement, { current: bigint; frame: number; target: bigint }>();

export function animateMotion(element: Element, frames: Keyframe[], duration: string) {
  animations.get(element)?.cancel();
  if (reduced.matches || document.hidden) return;
  const animation = element.animate(frames, { duration: timing(duration), easing: ease });
  animations.set(element, animation);
}

export function animateFigure(element: HTMLElement, value: bigint | undefined, format: (value: bigint) => string, animate = true) {
  const previous = values.get(element);
  if (previous) cancelAnimationFrame(previous.frame);
  if (value === undefined) {
    values.delete(element);
    element.textContent = "—";
    return;
  }
  const state = { current: value, frame: 0, target: value };
  values.set(element, state);
  if (!animate || !previous || previous.target === value || reduced.matches || document.hidden || !element.getClientRects().length) {
    element.textContent = format(value);
    return;
  }
  const from = previous.current;
  const start = performance.now();
  const step = (now: number) => {
    const elapsed = Math.min(1, (now - start) / timing("figure"));
    if (elapsed === 1 || reduced.matches || document.hidden || !element.isConnected) {
      element.textContent = format(value);
      state.current = value;
      return;
    }
    const fraction = BigInt(Math.round((1 - (1 - elapsed) ** 3) * 10_000));
    state.current = from + (value - from) * fraction / 10_000n;
    element.textContent = format(state.current);
    state.frame = requestAnimationFrame(step);
  };
  state.frame = requestAnimationFrame(step);
}

export function captureLayout(elements: Iterable<HTMLElement>, key: (element: HTMLElement) => string) {
  const before = new Map<string, DOMRect>();
  if (!reduced.matches && !document.hidden) {
    for (const element of elements) if (!element.hidden) before.set(key(element), element.getBoundingClientRect());
  }
  return (after: Iterable<HTMLElement>) => {
    if (!before.size || reduced.matches) return;
    const positions = Array.from(after).filter(element => !element.hidden).map(element => {
      animations.get(element)?.cancel();
      return element;
    }).map(element => ({ element, previous: before.get(key(element)), next: element.getBoundingClientRect() }));
    for (const { element, previous, next } of positions) {
      if (!previous || !previous.width || !next.width) continue;
      const x = previous.left - next.left;
      const y = previous.top - next.top;
      if (Math.abs(x) + Math.abs(y) < 1) continue;
      animateMotion(element, [{ translate: `${x}px ${y}px` }, { translate: "0 0" }], "layout");
    }
  };
}

export function setupIndicator(group: HTMLElement, activeSelector: string) {
  const indicator = document.createElement("span");
  indicator.className = "motion-indicator";
  indicator.setAttribute("aria-hidden", "true");
  group.prepend(indicator);
  group.classList.add("has-indicator");
  let frame = 0;
  const update = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const active = group.querySelector<HTMLElement>(activeSelector);
      if (!active || !active.offsetWidth) return;
      const x = active.offsetLeft;
      const y = active.offsetTop;
      indicator.style.width = `${active.offsetWidth}px`;
      indicator.style.height = `${active.offsetHeight}px`;
      indicator.style.translate = `${x}px ${y}px`;
      indicator.classList.add("is-positioned");
    });
  };
  new ResizeObserver(update).observe(group);
  new MutationObserver(update).observe(group, { subtree: true, attributes: true, attributeFilter: ["aria-current", "aria-pressed"] });
  void document.fonts.ready.then(update);
  update();
}

export function setupMotion() {
  setupIndicator(document.querySelector<HTMLElement>(".top-nav")!, '[aria-current="page"]');
  setupIndicator(document.getElementById("activity-filters")!, '[aria-pressed="true"]');
  setupIndicator(document.getElementById("mobile-note-filters")!, '[aria-pressed="true"]');

  document.addEventListener("keydown", event => {
    if (event.repeat || (event.key !== "Enter" && event.key !== " ")) return;
    if (!(event.target instanceof HTMLButtonElement) || event.target.disabled) return;
    animateMotion(event.target, [{ scale: ".978" }, { scale: "1.003", offset: .72 }, { scale: "1" }], "button");
  });

  // Keep the button's hit box still. Only its label is attracted to the pointer.
  const cta = document.getElementById("open-create")!;
  const label = cta.querySelector<HTMLElement>("span")!;
  const reset = () => { label.style.translate = ""; };
  cta.addEventListener("pointermove", event => {
    if (!pointer.matches || reduced.matches || event.pointerType !== "mouse") return;
    const box = cta.getBoundingClientRect();
    const x = (event.clientX - box.left - box.width / 2) / box.width;
    const y = (event.clientY - box.top - box.height / 2) / box.height;
    label.style.translate = `${x * 8}px ${y * 8}px`;
  });
  cta.addEventListener("pointerleave", reset);
  reduced.addEventListener("change", reset);

}
