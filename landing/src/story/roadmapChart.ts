import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

export interface RoadmapChartOptions {
  scope: HTMLElement;
  isSettled: () => boolean;
  onSettled: () => void;
}

interface ChartElements {
  chart: HTMLElement;
  body: HTMLElement;
  meridian: HTMLElement;
  fill: Element;
  peak: Element;
  coastLines: SVGGeometryElement[];
  roseArc: SVGPathElement | null;
  roseRider: Element | null;
  figure: Element | null;
  legend: Element | null;
  fixes: HTMLElement[];
}

function queryChartElements(scope: HTMLElement): ChartElements | null {
  const chart = scope.querySelector<HTMLElement>("#roadmap .chart");
  if (!chart) return null;

  const body = chart.querySelector<HTMLElement>(".chart-body");
  const meridian = chart.querySelector<HTMLElement>(".chart-meridian");
  const fill = chart.querySelector(".chart-track-fill");
  const peak = chart.querySelector(".chart-peak");
  const fixes = gsap.utils.toArray<HTMLElement>(".chart-fix", chart);

  if (!body || !meridian || !fill || !peak || fixes.length <= 1) return null;

  return {
    chart,
    body,
    meridian,
    fill,
    peak,
    coastLines: gsap.utils.toArray<SVGGeometryElement>(".chart-coast-line", chart),
    roseArc: chart.querySelector<SVGPathElement>(".chart-rose-arc"),
    roseRider: chart.querySelector(".chart-rose-rider"),
    figure: chart.querySelector(".chart-degree-value"),
    legend: chart.querySelector(".chart-legend"),
    fixes,
  };
}

function lockChartFinalState(els: ChartElements, degrees: number[], legends: string[]) {
  els.fixes.forEach((el) => el.classList.add("is-passed"));
  gsap.set(els.fill, { scaleY: 1, transformOrigin: "top center" });
  gsap.set(els.peak, { y: Math.max(0, els.meridian.offsetHeight - 14) });
  if (els.coastLines.length) gsap.set(els.coastLines, { drawSVG: "100%" });
  if (els.roseArc) gsap.set(els.roseArc, { drawSVG: "100%" });
  if (els.roseRider) gsap.set(els.roseRider, { offsetDistance: "100%" });
  if (els.figure) els.figure.textContent = String(degrees[degrees.length - 1] ?? 90);
  if (els.legend) els.legend.textContent = legends[legends.length - 1] ?? "";
  els.chart.classList.add("is-lit");
}

function interpolateDegree(degrees: number[], span: number, last: number): number {
  const index = Math.min(Math.max(last - 1, 0), Math.floor(span));
  const t = last === 0 ? 1 : span - index;
  const current = degrees[index];
  const next = degrees[Math.min(last, index + 1)] ?? current;
  return Math.round(current + (next - current) * t);
}

function createChartPainter(els: ChartElements, degrees: number[], legends: string[]) {
  let shownDegree = degrees[0] ?? 180;
  let shownLegend = "";

  return (progress: number) => {
    const last = els.fixes.length - 1;
    const span = progress * last;
    const degree = interpolateDegree(degrees, span, last);

    if (els.figure && degree !== shownDegree) {
      shownDegree = degree;
      els.figure.textContent = String(degree);
    }

    const lit = Math.min(els.fixes.length, Math.floor(span + 1e-4) + 1);
    let active = 0;
    els.fixes.forEach((el, i) => {
      if (i < lit) {
        el.classList.add("is-passed");
        active = i;
      }
    });

    const nextLegend = legends[active] ?? "";
    if (els.legend && nextLegend !== shownLegend) {
      shownLegend = nextLegend;
      els.legend.textContent = nextLegend;
    }

    gsap.set(els.fill, { scaleY: progress, transformOrigin: "top center" });
    gsap.set(els.peak, { y: Math.max(0, els.meridian.offsetHeight - 14) * progress });
    if (els.roseRider) gsap.set(els.roseRider, { offsetDistance: `${progress * 100}%` });
  };
}

function setupCoastAndRoseReveal(els: ChartElements) {
  const mapIn = gsap.timeline({ paused: true, defaults: { ease: "power2.out" } });
  if (els.coastLines.length) {
    mapIn.fromTo(els.coastLines, { drawSVG: "0%" }, { drawSVG: "100%", duration: 1.05 }, 0);
  }
  if (els.roseArc) {
    mapIn.fromTo(els.roseArc, { drawSVG: "0%" }, { drawSVG: "100%", duration: 0.85 }, 0.08);
  }

  ScrollTrigger.create({
    trigger: els.chart,
    start: "top 82%",
    once: true,
    onEnter: () => mapIn.play(),
  });
}

export function setupRoadmapChart({ scope, isSettled, onSettled }: RoadmapChartOptions) {
  const els = queryChartElements(scope);
  if (!els) return;

  const degrees = els.fixes.map((el) => Number(el.dataset.degree));
  const legends = els.fixes.map((el) => el.dataset.legend ?? "");

  if (isSettled()) {
    lockChartFinalState(els, degrees, legends);
    return;
  }

  let high = -1;
  const paintChart = createChartPainter(els, degrees, legends);

  const applyChart = (progress: number) => {
    if (isSettled() || progress <= high) return;
    high = progress;
    paintChart(progress);
    if (progress >= 0.999) {
      onSettled();
      lockChartFinalState(els, degrees, legends);
    }
  };

  gsap.set(els.fill, { scaleY: 0, transformOrigin: "top center" });
  gsap.set(els.peak, { y: 0 });
  if (els.roseRider) gsap.set(els.roseRider, { offsetDistance: "0%" });

  setupCoastAndRoseReveal(els);

  ScrollTrigger.create({
    trigger: els.body,
    start: "top bottom",
    end: "bottom 78%",
    invalidateOnRefresh: true,
    onRefresh: (self) => applyChart(self.progress),
    onUpdate: (self) => applyChart(self.progress),
  });
}
