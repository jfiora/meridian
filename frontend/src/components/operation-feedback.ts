import { appendActivity, operationName } from "../workspace";

const $ = (id: string) => document.getElementById(id)!;

export function setLoading(id: string, active: boolean) {
  $(id).toggleAttribute("data-loading", active);
}

export function purchaseFeedback(message: string, link?: string, confirmed = false, pending = false) {
  setLoading("invest-status", pending);
  $("invest-status").textContent = message;
  const explorer = $("invest-explorer") as HTMLAnchorElement;
  explorer.hidden = !link;
  if (link) explorer.href = link;
  else explorer.removeAttribute("href");
  $("invest-done").hidden = !confirmed;
}

export function log(msg: string, friendly?: string, amount?: string) {
  const date = new Date();
  appendActivity(msg, date, amount);
  document.querySelector<HTMLElement>(".operation-feedback")!.hidden = false;
  const transaction = /^(.*): (awaiting wallet signature|signed|submitting|delivery unknown|submitted|pending|confirmed|failed on-chain|expired|rejected|failed) (https:\/\/preprod\.cardanoscan\.io\/transaction\/[a-f0-9]{64})\b/i.exec(msg);
  $("latest-operation").textContent = friendly ?? (transaction
    ? `${operationName(transaction[1])}: ${transaction[2] === "submitted" ? "sent. It usually confirms in under a minute." : `${transaction[2]}.`}`
    : msg.replace(/^([^:]+): building$/, (_, label) => `${operationName(label)}: preparing the transaction.`));
  const pending = /^(?:awaiting wallet signature|signed|submitting|submitted|pending)$/.test(transaction?.[2] ?? "") ||
    /: building$|^Allow-list: proposing|^Testnet KYC: verifying/.test(msg);
  setLoading("latest-operation", pending);
  // Until it is sent there is nothing to look up on the explorer.
  const receipt = transaction && !/^(?:awaiting wallet signature|signed|submitting|rejected)$/.test(transaction[2]) ? transaction[3] : undefined;
  const link = $("operation-link") as HTMLAnchorElement;
  link.hidden = !receipt;
  if (receipt) link.href = receipt;
  else link.removeAttribute("href");
  if (msg.startsWith("Buy: ")) {
    const confirmed = transaction?.[2] === "confirmed";
    purchaseFeedback(confirmed ? "Your investment is confirmed. You’ll find it in your portfolio."
      : $("latest-operation").textContent ?? "", receipt, confirmed, pending);
  }
  const entry = document.createElement("span");
  entry.textContent = `${date.toLocaleTimeString()}  ${msg}\n`;
  if (msg.includes(": submitted ")) entry.className = "log-submitted";
  if (msg.includes(": ✗ ")) entry.className = "log-error";
  $("log").prepend(entry);
}
