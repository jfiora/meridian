// Small pieces shared by the screens, as HTML strings. Escape every value that
// comes from the chain with esc().
import type { HistoryEvent } from "../services/history";
import { date, esc, money, progressOf } from "../format";
import { statusLabel, type Note, type NoteStatus } from "./note-model";

const painted = new WeakMap<Element, string>();

/**
 * Replace an element's content when it changed. New data can arrive while
 * someone is using the page, so typed values, open sections and focus survive.
 */
export function paint(id: string, html: string) {
  const element = document.getElementById(id)!;
  if (painted.get(element) === html) return;
  painted.set(element, html);
  const typed = new Map(Array.from(element.querySelectorAll("input"), input => [input.id, input.value] as const)
    .filter(([inputId, value]) => value !== (document.getElementById(inputId) as HTMLInputElement).defaultValue));
  const open = new Set(Array.from(element.querySelectorAll("details[open] > summary"), summary => summary.textContent));
  const focused = element.contains(document.activeElement) ? document.activeElement!.id : "";
  element.innerHTML = html;
  typed.forEach((value, inputId) => {
    const input = document.getElementById(inputId) as HTMLInputElement | null;
    if (!input) return;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  element.querySelectorAll("details > summary").forEach(summary => {
    if (open.has(summary.textContent)) (summary.parentElement as HTMLDetailsElement).open = true;
  });
  if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
}

const tone: Record<NoteStatus, string> = {
  funding: "raising", refundable: "neutral", repaying: "paying", repaid: "neutral", late: "risk", default: "risk",
};

export const badge = (status: NoteStatus) => `<span class="badge badge-${tone[status]}">${statusLabel[status]}</span>`;

export const bar = (label: string, value: bigint, total: bigint, kind: "raising" | "paying") => {
  const percent = progressOf(value, total);
  return `<progress class="bar bar-${kind}" aria-label="${label}" max="100" value="${percent}">${percent}%</progress>`;
};

export const fact = (label: string, value: string, className = "") =>
  `<div${className ? ` class="${className}"` : ""}><dt>${label}</dt><dd>${value}</dd></div>`;

export const photo = (note: Note, className: string) => note.profile?.photo
  ? `<img class="${className}" src="/companies/${note.profile.photo.file}" alt="${esc(note.profile.photo.alt)}" decoding="async" />`
  : `<div class="${className} photo-blank" aria-hidden="true"><img src="/brand/meridian-symbol-dark.svg" alt="" width="48" height="48" /></div>`;

export const txUrl = (hash: string) => `https://preprod.cardanoscan.io/transaction/${hash}`;

const eventText: Record<HistoryEvent["kind"], string> = {
  created: "Offer created", invested: "New investment", refunded: "Investment refunded", closed: "Raise closed, company funded",
  paid: "Payment to investors", reserve: "Reserve released to investors", collected: "Investor collected", updated: "Note updated",
};

export const historyRows = (events: readonly HistoryEvent[], names?: ReadonlyMap<string, string>) => `<ol class="rows">${events.map(event => `
  <li class="row">
    <div><strong>${eventText[event.kind]}</strong><span class="muted">${names ? `${esc(names.get(event.noteId) ?? "Note")} · ` : ""}${date(event.time)}</span></div>
    <span class="row-amount${event.kind === "paid" || event.kind === "reserve" ? " is-money" : ""}">${event.amount ? money(event.amount) : ""}</span>
    <a href="${txUrl(event.hash)}" target="_blank" rel="noopener noreferrer" aria-label="View transaction: ${eventText[event.kind]}">Receipt</a>
  </li>`).join("")}</ol>`;
