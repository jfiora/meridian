type NoteProgress = { label: string; current: bigint; target: bigint };

type Position = {
  noteId: string;
  title: string;
  units: bigint;
  issueCost: bigint;
  claimable: bigint;
  status: string;
  cap: bigint;
  progress: NoteProgress;
};

const amount = new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 });
export const formatAsset = (value: bigint) => {
  const whole = value / 1_000_000n;
  const fraction = value % 1_000_000n;
  return amount.format(whole) + (fraction ? "." + String(fraction).padStart(6, "0").replace(/0+$/, "") : "");
};

const element = (id: string) => document.getElementById(id)!;

function progressMeter({ label, current, target }: NoteProgress) {
  const group = document.createElement("div");
  group.className = "investor-progress";
  const caption = document.createElement("span");
  caption.textContent = `${label} · ${formatAsset(current)} of ${formatAsset(target)} tUSDCx`;
  const meter = document.createElement("progress");
  meter.max = 100;
  meter.value = target > 0n ? Number((current > target ? target : current) * 10_000n / target) / 100 : 0;
  meter.setAttribute("aria-label", label);
  group.append(caption, meter);
  return group;
}

export function renderPositions(connected: boolean, positions?: readonly Position[]) {
  const list = element("portfolio-positions");
  list.replaceChildren();
  for (const [id, metric] of [
    ["portfolio-cost", positions?.reduce((sum, position) => sum + position.issueCost, 0n)],
    ["portfolio-claimable", positions?.reduce((sum, position) => sum + position.claimable, 0n)],
    ["portfolio-cap", positions?.reduce((sum, position) => sum + position.cap, 0n)],
    ["wallet-invested", positions?.reduce((sum, position) => sum + position.issueCost, 0n)],
    ["wallet-claimable", positions?.reduce((sum, position) => sum + position.claimable, 0n)],
  ] as const) element(id).textContent = connected && metric !== undefined ? formatAsset(metric) + " tUSDCx" : "—";

  if (!positions?.length) {
    list.textContent = !connected ? "Connect a wallet to see your positions."
      : positions ? "You have no open positions." : "Positions could not be loaded.";
    return;
  }
  for (const position of positions) {
    const card = document.createElement("article");
    card.className = "panel";
    const title = document.createElement("h4");
    title.textContent = position.title;
    const details = document.createElement("p");
    details.className = "muted";
    details.textContent = `${position.units} units · ${formatAsset(position.claimable)} tUSDCx claimable`;
    const header = document.createElement("header");
    header.className = "section-header";
    const badge = document.createElement("span");
    badge.className = "badge";
    badge.textContent = position.status;
    header.append(title, badge);
    const link = document.createElement("a");
    link.href = "#notes-title";
    link.textContent = "View note and actions";
    link.addEventListener("click", () => {
      const filter = document.querySelector<HTMLSelectElement>("#note-filter")!;
      filter.value = "all";
      filter.dispatchEvent(new Event("change"));
      requestAnimationFrame(() => {
        const note = document.getElementById(`note-${position.noteId}`);
        note?.scrollIntoView({ block: "nearest" });
        note?.querySelector<HTMLButtonElement>(".note-flip-toggle")?.focus({ preventScroll: true });
      });
    });
    card.append(header, details, progressMeter(position.progress), link);
    list.append(card);
  }
}

export function makeInvestmentReview() {
  const dialog = document.querySelector<HTMLDialogElement>("#invest-dialog")!;
  const form = document.querySelector<HTMLFormElement>("#invest-review")!;
  let submit: (() => void) | undefined;
  element("invest-cancel").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => { if (!dialog.open) submit = undefined; });
  form.addEventListener("submit", event => {
    event.preventDefault();
    const action = submit;
    submit = undefined;
    dialog.close();
    action?.();
  });
  return (terms: ReadonlyArray<readonly [string, string]>, confirm: () => void) => {
    form.reset();
    renderTerms(element("invest-terms"), terms);
    submit = confirm;
    dialog.showModal();
  };
}


type Terms = ReadonlyArray<readonly [string, string]>;

function renderTerms(list: HTMLElement, terms: Terms) {
  list.replaceChildren();
  for (const [label, value] of terms) {
    const row = document.createElement("div");
    const term = document.createElement("dt");
    const definition = document.createElement("dd");
    term.textContent = label;
    definition.textContent = value;
    row.append(term, definition);
    list.append(row);
  }
}

export function showNoteDetails(title: string, description: string, terms: Terms, progress: NoteProgress) {
  element("note-dialog-title").textContent = title;
  const summary = element("note-dialog-description");
  summary.textContent = description;
  summary.hidden = !description;
  element("note-dialog-progress").replaceChildren(progressMeter(progress));
  renderTerms(element("note-dialog-terms"), terms);
  document.querySelector<HTMLDialogElement>("#note-dialog")!.showModal();
}
