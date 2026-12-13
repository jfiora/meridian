// The investor's money: one total, what is ready to collect, and each investment.
import { date, esc, money } from "../format";
import type { Investor } from "./note";
import { notePath, type Note } from "./note-model";
import { badge, bar, fact, paint, photo } from "./parts";

const start = `<div class="empty-start"><h2>Your investments will show up here</h2>
  <ol class="steps"><li><strong>Connect a Cardano wallet</strong><span class="muted">Lace or Eternl, set to the Preprod test network.</span></li>
  <li><strong>Verify it</strong><span class="muted">Only verified investors can hold notes. It takes a minute or two.</span></li>
  <li><strong>Choose a company</strong><span class="muted">Invest from $100 in test dollars. No real money is involved.</span></li></ol>`;

export function renderPortfolio(notes: readonly Note[] | undefined, investor: Investor) {
  if (investor === "disconnected") return paint("portfolio", `${start}<div class="actions"><a class="button" href="#/wallet">Connect a wallet</a><a class="button button-secondary" href="#/">See the offers</a></div></div>`);
  if (!notes) return paint("portfolio", `<div class="empty"><p><strong>We couldn’t load your investments.</strong></p><p class="muted">Your money is safe in the contract. Check your connection and try again.</p><button type="button" class="button-secondary" data-retry>Try again</button></div>`);
  const mine = notes.filter(note => note.units > 0n);
  if (!mine.length) return paint("portfolio", `${start}<div class="actions"><a class="button" href="${investor === "ready" ? "#/" : "#/wallet"}">${investor === "ready" ? "See the offers" : "Verify your wallet"}</a></div></div>`);
  const total = (pick: (note: Note) => bigint) => mine.reduce((sum, note) => sum + pick(note), 0n);
  const ready = mine.filter(note => note.claimable > 0n);
  const collect = (note: Note, secondary = false) => `<button type="button"${secondary ? ' class="button-secondary"' : ""} data-note="${note.id}" data-action="claim">Collect ${money(note.claimable)}</button>`;
  paint("portfolio", `<section class="panel total">
      <div><p class="muted">Ready to collect</p><p class="figure${ready.length ? " gold" : ""}">${money(total(note => note.claimable))}</p>
        <p class="muted">${ready.length ? `From ${ready.map(note => esc(note.name)).join(", ")}` : "We’ll show it here when a company makes a payment."}</p></div>
      ${ready.length === 1 ? collect(ready[0]) : ""}
      <dl class="facts">${fact("Invested", money(total(note => note.invested)))}${fact("You get back up to", money(total(note => note.back)))}${fact("Companies", String(mine.length))}</dl>
      <p class="small muted">The maximum if every company pays in full. Payments depend on their sales.</p></section>
    <h2>Your companies</h2><div class="positions">${mine.map(note => {
      const raising = note.status === "funding" || note.status === "refundable";
      return `<article class="position">${photo(note, "track-photo")}
        <div><h3><a href="${notePath(note)}">${esc(note.name)}</a></h3><p class="muted">You invested ${money(note.invested)}</p></div>
        <div class="track-progress"><p class="muted">${raising ? `${money(note.raised)} of ${money(note.goal)} raised, closes ${date(note.fundingDeadline)}` : `The company has paid ${money(note.paid)} of ${money(note.cap)}`}</p>
          ${raising ? bar("Raised", note.raised, note.goal, "raising") : bar("Paid back", note.paid, note.cap, "paying")}</div>
        ${note.claimable > 0n && ready.length > 1 ? collect(note, true) : badge(note.status)}</article>`;
    }).join("")}</div>`);
}
