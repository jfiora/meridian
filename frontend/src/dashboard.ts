import { animateFigure, animateMotion } from "./motion";

type Snapshot = {
  terms: { issuer: string };
  stage: { kind: "funding" } | { kind: "active"; raised: bigint; paid: bigint };
};

type ChartRow = { label: string; detail?: string; value: bigint };

const money = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", minimumFractionDigits: 0, maximumFractionDigits: 2,
});
const dollars = (amount: bigint) => money.format(Number(amount) / 1_000_000);

export function percent(value: bigint, total: bigint) {
  return total > 0n ? Math.min(100, Math.max(0, Number(value * 1000n / total) / 10)) : 0;
}

function capitalMetrics(target: HTMLElement, funded: bigint, repaid: bigint) {
  const figures = target.querySelectorAll<HTMLElement>("dd");
  if (figures.length === 2) {
    animateFigure(figures[0], funded, dollars);
    animateFigure(figures[1], repaid, dollars);
    return;
  }
  const metrics = document.createElement("dl");
  metrics.className = "capital-metrics";
  for (const [label, amount] of [["Funded capital", funded], ["Repaid capital", repaid]] as const) {
    const metric = document.createElement("div");
    const caption = document.createElement("dt");
    caption.className = "financial-label";
    caption.textContent = label;
    const figure = document.createElement("dd");
    animateFigure(figure, amount, dollars);
    metric.append(caption, figure);
    metrics.append(metric);
  }
  const scope = document.createElement("p");
  scope.className = "muted capital-scope";
  scope.textContent = "Closed raises";
  target.replaceChildren(metrics, scope);
}

function allocationDonut(target: HTMLElement, issuers: ChartRow[], total: bigint, issuerCount: number) {
  if (total <= 0n) {
    target.textContent = "No funded capital to allocate.";
    return;
  }

  const firstDraw = !target.querySelector(".allocation-ring");
  const namespace = "http://www.w3.org/2000/svg";
  const ring = document.createElementNS(namespace, "svg");
  ring.setAttribute("viewBox", "0 0 120 120");
  ring.setAttribute("aria-hidden", "true");
  ring.classList.add("allocation-ring");
  const createBand = () => {
    const band = document.createElementNS(namespace, "circle");
    band.setAttribute("cx", "60");
    band.setAttribute("cy", "60");
    band.setAttribute("r", "48");
    band.setAttribute("pathLength", "100");
    ring.append(band);
    return band;
  };
  createBand().classList.add("allocation-track");

  const chart = document.createElement("div");
  chart.className = "allocation-chart";
  const legend = document.createElement("div");
  legend.className = "allocation-legend";
  const tooltip = document.createElement("p");
  tooltip.className = "allocation-tooltip muted";
  const description = `${issuerCount} ${issuerCount === 1 ? "issuer" : "issuers"} · share of closed raises`;
  tooltip.textContent = description;

  let offset = 0;
  for (const row of issuers) {
    const portion = Number(row.value * 1_000_000n / total) / 10_000;
    const band = createBand();
    band.classList.add("allocation-segment");
    const span = portion >= 100 ? 100 : Math.max(0, portion - Math.min(.8, portion / 3));
    band.setAttribute("stroke-dasharray", `${span} 100`);
    band.setAttribute("stroke-dashoffset", String(-offset));
    offset += portion;

    const key = document.createElement("button");
    key.className = "allocation-key";
    key.type = "button";
    const label = document.createElement("span");
    label.textContent = row.label;
    const share = document.createElement("strong");
    share.textContent = `${percent(row.value, total)}%`;
    key.setAttribute("aria-label", `${row.detail ?? row.label}, ${dollars(row.value)}, ${share.textContent}`);
    key.append(label, share);

    const inspect = () => {
      ring.classList.add("is-inspecting");
      band.classList.add("is-highlighted");
      tooltip.textContent = `${row.label} · ${dollars(row.value)} · ${share.textContent}`;
    };
    const clear = () => {
      ring.classList.remove("is-inspecting");
      band.classList.remove("is-highlighted");
      tooltip.textContent = description;
    };
    key.addEventListener("focus", inspect);
    key.addEventListener("blur", clear);
    key.addEventListener("click", inspect);
    for (const element of [key, band]) {
      element.addEventListener("pointerenter", inspect);
      element.addEventListener("pointerleave", () => {
        if (document.activeElement !== key) clear();
      });
    }
    legend.append(key);
  }
  chart.append(ring, legend);
  target.replaceChildren(chart, tooltip);
  if (firstDraw) animateMotion(ring, [{ opacity: .45, scale: ".98" }, { opacity: 1, scale: "1" }], "figure");
}

export function renderOverview(vaults?: readonly Snapshot[], names?: ReadonlyMap<string, string>) {
  const capital = document.getElementById("capital-chart");
  const allocation = document.getElementById("allocation-chart");
  if (!capital || !allocation) return;
  document.getElementById("financial-overview")?.setAttribute("aria-busy", "false");
  const byIssuer = new Map<string, bigint>();
  let funded = 0n;
  let repaid = 0n;
  for (const { terms, stage } of vaults ?? []) {
    if (stage.kind !== "active") continue;
    funded += stage.raised;
    repaid += stage.paid;
    byIssuer.set(terms.issuer, (byIssuer.get(terms.issuer) ?? 0n) + stage.raised);
  }
  if (!byIssuer.size) {
    capital.textContent = allocation.textContent = vaults ? "No closed raises to report." : "Financial data unavailable.";
    return;
  }
  capitalMetrics(capital, funded, repaid);
  const issuers = Array.from(byIssuer).sort((a, b) => a[1] === b[1] ? 0 : a[1] > b[1] ? -1 : 1);
  const labeled = issuers.slice(0, issuers.length > 4 ? 3 : 4).map(([issuer, value]) => ({
    label: names?.get(issuer) ?? (issuer.length > 20 ? `${issuer.slice(0, 8)}…${issuer.slice(-6)}` : issuer),
    detail: issuer,
    value,
  }));
  const additional = issuers.slice(labeled.length);
  if (additional.length) {
    labeled.push({ label: "Other", detail: `${additional.length} additional issuers`,
      value: additional.reduce((total, [, value]) => total + value, 0n) });
  }
  allocationDonut(allocation, labeled, funded, issuers.length);
}
