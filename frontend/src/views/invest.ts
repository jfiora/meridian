// The first screen: what Meridian is, the companies raising money, and the
// ones already paying back.
import { compact, esc, money, multiple, timeLeft } from "../format";
import { isOpen, notePath, type Note } from "./note-model";
import { badge, bar, fact, paint, photo } from "./parts";

const perThousand = (note: Note) => money((1_000_000_000n * note.capBps) / 10_000n);

function offer(note: Note) {
  const { profile } = note;
  return `<article class="offer">
    ${photo(note, "offer-photo")}
    <div class="offer-body">
      <header><div><h3><a href="${notePath(note)}">${esc(note.name)}</a></h3>
        <p class="muted">${esc(note.sector)}</p></div>${badge(note.status)}</header>
      <p class="offer-promise"><span>Invest $1,000, get back up to</span> <strong class="gold">${perThousand(note)}</strong></p>
      <dl class="facts">
        ${profile ? fact("Expected time", `${profile.months} months`) : fact("Get back", `Up to ${multiple(note.capBps)}`)}
        ${profile ? fact("Paid from", `${profile.share}% of sales`) : fact("Reserve", `${Number(note.reserveBps) / 100}%`)}
        ${fact("Minimum", money(note.unitPrice))}
      </dl>
      <div class="offer-progress">${bar("Raised so far", note.raised, note.goal, "raising")}
        <p class="muted"><span>${compact(note.raised)} of ${compact(note.goal)} raised</span><span>${timeLeft(note.fundingDeadline)}</span></p></div>
      <a class="button button-secondary" href="${notePath(note)}" aria-label="View offer: ${esc(note.name)}">View offer</a>
    </div>
  </article>`;
}

function track(note: Note) {
  const paying = note.status === "repaying" || note.status === "repaid" || note.status === "late" || note.status === "default";
  return `<article class="track">
    ${photo(note, "track-photo")}
    <div><h3><a href="${notePath(note)}">${esc(note.name)}</a></h3><p class="muted">${esc(note.sector)}</p></div>
    <div class="track-progress">${paying
      ? `<p><strong>${money(note.paid)}</strong> <span class="muted">paid of ${money(note.cap)}</span></p>${bar("Paid back so far", note.paid, note.cap, "paying")}`
      : `<p class="muted">${compact(note.raised)} of ${compact(note.goal)} raised</p>${bar("Raised", note.raised, note.goal, "raising")}`}</div>
    ${badge(note.status)}
  </article>`;
}

export function renderInvest(notes: readonly Note[]) {
  const open = notes.filter(isOpen).sort((a, b) => a.fundingDeadline - b.fundingDeadline);
  const rest = notes.filter(note => !isOpen(note));
  const funded = rest.filter(note => note.status !== "refundable" && note.status !== "funding");
  const total = (pick: (note: Note) => bigint) => funded.reduce((sum, note) => sum + pick(note), 0n);
  paint("hero-stats", fact("Companies raising now", String(open.length))
    + fact("Funded so far", money(total(note => note.raised))) + fact("Paid to investors", money(total(note => note.paid))));
  paint("offers", open.length ? open.map(offer).join("")
    : '<p class="empty">No company is raising money right now. New offers will appear here.</p>');
  document.getElementById("track-section")!.hidden = !rest.length;
  paint("track-record", rest.map(track).join(""));
}

export function renderInvestError() {
  paint("hero-stats", "");
  paint("offers", `<div class="empty"><p><strong>We couldn’t load the offers.</strong></p><p class="muted">The Cardano test network didn’t respond.</p>
    <button type="button" class="button-secondary" data-retry>Try again</button></div>`);
}
