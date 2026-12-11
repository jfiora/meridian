import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { type RefObject } from "react";

import { createMotion, mountWorld } from "./world.ts";

gsap.registerPlugin(useGSAP, ScrollTrigger);

const DEFAULT_HEADER = 88;

function revealTrigger(trigger: Element, start = "top 85%"): ScrollTrigger.Vars {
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

export function useStory(root: RefObject<HTMLDivElement | null>) {
  useGSAP(
    () => {
      let hasEntered = false;
      let storySettled = false;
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

          const { desktop, reduce } = ctx.conditions ?? {};
          const gate = scope.querySelector(".gate");
          const headerEl = scope.querySelector<HTMLElement>(".site-header");
          const getHeaderHeight = () => headerEl?.offsetHeight || DEFAULT_HEADER;

          if (reduce) {
            hasEntered = true;
            document.documentElement.classList.remove("is-loading");
            document.documentElement.classList.add("is-revealed");
            gate?.setAttribute("hidden", "");
            gsap.set(".hero-copy > *", { clearProps: "all" });
            return;
          }

          const canvas = scope.querySelector("canvas.world");
          if (!(canvas instanceof HTMLCanvasElement)) return;

          scope.classList.add("has-world");
          const world = mountWorld(canvas, desktop ? 2200 : 900);
          const motion = createMotion();
          motion.compact = desktop ? 0 : 1;
          world.resize();

          const paint = () => {
            try {
              world.draw(motion);
              gate?.classList.toggle("is-cursor", motion.alpha < 0.08);
            } catch {
              /* a bad frame must not stop the scroll ticker */
            }
          };

          const lenis = new Lenis({ duration: 1.05, smoothWheel: true });
          lenis.on("scroll", ScrollTrigger.update);
          const tick = (time: number) => lenis.raf(time * 1000);
          gsap.ticker.add(tick);
          gsap.ticker.add(paint);
          gsap.ticker.lagSmoothing(0);

          const coastTween = gsap.to(motion, {
            coast: Math.PI * 2,
            duration: 110,
            repeat: -1,
            ease: "none",
          });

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
            if (!(event.target instanceof Element)) return;
            if (event instanceof MouseEvent && event.button !== 0) return;
            if (
              event instanceof MouseEvent &&
              (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
            ) {
              return;
            }
            const link = event.target.closest("a[href^='#']");
            if (!(link instanceof HTMLAnchorElement)) return;
            const id = link.getAttribute("href");
            if (!id || id === "#") return;
            const target = document.querySelector(id);
            if (!(target instanceof HTMLElement)) return;
            event.preventDefault();
            history.pushState(null, "", id);
            if (intro && intro.progress() < 1) skip();
            scrollToTarget(target);
          };
          scope.addEventListener("click", onClick);

          const figure = scope.querySelector(".gate-figure");
          const reading = { deg: 180 };
          const hash = window.location.hash;
          const skipButton = scope.querySelector(".gate-skip");

          const finishGate = () => {
            hasEntered = true;
            document.documentElement.classList.remove("is-loading");
            document.documentElement.classList.add("is-revealed");
            gate?.classList.add("is-open");
            gate?.setAttribute("aria-hidden", "true");
            if (
              document.activeElement instanceof HTMLElement &&
              gate?.contains(document.activeElement)
            ) {
              document.activeElement.blur();
            }
            lenis.resize();
            ScrollTrigger.refresh();
            lenis.start();
            if (hash && hash !== "#") {
              const target = document.querySelector(hash);
              if (target instanceof HTMLElement) {
                scrollToTarget(target);
              }
            }
          };

          let intro: gsap.core.Timeline | undefined;
          let skip = () => {};
          let onKey = (_event: KeyboardEvent) => {};

          if (hasEntered) {
            // Returning from a responsive matchMedia switch: keep the docked hero state without replaying the gate.
            motion.gather = 1;
            motion.spin = -Math.PI / 2;
            motion.meridian = 1;
            motion.open = 1;
            motion.dock = 1;
            gsap.set([".gate-copy", ".gate-skip", ".gate-veil"], { autoAlpha: 0 });
            gsap.set(".hero-copy > *", { autoAlpha: 1, y: 0 });
            finishGate();
          } else {
            lenis.stop();
            document.documentElement.classList.add("is-loading");
            gsap.set(".hero-copy > *", { autoAlpha: 0, y: 28 });
            document.documentElement.classList.add("is-revealed");

            intro = gsap.timeline({
              defaults: { ease: "power3.inOut" },
              onComplete: finishGate,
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

            skip = () => {
              if (intro && intro.progress() < 1) intro.progress(1);
            };
            skipButton?.addEventListener("click", skip);
            onKey = (event: KeyboardEvent) => {
              if (event.key === "Escape") skip();
            };
            window.addEventListener("keydown", onKey);
          }

          const onResize = () => {
            world.resize();
            ScrollTrigger.refresh();
          };
          window.addEventListener("resize", onResize);

          const hero = scope.querySelector<HTMLElement>(".hero");
          const stage = scope.querySelector<HTMLElement>(".stage");
          if (hero) {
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
                scrub: 1,
                invalidateOnRefresh: true,
              },
            });

            const copy = hero.querySelector(".hero-copy");
            if (copy) {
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
          }

          if (stage) {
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

          const steps = gsap.utils.toArray<HTMLElement>(".step", scope);
          const fill = scope.querySelector(".track-fill");
          const peak = scope.querySelector(".peak");
          const track = scope.querySelector<HTMLElement>(".track");
          const stageSpin = scope.querySelector(".stage-orbit .orbits-spin");

          if (desktop && stage && steps.length && fill && peak && track) {
            const lifeList = stage.querySelector<HTMLElement>(".life");

            const settleStory = () => {
              if (storySettled) return;
              storySettled = true;

              const anchor =
                scope.querySelector<HTMLElement>("#roles") ??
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

              if (activeNavTarget) {
                ScrollTrigger.refresh();
                scrollToTarget(activeNavTarget);
              } else {
                if (anchor) {
                  const anchorAfterTop = anchor.getBoundingClientRect().top;
                  const corrected = Math.max(0, window.scrollY + (anchorAfterTop - anchorBeforeTop));
                  window.scrollTo(0, corrected);
                  lenis.scrollTo(corrected, { immediate: true, force: true });
                }
                ScrollTrigger.refresh();
              }
            };

            let story: gsap.core.Timeline | undefined;
            let storyST: ScrollTrigger | undefined;

            if (storySettled) {
              stage.classList.remove("is-story");
              stage.classList.add("is-settled");
              gsap.set(steps, { clearProps: "all" });
            } else {
              stage.classList.add("is-story");
              const n = steps.length;
              // Phase 1 (0..0.72): step through all 6 items cleanly.
              // Phase 2 (0.74..0.96): smooth GSAP choreography settles all 6 steps into their full list in place.
              const storySpan = 0.72;
              const slice = storySpan / n;
              const fade = slice * 0.36;
              const finaleStart = 0.74;
              const finaleDur = 0.22;

              story = gsap.timeline({
                defaults: { ease: "none" },
                scrollTrigger: {
                  trigger: stage,
                  start: () => `top ${getHeaderHeight()}px`,
                  end: "+=230%",
                  pin: true,
                  scrub: 0.45,
                  anticipatePin: 1,
                  invalidateOnRefresh: true,
                  onLeave: () => {
                    settleStory();
                  },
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

              steps.forEach((el, i) => {
                story!.set(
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

              steps.forEach((el, i) => {
                const start = i * slice;
                const end = (i + 1) * slice;
                if (i > 0) {
                  story!.to(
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
                  story!.to(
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

              if (stageSpin) {
                const moves = [
                  { scale: 1.14, rotation: 14 },
                  { scale: 1.02, rotation: 46 },
                  { scale: 0.84, rotation: 84 },
                  { scale: 1.12, rotation: 126 },
                  { scale: 0.96, rotation: 172 },
                  { scale: 1.06, rotation: 216 },
                ];
                story.to(
                  stageSpin,
                  {
                    keyframes: moves.map((pose) => ({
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
                    duration: finaleDur,
                    ease: "power2.out",
                    immediateRender: false,
                  },
                  finaleStart,
                );
              }

              story.fromTo(
                fill,
                { scaleY: slice / storySpan },
                { scaleY: 1, duration: storySpan, immediateRender: false },
                0,
              );
              story.fromTo(
                peak,
                { y: 0, xPercent: -50 },
                {
                  y: () => Math.max(0, track.offsetHeight - 16),
                  xPercent: -50,
                  duration: storySpan,
                  immediateRender: false,
                },
                0,
              );

              // Phase 2 finale: track fades out, left border draws in, Step 6 glides to slot 06, Steps 1-5 cascade in.
              story.to(
                track,
                { autoAlpha: 0, duration: 0.06, ease: "power2.in", immediateRender: false },
                finaleStart,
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
                  finaleStart + 0.02,
                );
              }

              // Step 6 glides smoothly down into slot 06 first, then Steps 1..5 cascade cleanly above it with zero text overlap.
              const lastStep = steps[n - 1];
              story.to(
                lastStep,
                {
                  y: 0,
                  scale: 1,
                  duration: finaleDur * 0.52,
                  ease: "power2.inOut",
                  immediateRender: false,
                },
                finaleStart,
              );

              steps.slice(0, -1).forEach((el, i) => {
                const staggerAt = finaleStart + 0.08 + i * 0.022;
                story!.fromTo(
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
          } else {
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

          const roles = scope.querySelector("#roles .roles");
          if (roles) {
            gsap.from(roles.querySelectorAll("li"), {
              autoAlpha: 0,
              y: 20,
              duration: 0.65,
              stagger: 0.12,
              ease: "power2.out",
              scrollTrigger: revealTrigger(roles, "top 84%"),
            });
          }

          const terms = scope.querySelector("#limits");
          if (terms) {
            const rule = terms.querySelector(".terms-rule-fill");
            const heading = terms.querySelector(".band-intro");
            if (heading) {
              const introTerms = gsap.timeline({
                scrollTrigger: revealTrigger(heading, "top 84%"),
              });
              introTerms
                .from(heading.querySelector(".eyebrow"), {
                  autoAlpha: 0,
                  y: 10,
                  duration: 0.45,
                  ease: "power2.out",
                })
                .from(
                  heading.querySelector("h2"),
                  { autoAlpha: 0, y: 22, duration: 0.7, ease: "power3.out" },
                  0.08,
                );
              if (rule) introTerms.from(rule, { scaleX: 0, duration: 0.9, ease: "power2.inOut" }, 0.2);
            }

            const ledger = terms.querySelector(".ledger");
            if (ledger) {
              gsap
                .timeline({ scrollTrigger: revealTrigger(ledger, "top 82%") })
                .from(ledger.querySelectorAll(".ledger-rule"), {
                  scaleX: 0,
                  duration: 0.7,
                  stagger: 0.14,
                  ease: "power2.inOut",
                })
                .from(
                  ledger.querySelectorAll(".ledger-value"),
                  { autoAlpha: 0, y: 16, duration: 0.55, stagger: 0.14, ease: "power3.out" },
                  0.18,
                )
                .from(
                  ledger.querySelectorAll(".ledger-copy"),
                  { autoAlpha: 0, y: 10, duration: 0.45, stagger: 0.14, ease: "power2.out" },
                  0.3,
                );
            }

            const risks = terms.querySelector(".risks");
            if (risks) {
              const riskIn = gsap.timeline({
                scrollTrigger: revealTrigger(risks, "top 86%"),
              });
              riskIn
                .from(risks.querySelectorAll(".risk-rule"), {
                  scaleY: 0,
                  duration: 0.55,
                  stagger: 0.14,
                  ease: "power2.inOut",
                })
                .from(
                  risks.querySelectorAll(".risk-label"),
                  { autoAlpha: 0, y: 8, duration: 0.4, stagger: 0.14, ease: "power2.out" },
                  0.18,
                )
                .from(
                  risks.querySelectorAll(".risk-body"),
                  { autoAlpha: 0, y: 12, duration: 0.55, stagger: 0.14, ease: "power2.out" },
                  0.28,
                );
            }
          }

          const channels = scope.querySelector("#app .channels");
          if (channels) {
            gsap.from(channels.querySelectorAll(".channel"), {
              autoAlpha: 0,
              y: 18,
              duration: 0.6,
              stagger: 0.1,
              ease: "power2.out",
              scrollTrigger: revealTrigger(channels, "top 84%"),
            });
          }

          const records = scope.querySelector("#app .records");
          if (records) {
            gsap.from(records.querySelectorAll("li"), {
              autoAlpha: 0,
              y: 16,
              duration: 0.55,
              stagger: 0.08,
              ease: "power2.out",
              scrollTrigger: revealTrigger(records, "top 86%"),
            });
          }

          const later = scope.querySelector("#app .later");
          if (later) {
            gsap.from(later.querySelectorAll("li"), {
              autoAlpha: 0,
              y: 14,
              duration: 0.5,
              stagger: 0.1,
              ease: "power2.out",
              scrollTrigger: revealTrigger(later, "top 88%"),
            });
          }

          return () => {
            document.documentElement.classList.remove("is-loading", "is-revealed");
            scope.classList.remove("has-world");
            stage?.classList.remove("is-story", "is-settled");
            scope.removeEventListener("click", onClick);
            skipButton?.removeEventListener("click", skip);
            window.removeEventListener("keydown", onKey);
            window.removeEventListener("resize", onResize);
            intro?.kill();
            coastTween.kill();
            world.destroy();
            gsap.ticker.remove(paint);
            gsap.ticker.remove(tick);
            lenis.destroy();
          };
        },
      );
    },
    { scope: root },
  );
}
