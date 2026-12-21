// A company's page: the offer in one number, what your money could do, the
// business, every payment with its receipt, the risks and the contract.
import { salesMonths } from "../content/companies";
import { compact, date, esc, money, multiple, percentOf, shortId, timeLeft } from "../format";
import type { HistoryEvent } from "../services/history";
import { estimatedYearly, isOpen, statusLabel, type Note } from "./note-model";
import { badge, bar, fact, historyRows, paint, photo, txUrl } from "./parts";

export type Investor = "disconnected" | "unverified" | "ready";

const button = (note: Note, action: string, label: string, input = "", secondary = true) =>
  `<button type="button"${secondary ? ' class="button-secondary"' : ""} data-note="${note.id}" data-action="${action}"${input ? ` data-input="${input}"` : ""}>${label}</button>`;

function salesChart(note: Note) {
  const sales = note.profile!.sales;
  const top = Math.max(...sales);
  return `<figure class="sales"><div class="sales-bars" role="img" aria-label="Monthly sales, from $${sales[0]}K in ${salesMonths[0]} to $${sales.at(-1)}K in ${salesMonths.at(-1)}">
    ${sales.map((value, i) => `<div title="${salesMonths[i]}: $${value}K"><b><i style="height:${(value / top) * 100}%"></i></b><span>${salesMonths[i]}</span></div>`).join("")}</div>
    <figcaption class="muted">From $${sales[0]}K to <strong>$${sales.at(-1)}K</strong> a month in one year. Past sales don’t guarantee future payments.</figcaption></figure>`;
}

function aside(note: Note, investor: Investor) {
  if (isOpen(note)) {
    const call = investor === "ready" ? `<button type="button" data-invest="${note.id}">Invest</button>`
      : `<a class="button" href="#/wallet">${investor === "disconnected" ? "Connect a wallet to invest" : "Verify your wallet to invest"}</a>`;
    const start = 1000;
    return `<div class="panel buy">
      <label class="field" for="estimate">If you invest
        <span class="money-input"><span aria-hidden="true">$</span><input id="estimate" inputmode="numeric" autocomplete="off" value="1,000" data-cap="${note.capBps}" /></span></label>
      <div><p class="muted">you get back up to</p><p class="figure gold" id="estimate-back" role="status">${money((BigInt(start) * 1_000_000n * note.capBps) / 10_000n)}</p></div>
      ${terms(note)}
      ${call}
      <p class="small muted">If sales fall, payments slow down. You can lose part or all of your money.</p>
    </div>
    <div class="panel">${bar("Raised so far", note.raised, note.goal, "raising")}
      <p class="split"><span><strong>${money(note.raised)}</strong> <span class="muted">of ${compact(note.goal)}</span></span><span class="muted">${timeLeft(note.fundingDeadline)}</span></p></div>`;
  }
  if (note.status === "refundable" || note.status === "funding") {
    return `<div class="panel buy"><p class="muted">${note.status === "funding" ? "Fully subscribed" : "This raise ended without closing"}</p>
      <p class="figure">${money(note.raised)}</p><p class="muted">of ${money(note.goal)}. ${note.status === "funding" ? "The company can now close the raise." : "Investors can take their money back."}</p></div>`;
  }
  return `<div class="panel buy"><div><p class="muted">Paid to investors</p><p class="figure">${money(note.paid)}</p><p class="muted">of ${money(note.cap)}</p></div>
    ${bar("Paid back so far", note.paid, note.cap, "paying")}
    <dl class="list">${fact("Raised", money(note.raised))}${fact("Investors get back", `Up to ${multiple(note.capBps)}`)}${fact("Latest by", date(note.maturity))}</dl>
    <p class="small muted">This raise is closed to new investors.</p></div>`;
}

function terms(note: Note) {
  const yearly = estimatedYearly(note);
  return `<dl class="list">${fact("Return", `Up to ${multiple(note.capBps)}`)}
    ${note.profile ? fact("Expected time", `About ${note.profile.months} months`) : ""}
    ${fact("Latest by", date(note.maturity))}
    ${yearly === undefined ? "" : fact("Estimated per year", `≈ ${yearly.toFixed(0)}%`) + fact("Expected losses, included", `${note.profile!.expectedLoss}%`)}</dl>`;
}

function holding(note: Note) {
  if (note.units <= 0n) return "";
  const collect = (note.claimable > 0n ? button(note, "claim", `Collect ${money(note.claimable)}`, "", false) : "")
    + (note.status === "refundable" ? button(note, "refund", `Get ${money(note.invested)} back`, "", false) : "")
    // Paid back in full: collect what is left and close the position, freeing its deposit.
    + (note.status === "repaid" ? button(note, "closePosition", note.claimable > 0n ? `Collect ${money(note.claimable)} and close` : "Close position", "", false) : "");
  return `<section class="panel holding"><h2>Your investment</h2>
    <dl class="facts">${fact("Invested", money(note.invested))}${fact("You get back up to", money(note.back))}${fact("Ready to collect", money(note.claimable), note.claimable > 0n ? "is-gold" : "")}</dl>
    ${collect ? `<div class="actions">${collect}</div>` : ""}
    <details><summary>Transfer to another investor</summary>
      <div class="fields"><label class="field">Units, of ${note.units}<input id="tu-${note.id}" value="1" inputmode="numeric" autocomplete="off" /></label>
      <label class="field field-wide">Their address<input id="ta-${note.id}" placeholder="addr_test1…" autocomplete="off" spellcheck="false" /></label></div>
      <p class="small muted">The recipient must be a verified investor. The network rejects the transfer if they are not.</p>
      ${button(note, "transfer", "Transfer units", "t")}</details></section>`;
}

/** Operations for the company, and the few that the contract leaves open to anyone. */
function operations(note: Note, investor: Investor) {
  if (investor === "disconnected") return "";
  const active = note.status === "repaying" || note.status === "late" || note.status === "default";
  const items = [
    note.isIssuer && note.status === "funding" && note.raised > 0n ? button(note, "close", "Close the raise", "", false) : "",
    active ? `<label class="field">Amount in dollars<input id="d-${note.id}" value="1000" inputmode="decimal" autocomplete="off" /></label>${button(note, "deposit", "Make a payment", "d", !note.isIssuer)}` : "",
    active || note.status === "repaid" ? button(note, "pull", "Release available reserve") : "",
    note.pledged && (note.status === "repaid" || note.status === "refundable") ? button(note, "release", "Return collateral to its owner") : "",
    note.isIssuer && note.sold === 0n && !note.pledged && (note.status === "repaid" || note.status === "refundable")
      ? button(note, "closeVault", "Close the note", "", false) : "",
    note.pledged && note.status === "default" ? button(note, "seize", "Send collateral to the trustee") : "",
  ].filter(Boolean);
  if (!items.length) return "";
  return `<section><details class="operations"${note.isIssuer ? " open" : ""}><summary>${note.isIssuer ? "Manage your note" : "Contract operations"}</summary>
    <p class="muted">${note.isIssuer ? "You issued this note. Payments go to all investors in proportion to their units." : "The contract lets any wallet run these. They don’t pay you: they move money to this note’s investors."}</p>
    <div class="actions">${items.join("")}</div></details></section>`;
}

export function renderNote(note: Note | undefined, investor: Investor, history?: readonly HistoryEvent[] | "error") {
  if (!note) {
    paint("note-view", `<div class="empty"><h1 tabindex="-1">We couldn’t find this offer</h1><p class="muted">The link may be incomplete, or the note may belong to an earlier version.</p><a class="button" href="#/">See all offers</a></div>`);
    return;
  }
  const { profile } = note;
  const creation = Array.isArray(history) ? history.find(event => event.kind === "created")?.hash : undefined;
  paint("note-view", `<a class="back" href="#/">All offers</a>
  <header class="note-header"><div><h1 tabindex="-1">${esc(note.name)}</h1><p class="muted">${esc([note.sector.split(" · ")[0], profile?.city ?? note.sector.split(" · ").slice(1).join(" · ")].filter(Boolean).join(" · "))}</p></div>${badge(note.status)}</header>
  <div class="note-layout">
    <div class="note-main">
      ${profile?.photo ? `<figure class="note-figure">${photo(note, "note-photo")}<figcaption>Photo: ${esc(profile.photo.credit)}</figcaption></figure>` : ""}
      ${holding(note)}
      <section><p class="lead">${esc(note.description || "This company has not published a description.")}</p>
        ${profile ? `<dl class="facts">${fact("Founded", String(profile.founded))}${fact("Team", `${profile.people} people`)}${fact("Customers", esc(profile.customers))}</dl>
        <p class="sample"><strong>Sample company.</strong> The business and its sales are fictional. The offer, the money and the payments below are real transactions on Cardano’s test network.</p>`
        : note.revenue ? `<dl class="facts">${fact("Revenue, stated by the company", esc(note.revenue))}</dl>` : ""}</section>
      ${profile ? `<section><h2>How you get paid</h2><ol class="steps">
          <li><strong>The company shares ${profile.share}% of its monthly sales.</strong><span class="muted">When sales rise you are paid sooner. When they fall, it takes longer.</span></li>
          <li><strong>The contract splits each payment.</strong><span class="muted">Your part is set aside for you. Collect it whenever you want.</span></li>
          <li><strong>Payments stop at ${multiple(note.capBps)}.</strong><span class="muted">At the latest month’s sales, that takes about ${profile.months} months.</span></li></ol></section>
        <section><h2>Monthly sales</h2>${salesChart(note)}</section>
        <section><h2>Where the money goes</h2><ul class="funds">${profile.funds.map(item => `<li><span>${esc(item.label)}</span><strong>${item.percent}%</strong><i style="width:${item.percent}%"></i></li>`).join("")}</ul></section>` : ""}
      <section><h2>${isOpen(note) ? "Activity so far" : "Payment history"}</h2>
        ${history === undefined ? '<p class="muted" data-loading>Reading the note’s transactions</p>' : history === "error" ? '<p class="muted">The history could not be loaded. <button type="button" class="link" data-retry>Try again</button></p>' : historyRows(history as HistoryEvent[])}</section>
      <section><h2>Risks</h2><div class="risk">
        <p><strong>You can lose part or all of your money.</strong> Payments depend on the company’s sales. If it fails, the reserve and any collateral may not cover what you invested.</p>
        ${profile ? `<ul>${profile.risks.map(risk => `<li>${esc(risk)}</li>`).join("")}</ul>` : ""}</div>
        <dl class="list">${fact("Reserve held back for investors", percentOf(note.reserveBps))}${fact("Collateral", esc(note.collateral))}
        ${profile ? fact("In its favor", profile.strengths.map(esc).join(". ")) : ""}</dl></section>
      <section><details><summary>All terms and contract</summary><dl class="list">
        ${fact("Status", statusLabel[note.status])}${fact("Price per unit", money(note.unitPrice))}${fact("Raise closes", date(note.fundingDeadline))}
        ${fact("Latest repayment date", date(note.maturity))}${fact("Default is declared after", date(note.recovery))}
        ${fact("Note ID", `<code>${shortId(note.id)}</code>`)}
        ${fact("Contract", `<a href="https://preprod.cardanoscan.io/address/${note.vaultAddress}" target="_blank" rel="noopener noreferrer"><code>${shortId(note.vaultAddress)}</code></a>`)}
        ${creation ? fact("Created in", `<a href="${txUrl(creation)}" target="_blank" rel="noopener noreferrer"><code>${shortId(creation)}</code></a>`) : ""}</dl></details></section>
      ${operations(note, investor)}
    </div>
    <aside class="note-aside" aria-label="The offer">${aside(note, investor)}</aside>
  </div>`);
}

/** Keep the estimate in step with the amount typed. */
export function updateEstimate(input: HTMLInputElement) {
  const digits = input.value.replace(/[,\s]/g, "");
  document.getElementById("estimate-back")!.textContent = /^\d{1,12}$/.test(digits) && BigInt(digits) > 0n
    ? money((BigInt(digits) * 1_000_000n * BigInt(input.dataset.cap!)) / 10_000n) : "—";
}
