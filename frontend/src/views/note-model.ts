// What the screens need to know about a note. Built once per refresh in
// main.ts; every amount comes from the chain.
import type { CompanyProfile } from "../content/companies";
import { yearlyReturn } from "../format";

export type NoteStatus = "funding" | "refundable" | "repaying" | "repaid" | "late" | "default";

export type Note = {
  id: string;
  name: string;
  sector: string;
  description: string;
  /** Revenue as the issuer wrote it in the creation transaction. */
  revenue: string;
  profile?: CompanyProfile;
  status: NoteStatus;
  unitPrice: bigint;
  unitsLeft: bigint;
  capBps: bigint;
  reserveBps: bigint;
  goal: bigint;
  raised: bigint;
  cap: bigint;
  paid: bigint;
  fundingDeadline: number;
  maturity: number;
  recovery: number;
  collateral: string;
  pledged: boolean;
  /** Units outstanding: the note can close only at 0. */
  sold: bigint;
  vaultAddress: string;
  creationTx?: string;
  isIssuer: boolean;
  units: bigint;
  invested: bigint;
  claimable: bigint;
  back: bigint;
};

export const statusLabel: Record<NoteStatus, string> = {
  funding: "Raising", refundable: "Raise expired", repaying: "Paying back", repaid: "Paid back", late: "Late", default: "In default",
};

export const estimatedYearly = (note: Note) =>
  note.profile ? yearlyReturn(Number(note.capBps) / 10_000, note.profile.months, note.profile.expectedLoss) : undefined;

export const isOpen = (note: Note) => note.status === "funding" && note.unitsLeft > 0n;
export const notePath = (note: { id: string }) => `#/note/${note.id.slice(0, 12)}`;
