type ActivityStatus = "In progress" | "Submitted" | "Failed" | "Applied" | "Info";

const cents = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 6,
});

export function setupWorkspace(issueFeeBps: bigint) {
  document.querySelector<HTMLButtonElement>(".operation-feedback .meridian-mark")?.addEventListener("click", event => {
    const image = (event.currentTarget as HTMLButtonElement).querySelector("img");
    if (image && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      image.getAnimations().forEach(animation => animation.cancel());
      image.animate([{ rotate: "0deg" }, { rotate: "-12deg", offset: .4 }, { rotate: "0deg" }],
        { duration: 420, easing: "ease-in-out" });
    }
  });
  const walletMenu = document.querySelector<HTMLDetailsElement>(".wallet-menu")!;
  const walletToggle = document.getElementById("wallet-title")!;
  document.addEventListener("pointerdown", event => {
    if (walletMenu.open && event.target instanceof Node && !walletMenu.contains(event.target)) {
      walletMenu.open = false;
    }
  });
  walletMenu.addEventListener("keydown", event => {
    if (event.key === "Escape" && walletMenu.open) {
      event.preventDefault();
      walletMenu.open = false;
      walletToggle.focus();
    }
  });

  const dialog = document.querySelector<HTMLDialogElement>("#create-dialog")!;
  const opener = document.querySelector<HTMLButtonElement>("#open-create")!;
  const fields = ["price", "max", "cap", "reserve"].map(id => document.getElementById(id) as HTMLInputElement);
  const outputs = ["gross", "reserve", "fee", "net", "cap"].map(id => document.getElementById("raise-" + id)!);
  const bps = 10_000n;
  const update = () => {
    const [price, units, cap, reserve] = fields.map(field => Number(field.value));
    const rounded = [Math.round(price * 1e6), units, Math.round(cap * 10_000), Math.round(reserve * 100)];
    if (fields.some(field => !field.value.trim()) ||
        rounded.some(value => !Number.isSafeInteger(value) || value < 0) ||
        rounded[0] === 0 || units <= 0 || rounded[2] === 0 || rounded[3] > 10_000) {
      outputs.forEach(output => { output.textContent = "—"; });
      return;
    }
    const [unitPrice, maxUnits, capBps, reserveBps] = rounded.map(BigInt);
    const gross = unitPrice * maxUnits;
    const withheld = gross * reserveBps / bps;
    const closingFee = gross * issueFeeBps / (2n * bps);
    const net = gross - withheld - closingFee;
    const amounts = [gross, withheld, closingFee, net, gross * capBps / bps];
    outputs.forEach((output, index) => {
      const amount = amounts[index];
      output.textContent = amount < 0n ? "—" : cents.format(Number(amount) / 1e6);
    });
  };

  dialog.addEventListener("input", update);
  opener.addEventListener("click", () => {
    update();
    dialog.showModal();
  });
  document.getElementById("close-create")!.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => opener.focus());

  document.getElementById("portfolio-wallet")?.addEventListener("click", () => {
    walletMenu.open = true;
    walletToggle.focus();
  });
  const views = [
    ["notes-title", "explore-view", "nav-explore"],
    ["portfolio-title", "portfolio-view", "nav-portfolio"],
    ["activity-title", "activity-view", "nav-activity"],
  ] as const;
  const selectView = () => {
    const hash = location.hash.slice(1);
    const active = views.find(([title]) => title === hash) ?? views[0];
    for (const view of views) {
      document.getElementById(view[1])!.hidden = view !== active;
      const link = document.getElementById(view[2])!;
      if (view === active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    return document.getElementById(hash || active[0]);
  };
  selectView();
  window.addEventListener("hashchange", () => {
    const target = selectView();
    target?.scrollIntoView({ block: "start" });
    target?.focus({ preventScroll: true });
  });
}

export function appendActivity(message: string, date: Date) {
  const match = /^([^:]+): (.*)$/.exec(message);
  const label = match?.[1] ?? message;
  const detail = match?.[2] ?? "";
  let status: ActivityStatus = "Info";
  if (detail.startsWith("submitted ")) status = "Submitted";
  else if (detail.startsWith("✗ ")) status = "Failed";
  else if (detail === "building…" || detail.startsWith("proposing and applying")) status = "In progress";
  else if (label === "Allow-list" && detail.endsWith(" added.")) status = "Applied";

  const row = document.createElement("li");
  row.className = "activity-entry";
  row.dataset.status = status;
  const icon = document.createElement("span");
  icon.className = "activity-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = status === "Failed" ? "!" : status === "Submitted" ? "↗" : "·";
  const operation = document.createElement("span");
  operation.className = "activity-operation";
  operation.textContent = label;
  const time = document.createElement("time");
  time.dateTime = date.toISOString();
  time.textContent = date.toLocaleTimeString();
  const badge = document.createElement("span");
  badge.className = "badge activity-state";
  badge.textContent = status;
  row.append(icon, operation, time, badge);
  const timeline = document.getElementById("activity-timeline")!;
  timeline.prepend(row);
  document.querySelector(".activity-empty")?.setAttribute("hidden", "");
}
