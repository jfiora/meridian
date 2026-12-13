import gsap from "gsap";

import { revealTrigger } from "./scrollHelpers.ts";

export function setupRoomCuts(scope: HTMLElement) {
  gsap.utils.toArray<HTMLElement>(".room-cut", scope).forEach((cut) => {
    const room = cut.parentElement;
    if (!room) return;
    gsap.from(cut, {
      scaleX: 0,
      duration: 0.9,
      ease: "power2.inOut",
      scrollTrigger: revealTrigger(room, "top 90%"),
    });
  });
}

export function setupParticipantsReveal(scope: HTMLElement) {
  const roles = scope.querySelector("#participants .roles");
  if (!roles) return;

  const cast = gsap.timeline({ scrollTrigger: revealTrigger(roles, "top 80%") });
  cast
    .from(roles.querySelectorAll(".role-rule"), {
      scaleX: 0,
      duration: 0.75,
      stagger: 0.16,
      ease: "power2.inOut",
    })
    .from(
      roles.querySelectorAll("li"),
      { autoAlpha: 0, y: 24, duration: 0.6, stagger: 0.16, ease: "power3.out" },
      0.06,
    );
}

function setupDatumOrbitAnimation(datum: HTMLElement, desktop: boolean) {
  const field = datum.querySelector(desktop ? ".datum-field-wide" : ".datum-field-compact");
  const arc = field?.querySelector<SVGPathElement>(".datum-arc");
  const rider = field?.querySelector<SVGGElement>(".datum-rider");
  const plumb = field?.querySelector<SVGLineElement>(".datum-plumb");
  if (!arc || !rider || !plumb || !field) return;

  const originDot = field.querySelector(".datum-dot-origin");
  const capDot = field.querySelector(".datum-dot-cap");
  const settleDot = field.querySelector(".datum-dot-settle");

  const placeRider = (end: number) => ({
    path: arc,
    align: arc,
    alignOrigin: [0.5, 0] as [number, number],
    autoRotate: false,
    start: 0,
    end,
  });

  gsap.set(gsap.utils.toArray(".datum-dot", field), { scale: 0, transformOrigin: "50% 50%" });
  gsap.set(arc, { drawSVG: "0%" });
  gsap.set(plumb, { drawSVG: "0%" });
  gsap.set(rider, { color: "#b7b1cb", motionPath: placeRider(0) });

  const draw = desktop ? 1.45 : 1.15;
  const orbit = gsap.timeline({
    scrollTrigger: revealTrigger(field, desktop ? "top 68%" : "top 78%"),
  });

  // The mark climbs to the ceiling and locks; the arc keeps writing to the far station.
  orbit.to(arc, { drawSVG: "100%", duration: draw, ease: "power2.inOut" }, 0);
  orbit.to(
    rider,
    {
      motionPath: placeRider(0.5),
      duration: draw * 0.58,
      ease: "power2.inOut",
      immediateRender: false,
    },
    0,
  );
  orbit.to(
    rider,
    { color: "#e3a04a", duration: 0.4, ease: "power1.out", immediateRender: false },
    draw * 0.48,
  );
  orbit.to(
    plumb,
    { drawSVG: "100%", duration: 0.55, ease: "power2.out", immediateRender: false },
    draw * 0.52,
  );

  const capValue = datum.querySelector(".is-cap .datum-value");
  if (capValue) {
    orbit.fromTo(
      capValue,
      { scale: 0.92 },
      {
        scale: 1,
        duration: 0.6,
        ease: "power3.out",
        transformOrigin: "center bottom",
        immediateRender: false,
      },
      draw * 0.52,
    );
  }

  if (originDot) orbit.to(originDot, { scale: 1, duration: 0.35, ease: "power2.out" }, 0.06);
  if (capDot) orbit.to(capDot, { scale: 1, duration: 0.35, ease: "power2.out" }, draw * 0.5);
  if (settleDot) orbit.to(settleDot, { scale: 1, duration: 0.35, ease: "power2.out" }, draw * 0.8);
}

export function setupEconomicsReveal(scope: HTMLElement, desktop: boolean) {
  const datum = scope.querySelector<HTMLElement>("#economics");
  if (!datum) return;

  const reads = datum.querySelector(".datum-reads");
  if (reads) {
    gsap.from(reads.querySelectorAll(".datum-read"), {
      autoAlpha: 0,
      y: 18,
      duration: 0.65,
      stagger: 0.12,
      ease: "power2.out",
      scrollTrigger: revealTrigger(reads, "top 84%"),
    });
  }

  const bounds = datum.querySelector(".datum-bounds");
  if (bounds) {
    gsap.from(bounds.querySelectorAll("li"), {
      autoAlpha: 0,
      y: 16,
      duration: 0.55,
      stagger: 0.1,
      ease: "power2.out",
      scrollTrigger: revealTrigger(bounds, "top 88%"),
    });
  }

  setupDatumOrbitAnimation(datum, desktop);
}

function setupChannelsReveal(scope: HTMLElement) {
  const channels = scope.querySelector("#live-proof .channels");
  if (!channels) return;

  gsap.from(channels.querySelectorAll(".channel"), {
    autoAlpha: 0,
    x: 20,
    duration: 0.55,
    stagger: 0.1,
    ease: "power2.out",
    scrollTrigger: revealTrigger(channels, "top 84%"),
  });
}

function setupRecordsReveal(scope: HTMLElement) {
  const records = scope.querySelector("#live-proof .records");
  if (!records) return;

  const scan = scope.querySelector("#live-proof .ledger-scan");
  const proof = gsap.timeline({ scrollTrigger: revealTrigger(records, "top 80%") });
  proof.from(records.querySelectorAll("li"), {
    autoAlpha: 0,
    x: -18,
    duration: 0.45,
    stagger: 0.09,
    ease: "power2.out",
  });

  if (scan) {
    proof.fromTo(
      scan,
      { top: 0, autoAlpha: 0 },
      { top: "100%", autoAlpha: 1, duration: 1.05, ease: "power1.inOut" },
      0.08,
    );
    proof.to(scan, { autoAlpha: 0, duration: 0.25, ease: "power1.out" }, 1.08);
  }
}

export function setupLiveProofReveal(scope: HTMLElement) {
  setupChannelsReveal(scope);
  setupRecordsReveal(scope);
}

/** The phones open like a hand of cards; then the front one walks through its screens, twice. */
export function setupMobileAppReveal(scope: HTMLElement, desktop: boolean) {
  const phones = scope.querySelector<HTMLElement>("#mobile-app .phones");
  if (!phones) return;

  const spread = gsap.timeline({ scrollTrigger: revealTrigger(phones, desktop ? "top 70%" : "top 82%") });
  spread
    .from(phones.querySelector(".phone-center"), { autoAlpha: 0, y: 90, duration: 0.9, ease: "power3.out" })
    .from(
      phones.querySelectorAll(".phone-left, .phone-right"),
      { autoAlpha: 0, xPercent: (i: number) => (i === 0 ? 55 : -55), rotation: 0, duration: 1, ease: "power3.out" },
      0.35,
    );

  const features = scope.querySelector("#mobile-app .mobile-features");
  if (features) {
    gsap.from(features.querySelectorAll("li"), {
      autoAlpha: 0,
      y: 18,
      duration: 0.55,
      stagger: 0.12,
      ease: "power2.out",
      scrollTrigger: revealTrigger(features, "top 88%"),
    });
  }

  gsap.utils.toArray<HTMLElement>(".phone-float", phones).forEach((phone, i) => {
    gsap.fromTo(
      phone,
      { y: 14 + i * 8 },
      { y: -14 - i * 8, ease: "none", scrollTrigger: { trigger: phones, start: "top bottom", end: "bottom top", scrub: 0.6 } },
    );
  });

  const [home, ...others] = gsap.utils.toArray<HTMLElement>(".phone-center img", phones);
  if (!home || others.length === 0) return;
  const tour = gsap.timeline({ repeat: 1, scrollTrigger: { trigger: phones, start: "top 45%", toggleActions: "play pause resume pause" } });
  others.forEach((screen) => {
    tour.fromTo(screen, { xPercent: 100, autoAlpha: 1 }, { xPercent: 0, duration: 0.6, ease: "power3.inOut", immediateRender: false }, "+=2.4");
  });
  tour.to(others, { autoAlpha: 0, duration: 0.5, ease: "power1.inOut" }, "+=2.4");
}
