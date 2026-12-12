export function bindCardFlips(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>(".note-card").forEach(card => {
    const toggle = card.querySelector<HTMLButtonElement>(".note-flip-toggle");
    const front = card.querySelector<HTMLElement>(".note-front");
    const back = card.querySelector<HTMLElement>(".note-back");
    const faces = card.querySelector<HTMLElement>(".note-faces");
    if (!toggle || !front || !back || !faces) return;
    const label = toggle.textContent ?? "";
    back.setAttribute("aria-hidden", "true");
    let turn = 0;
    const showBack = (flipped: boolean) => {
      const currentTurn = ++turn;
      if (faces.contains(document.activeElement)) toggle.focus({ preventScroll: true });
      front.inert = true;
      back.inert = true;
      front.setAttribute("aria-hidden", "true");
      back.setAttribute("aria-hidden", "true");
      card.classList.toggle("is-flipped", flipped);
      toggle.setAttribute("aria-expanded", String(flipped));
      toggle.textContent = flipped ? toggle.dataset.flipBack ?? "Back to note" : label;
      const enableFace = () => {
        if (currentTurn !== turn) return;
        const active = flipped ? back : front;
        active.inert = false;
        active.removeAttribute("aria-hidden");
      };
      const transition = faces.getAnimations()[0];
      if (transition) void transition.finished.then(enableFace, enableFace);
      else enableFace();
    };
    toggle.addEventListener("click", () => {
      const flipped = !card.classList.contains("is-flipped");
      if (flipped) {
        root.querySelector<HTMLButtonElement>(".is-flipped .note-flip-toggle")?.click();
      }
      showBack(flipped);
    });
    card.addEventListener("keydown", event => {
      if (event.key !== "Escape" || !card.classList.contains("is-flipped")) return;
      event.preventDefault();
      toggle.focus({ preventScroll: true });
      showBack(false);
    });
  });
}
