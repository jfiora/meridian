import { useRef } from "react";

import { EconomicsSection } from "./components/sections/EconomicsSection.tsx";
import { GateOverlay } from "./components/sections/GateOverlay.tsx";
import { HeroSection } from "./components/sections/HeroSection.tsx";
import { HowItWorksSection } from "./components/sections/HowItWorksSection.tsx";
import { LiveProofSection } from "./components/sections/LiveProofSection.tsx";
import { MobileAppSection } from "./components/sections/MobileAppSection.tsx";
import { ParticipantsSection } from "./components/sections/ParticipantsSection.tsx";
import { RoadmapSection } from "./components/sections/RoadmapSection.tsx";
import { SiteFooter } from "./components/sections/SiteFooter.tsx";
import { SiteHeader } from "./components/sections/SiteHeader.tsx";
import { SkipLink } from "./components/ui/SkipLink.tsx";
import { useStory } from "./useStory.ts";

export function App() {
  const root = useRef<HTMLDivElement>(null);
  useStory(root);

  return (
    <div ref={root}>
      <GateOverlay />
      <SkipLink />
      <SiteHeader />

      <main id="content">
        <HeroSection />
        <HowItWorksSection />
        <ParticipantsSection />
        <EconomicsSection />
        <MobileAppSection />
        <LiveProofSection />
        <RoadmapSection />
      </main>

      <SiteFooter />
    </div>
  );
}
