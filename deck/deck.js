/* Meridian Pitch Deck — Directional GSAP choreography + Landing 3D particle globe. */

(function () {
  const gsap = window.gsap;
  if (!gsap) {
    document.documentElement.classList.remove("js");
    return;
  }

  const deckEl = document.querySelector(".deck");
  const slides = Array.from(document.querySelectorAll(".slide"));
  const total = slides.length;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const currentEl = document.querySelector("[data-current]");
  const totalEl = document.querySelector("[data-total]");
  const prevBtn = document.querySelector("[data-prev]");
  const nextBtn = document.querySelector("[data-next]");
  const progressEl = document.querySelector("[data-progress]");
  const canvasEl = document.querySelector("canvas.hero-world");

  const CARD_SELECTOR = [
    ".hero-highlight",
    ".icp-pair > *",
    ".shock li",
    ".miss li",
    ".path li",
    ".figures li",
    ".tiles li",
    ".fee-card",
    ".two-col > .panel",
    ".gtm-phases li",
    ".beats li",
    ".close-links > *",
  ].join(", ");

  let current = -1;
  let activeTimeline = null;

  totalEl.textContent = pad(total);

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  function clampIndex(index) {
    return Math.max(0, Math.min(total - 1, index));
  }

  function indexFromHash() {
    const n = Number(String(location.hash || "").replace("#", ""));
    if (!Number.isInteger(n) || n < 1 || n > total) return 0;
    return n - 1;
  }

  function formatCount(el, value) {
    const decimals = Number(el.dataset.decimals || 0);
    const prefix = el.dataset.prefix || "";
    const suffix = el.dataset.suffix || "";
    const useComma = el.dataset.comma === "true";

    let formatted = decimals > 0 ? value.toFixed(decimals) : String(Math.round(value));
    if (useComma) {
      const parts = formatted.split(".");
      parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
      formatted = parts.join(".");
    }
    return prefix + formatted + suffix;
  }

  /* ── Landing Three.js Particle Globe (Hero Slide) ───────────────────── */

  const heroWorld = (function initHeroWorld() {
    if (!canvasEl || !window.MeridianWorld) {
      return { setVisible: () => {}, pulseSpin: () => {} };
    }

    const { createMotion, mountWorld } = window.MeridianWorld;
    const isDesktop = () => window.innerWidth >= 900;
    const world = mountWorld(canvasEl, isDesktop() ? 2200 : 900);
    const motion = createMotion();

    // Docked Hero state matching landing after gate intro completes
    motion.gather = 1;
    motion.spin = -Math.PI / 2;
    motion.meridian = 1;
    motion.open = 1;
    motion.dock = 1;
    motion.alpha = 1;
    motion.compact = isDesktop() ? 0 : 1;

    world.resize();

    let visible = true;
    let tickerActive = false;

    const paint = () => {
      if (!visible && motion.alpha < 0.01) return;
      try {
        world.draw(motion);
      } catch {
        /* ignore single frame errors */
      }
    };

    const startTicker = () => {
      if (tickerActive) return;
      tickerActive = true;
      gsap.ticker.add(paint);
    };

    const stopTicker = () => {
      if (!tickerActive) return;
      tickerActive = false;
      gsap.ticker.remove(paint);
    };

    if (!reduce) {
      gsap.to(motion, {
        coast: Math.PI * 2,
        duration: 110,
        repeat: -1,
        ease: "none",
      });
    }

    paint();
    startTicker();

    window.addEventListener("resize", () => {
      motion.compact = isDesktop() ? 0 : 1;
      world.resize();
      paint();
    });

    return {
      pulseSpin() {
        if (reduce) return;
        gsap.to(motion, {
          scrollSpin: motion.scrollSpin + 0.36,
          duration: 0.95,
          ease: "power3.out",
          overwrite: "auto",
        });
      },
      setVisible(show, animate) {
        visible = show;
        gsap.killTweensOf(motion, "alpha");
        gsap.killTweensOf(canvasEl);

        if (show) {
          startTicker();
          if (!animate || reduce) {
            motion.alpha = 1;
            gsap.set(canvasEl, { autoAlpha: 1 });
            paint();
          } else {
            gsap.to(motion, { alpha: 1, duration: 0.55, ease: "power2.out" });
            gsap.to(canvasEl, { autoAlpha: 1, duration: 0.45, ease: "power2.out" });
          }
        } else {
          if (!animate || reduce) {
            motion.alpha = 0;
            gsap.set(canvasEl, { autoAlpha: 0 });
            paint();
            stopTicker();
          } else {
            gsap.to(motion, {
              alpha: 0,
              duration: 0.28,
              ease: "power2.out",
              onComplete: () => {
                if (!visible) stopTicker();
              },
            });
            gsap.to(canvasEl, { autoAlpha: 0, duration: 0.28, ease: "power2.out" });
          }
        }
      },
    };
  })();

  /* ── Slide State Helpers ────────────────────────────────────────────── */

  function setChrome(index) {
    currentEl.textContent = pad(index + 1);
    deckEl.dataset.scene = slides[index].dataset.layout || "";
    prevBtn.disabled = index === 0;
    nextBtn.disabled = index === total - 1;

    slides.forEach((slide, i) => {
      slide.setAttribute("aria-hidden", i === index ? "false" : "true");
    });

    gsap.to(progressEl, {
      scaleX: (index + 1) / total,
      duration: reduce ? 0 : 0.42,
      ease: "power3.out",
      overwrite: "auto",
    });
  }

  function settleElements(slide) {
    const bits = slide.querySelectorAll("[data-animate]");
    const cards = slide.querySelectorAll(CARD_SELECTOR);
    const matrixCells = slide.querySelectorAll(".matrix > *");
    const pops = slide.querySelectorAll("[data-pop]");
    const draws = slide.querySelectorAll("[data-draw]");
    const splitBars = slide.querySelectorAll(".split-bar");
    const chartAreas = slide.querySelectorAll(".chart-area");
    const counters = slide.querySelectorAll("[data-count]");

    gsap.set(bits, { opacity: 1, y: 0, x: 0, clearProps: "transform" });
    if (cards.length) gsap.set(cards, { opacity: 1, y: 0, scale: 1, clearProps: "transform" });
    if (matrixCells.length) gsap.set(matrixCells, { opacity: 1, y: 0, clearProps: "transform" });
    if (pops.length) gsap.set(pops, { opacity: 1, scale: 1, clearProps: "transform" });
    if (splitBars.length) gsap.set(splitBars, { scaleX: 1, clearProps: "transform" });
    if (chartAreas.length) gsap.set(chartAreas, { opacity: 1 });

    draws.forEach((path) => {
      const len = typeof path.getTotalLength === "function" ? path.getTotalLength() : 0;
      if (len) {
        gsap.set(path, { strokeDasharray: len, strokeDashoffset: 0 });
      }
    });

    counters.forEach((el) => {
      const target = Number(el.dataset.count);
      if (!Number.isNaN(target)) {
        el.textContent = formatCount(el, target);
      }
    });
  }

  function hideSlideImmediately(slide) {
    slide.classList.remove("is-active");
    gsap.set(slide, { autoAlpha: 0, x: 0, y: 0, scale: 1, zIndex: 1, clearProps: "transform" });
    settleElements(slide);
  }

  function prepareIncoming(slide, dir) {
    const bits = slide.querySelectorAll("[data-animate]");
    const cards = slide.querySelectorAll(CARD_SELECTOR);
    const matrixCells = slide.querySelectorAll(".matrix > *");
    const htmlPops = slide.querySelectorAll(":not(svg) > [data-pop], li [data-pop]");
    const svgPops = slide.querySelectorAll("svg [data-pop]");
    const draws = slide.querySelectorAll("[data-draw]");
    const splitBars = slide.querySelectorAll(".split-bar");
    const chartAreas = slide.querySelectorAll(".chart-area");

    gsap.set(bits, { opacity: 0, y: 16, x: dir * 12 });
    if (cards.length) {
      gsap.set(cards, { opacity: 0, y: 20, scale: 0.965 });
    }
    if (matrixCells.length) {
      gsap.set(matrixCells, { opacity: 0, y: 8 });
    }
    if (htmlPops.length) {
      gsap.set(htmlPops, { opacity: 0, scale: 0.68, transformOrigin: "50% 50%" });
    }
    if (svgPops.length) {
      gsap.set(svgPops, { opacity: 0 });
    }
    if (splitBars.length) {
      gsap.set(splitBars, { scaleX: 0, transformOrigin: "left center" });
    }
    if (chartAreas.length) {
      gsap.set(chartAreas, { opacity: 0 });
    }
    draws.forEach((path) => {
      const len = typeof path.getTotalLength === "function" ? path.getTotalLength() : 0;
      if (len) {
        gsap.set(path, { strokeDasharray: len, strokeDashoffset: len });
      }
    });
  }

  function show(index, animate) {
    index = clampIndex(index);
    if (index === current) return;

    const prevIndex = current;
    const prevSlide = prevIndex >= 0 ? slides[prevIndex] : null;
    const nextSlide = slides[index];
    const dir = prevIndex < 0 ? 1 : index > prevIndex ? 1 : -1;
    current = index;

    if (activeTimeline) {
      activeTimeline.kill();
      activeTimeline = null;
    }

    slides.forEach((slide) => {
      if (slide !== nextSlide && slide !== prevSlide) {
        hideSlideImmediately(slide);
      }
    });

    if (location.hash !== "#" + (index + 1)) {
      history.replaceState(null, "", "#" + (index + 1));
    }

    setChrome(index);
    heroWorld.setVisible(index === 0, animate);
    if (index === 0 && prevIndex > 0) {
      heroWorld.pulseSpin();
    }

    if (!animate || reduce) {
      if (prevSlide && prevSlide !== nextSlide) hideSlideImmediately(prevSlide);
      nextSlide.classList.add("is-active");
      gsap.set(nextSlide, { autoAlpha: 1, x: 0, y: 0, scale: 1, zIndex: 2, clearProps: "transform" });
      settleElements(nextSlide);
      return;
    }

    prepareIncoming(nextSlide, dir);
    nextSlide.classList.add("is-active");
    gsap.set(nextSlide, {
      autoAlpha: 0,
      x: prevSlide ? dir * 36 : 0,
      scale: prevSlide ? 0.988 : 1,
      zIndex: 2,
    });

    const tl = gsap.timeline({
      defaults: { ease: "power3.out" },
      onComplete: () => {
        if (prevSlide && prevSlide !== nextSlide) {
          hideSlideImmediately(prevSlide);
        }
        activeTimeline = null;
      },
    });
    activeTimeline = tl;

    // 1. Directional glide out of outgoing slide
    if (prevSlide && prevSlide !== nextSlide) {
      prevSlide.classList.remove("is-active");
      gsap.set(prevSlide, { zIndex: 1 });
      tl.to(
        prevSlide,
        {
          autoAlpha: 0,
          x: -dir * 34,
          scale: 0.985,
          duration: 0.22,
          ease: "power2.in",
          onComplete: () => hideSlideImmediately(prevSlide),
        },
        0,
      );
    }

    // 2. Directional glide in of incoming slide
    const enterStart = prevSlide ? 0.08 : 0;
    tl.to(
      nextSlide,
      {
        autoAlpha: 1,
        x: 0,
        scale: 1,
        duration: 0.42,
        ease: "power3.out",
        clearProps: "transform",
      },
      enterStart,
    );

    // 3. Stagger primary copy blocks
    const bits = nextSlide.querySelectorAll("[data-animate]");
    if (bits.length) {
      tl.to(
        bits,
        {
          opacity: 1,
          y: 0,
          x: 0,
          duration: 0.44,
          stagger: 0.055,
          ease: "power3.out",
          clearProps: "transform",
        },
        enterStart + 0.04,
      );
    }

    // 4. Stagger individual cards, highlights & list items
    const cards = nextSlide.querySelectorAll(CARD_SELECTOR);
    if (cards.length) {
      tl.to(
        cards,
        {
          opacity: 1,
          y: 0,
          scale: 1,
          duration: 0.46,
          stagger: 0.055,
          ease: "power3.out",
          clearProps: "transform",
        },
        enterStart + 0.14,
      );
    }

    // 5. Cascade competition matrix cells crisply
    const matrixCells = nextSlide.querySelectorAll(".matrix > *");
    if (matrixCells.length) {
      tl.to(
        matrixCells,
        {
          opacity: 1,
          y: 0,
          duration: 0.28,
          stagger: 0.011,
          ease: "power2.out",
          clearProps: "transform",
        },
        enterStart + 0.14,
      );
    }

    // 6. Unfold closing split bar left-to-right
    const splitBars = nextSlide.querySelectorAll(".split-bar");
    if (splitBars.length) {
      tl.to(
        splitBars,
        {
          scaleX: 1,
          duration: 0.65,
          ease: "power3.out",
          clearProps: "transform",
        },
        enterStart + 0.22,
      );
    }

    // 7. Draw SVG arcs & exponential curves
    const draws = nextSlide.querySelectorAll("[data-draw]");
    if (draws.length) {
      tl.to(
        draws,
        {
          strokeDashoffset: 0,
          duration: 0.65,
          ease: "power2.inOut",
        },
        enterStart + 0.14,
      );
    }

    // 8. Fade in shaded area under exponential chart curve
    const chartAreas = nextSlide.querySelectorAll(".chart-area");
    if (chartAreas.length) {
      tl.to(
        chartAreas,
        {
          opacity: 1,
          duration: 0.6,
          ease: "power2.out",
        },
        enterStart + 0.28,
      );
    }

    // 9. Pop HTML step nodes & reveal SVG chart dots without origin drift
    const htmlPops = nextSlide.querySelectorAll(":not(svg) > [data-pop], li [data-pop]");
    if (htmlPops.length) {
      tl.to(
        htmlPops,
        {
          opacity: 1,
          scale: 1,
          duration: 0.34,
          stagger: 0.05,
          ease: "back.out(1.8)",
          clearProps: "transform",
        },
        enterStart + 0.18,
      );
    }

    const svgPops = nextSlide.querySelectorAll("svg [data-pop]");
    if (svgPops.length) {
      tl.to(
        svgPops,
        {
          opacity: 1,
          duration: 0.22,
          stagger: 0.022,
          ease: "power2.out",
        },
        enterStart + 0.24,
      );
    }

    // 10. Smooth tabular count-up on headline metrics
    const counters = nextSlide.querySelectorAll("[data-count]");
    counters.forEach((el, idx) => {
      const target = Number(el.dataset.count);
      if (Number.isNaN(target)) return;
      const proxy = { val: target * 0.2 };
      el.textContent = formatCount(el, proxy.val);
      tl.to(
        proxy,
        {
          val: target,
          duration: 0.68,
          ease: "power2.out",
          onUpdate: () => {
            el.textContent = formatCount(el, proxy.val);
          },
          onComplete: () => {
            el.textContent = formatCount(el, target);
          },
        },
        enterStart + 0.16 + idx * 0.04,
      );
    });
  }

  function step(delta) {
    show(current + delta, true);
  }

  /* ── Controls ───────────────────────────────────────────────────────── */

  document.addEventListener("keydown", (event) => {
    const tag = event.target && event.target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "A") return;

    if (["ArrowRight", "ArrowDown", "PageDown", " "].includes(event.key)) {
      event.preventDefault();
      step(1);
    } else if (["ArrowLeft", "ArrowUp", "PageUp"].includes(event.key)) {
      event.preventDefault();
      step(-1);
    } else if (event.key === "Home") {
      event.preventDefault();
      show(0, true);
    } else if (event.key === "End") {
      event.preventDefault();
      show(total - 1, true);
    }
  });

  prevBtn.addEventListener("click", () => step(-1));
  nextBtn.addEventListener("click", () => step(1));

  deckEl.addEventListener("click", (event) => {
    if (event.target.closest("a, button")) return;
    const x = event.clientX / window.innerWidth;
    if (x > 0.8) step(1);
    else if (x < 0.14) step(-1);
  });

  let touchX = null;
  document.addEventListener(
    "touchstart",
    (event) => {
      touchX = event.changedTouches[0].clientX;
    },
    { passive: true },
  );
  document.addEventListener(
    "touchend",
    (event) => {
      if (touchX == null) return;
      const dx = event.changedTouches[0].clientX - touchX;
      touchX = null;
      if (Math.abs(dx) < 48) return;
      step(dx < 0 ? 1 : -1);
    },
    { passive: true },
  );

  window.addEventListener("hashchange", () => {
    const next = indexFromHash();
    if (next !== current) show(next, !reduce);
  });

  /* ── Boot ───────────────────────────────────────────────────────────── */

  gsap.set(slides, { autoAlpha: 0 });
  gsap.set(progressEl, { scaleX: 0, transformOrigin: "left center" });

  show(indexFromHash(), !reduce);
})();
