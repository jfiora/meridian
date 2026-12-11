import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { type RefObject } from "react";

import { createMotion, mountWorld } from "./world.ts";

gsap.registerPlugin(useGSAP, ScrollTrigger);

const HEADER = 88;

export function useStory(root: RefObject<HTMLDivElement | null>) {
  useGSAP(
    () => {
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

          if (reduce) {
            document.documentElement.classList.remove("is-loading");
            gate?.setAttribute("hidden", "");
            return;
          }

          const canvas = scope.querySelector("canvas.world");
          if (!(canvas instanceof HTMLCanvasElement)) return;

          scope.classList.add("has-world");
          const world = mountWorld(canvas, desktop ? 1900 : 800);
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
          lenis.stop();

          gsap.to(motion, { coast: Math.PI * 2, duration: 110, repeat: -1, ease: "none" });

          const onClick = (event: Event) => {
            if (!(event.target instanceof Element)) return;
            if (event instanceof MouseEvent && event.button !== 0) return;
            if (event instanceof MouseEvent && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) {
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
            lenis.scrollTo(target, { offset: -HEADER });
          };
          scope.addEventListener("click", onClick);

          const figure = scope.querySelector(".gate-figure");
          const reading = { deg: 180 };
          const hash = window.location.hash;

          const finishGate = () => {
            document.documentElement.classList.remove("is-loading");
            gate?.classList.add("is-open");
            gate?.setAttribute("aria-hidden", "true");
            if (document.activeElement instanceof HTMLElement && gate?.contains(document.activeElement)) {
              document.activeElement.blur();
            }
            lenis.resize();
            ScrollTrigger.refresh();
            lenis.start();
            if (hash && hash !== "#") {
              const target = document.querySelector(hash);
              if (target instanceof HTMLElement) lenis.scrollTo(target, { offset: -HEADER });
            }
          };

          const intro = gsap.timeline({ defaults: { ease: "power3.inOut" }, onComplete: finishGate });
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
            .from(".hero-copy > *", { autoAlpha: 0, y: 28, duration: 0.8, stagger: 0.1, ease: "power3.out" }, 3.75);

          const skip = () => {
            if (intro.progress() < 1) intro.progress(1);
          };
          const skipButton = scope.querySelector(".gate-skip");
          skipButton?.addEventListener("click", skip);
          const onKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") skip();
          };
          window.addEventListener("keydown", onKey);

          const onResize = () => {
            world.resize();
            ScrollTrigger.refresh();
          };
          window.addEventListener("resize", onResize);

          const hero = scope.querySelector(".hero");
          const stage = scope.querySelector(".stage");
          if (hero) {
            gsap.to(motion, {
              focus: 1,
              scrollSpin: 0.4,
              loosen: 0.16,
              ease: "none",
              scrollTrigger: {
                trigger: hero,
                start: "top top",
                endTrigger: stage ?? hero,
                end: "top 46%",
                scrub: 1,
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
                  start: "top top",
                  end: "bottom 55%",
                  scrub: true,
                },
              });
            }
          }

          gsap.to(motion, {
            alpha: 0,
            ease: "none",
            scrollTrigger: {
              trigger: stage,
              start: "top 46%",
              end: `top ${HEADER}px`,
              scrub: true,
            },
          });

          const steps = gsap.utils.toArray<HTMLElement>(".step", scope);
          const fill = scope.querySelector(".track-fill");
          const peak = scope.querySelector(".peak");
          const track = scope.querySelector(".track");
          const stageSpin = scope.querySelector(".stage-orbit .orbits-spin");

          if (desktop && stage && steps.length && fill && peak && track) {
            stage.classList.add("is-story");
            const n = steps.length;
            const slice = 1 / n;
            const fade = slice * 0.38;
            const story = gsap.timeline({
              defaults: { ease: "none" },
              scrollTrigger: {
                trigger: stage,
                start: `top ${HEADER}px`,
                end: "+=680%",
                pin: true,
                scrub: 1.4,
                anticipatePin: 1,
                invalidateOnRefresh: true,
              },
            });
            steps.forEach((el, i) => story.set(el, { autoAlpha: i === 0 ? 1 : 0 }, 0));
            steps.forEach((el, i) => {
              const start = i * slice;
              const end = (i + 1) * slice;
              if (i > 0) story.to(el, { autoAlpha: 1, duration: fade, immediateRender: false }, start);
              if (i < n - 1) story.to(el, { autoAlpha: 0, duration: fade, immediateRender: false }, end);
            });
            if (stageSpin) {
              const moves = [
                { scale: 1.14, rotation: 14 },
                { scale: 1.02, rotation: 46 },
                { scale: 0.84, rotation: 84 },
                { scale: 1.12, rotation: 126 },
                { scale: 0.96, rotation: 180 },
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
            }
            story.fromTo(fill, { scaleY: slice }, { scaleY: 1, duration: 1, immediateRender: false }, 0);
            story.fromTo(
              peak,
              { y: 0, xPercent: -50 },
              {
                y: () => Math.max(0, (track as HTMLElement).offsetHeight - 16),
                xPercent: -50,
                duration: 1,
                immediateRender: false,
              },
              0,
            );
          } else {
            steps.forEach((el) => {
              gsap.from(el, {
                autoAlpha: 0,
                y: 24,
                duration: 0.7,
                ease: "power2.out",
                scrollTrigger: { trigger: el, start: "top 88%" },
              });
            });
          }

          const terms = scope.querySelector("#limits");
          if (terms) {
            const rule = terms.querySelector(".terms-rule-fill");
            const heading = terms.querySelector(".band-intro");
            if (heading) {
              const intro = gsap.timeline({
                scrollTrigger: { trigger: heading, start: "top 82%" },
              });
              intro
                .from(heading.querySelector(".eyebrow"), { autoAlpha: 0, y: 10, duration: 0.45, ease: "power2.out" })
                .from(heading.querySelector("h2"), { autoAlpha: 0, y: 22, duration: 0.7, ease: "power3.out" }, 0.08);
              if (rule) intro.from(rule, { scaleX: 0, duration: 0.9, ease: "power2.inOut" }, 0.2);
            }

            const ledger = terms.querySelector(".ledger");
            if (ledger) {
              gsap
                .timeline({ scrollTrigger: { trigger: ledger, start: "top 80%" } })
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

            const roles = scope.querySelector("#roles .roles");
            if (roles) {
              gsap.from(roles.querySelectorAll("li"), {
                autoAlpha: 0,
                y: 20,
                duration: 0.65,
                stagger: 0.12,
                ease: "power2.out",
                scrollTrigger: { trigger: roles, start: "top 80%" },
              });
            }

            const channels = scope.querySelector("#app .channels");
            if (channels) {
              gsap.from(channels.querySelectorAll(".channel"), {
                autoAlpha: 0,
                y: 18,
                duration: 0.6,
                stagger: 0.1,
                ease: "power2.out",
                scrollTrigger: { trigger: channels, start: "top 82%" },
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
                scrollTrigger: { trigger: records, start: "top 84%" },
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
                scrollTrigger: { trigger: later, start: "top 86%" },
              });
            }

            const risks = terms.querySelector(".risks");
            if (risks) {
              const riskIn = gsap.timeline({
                scrollTrigger: { trigger: risks, start: "top 84%" },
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

          return () => {
            document.documentElement.classList.remove("is-loading");
            scope.classList.remove("has-world");
            stage?.classList.remove("is-story");
            scope.removeEventListener("click", onClick);
            skipButton?.removeEventListener("click", skip);
            window.removeEventListener("keydown", onKey);
            window.removeEventListener("resize", onResize);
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
