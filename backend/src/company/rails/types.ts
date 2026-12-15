import type { Connection, CustomerPayment, Mandate, Rail } from "../db.js";

export type Tokens = { accountId: string; accessToken: string; refreshToken: string | null; expiresAt: number | null };
export type NewMandate = { companyId: string; companyName: string; email: string; amountMinor: number; currency: string; startsAt: number; returnUrl: string; key: string };
export type Charge = { externalId: string; subscriptionId: string; at: number; currency: string; grossMinor: number; netMinor: number };

/** What a verified notification means for us. The provider's API was re-read to build it. */
export type Signal =
  | { kind: "charge"; charge: Charge }
  | { kind: "charge-failed"; subscriptionId: string }
  | { kind: "mandate"; externalId: string; subscriptionId: string | null; status: Mandate["status"] }
  | { kind: "disconnected"; accountId: string }
  | { kind: "ignore" };

/** A payment provider: reads the company's sales, and charges it every month. */
export interface PaymentRail {
  id: Rail;
  name: string;
  /** Currency the subscription charges in. */
  currency: string;
  ready(): boolean;
  /** Some of its keys are set: it is meant to be offered, even if not ready yet. */
  configured(): boolean;
  /** The email of a connected account, to suggest it as the one that pays. */
  accountEmail?(token: string): Promise<string | null>;
  // Sales: the company authorizes Meridian to read its account.
  authorizeUrl(p: { state: string; verifier: string; redirectUri: string }): string;
  exchange(p: { code: string; verifier: string; redirectUri: string }): Promise<Tokens>;
  refresh(refreshToken: string): Promise<Tokens>;
  payments(c: Pick<Connection, "account_id"> & { token: string }, since: number): Promise<Omit<CustomerPayment, "company_id">[]>;
  // Debt: the company's subscription to Meridian.
  createMandate(p: NewMandate): Promise<{ externalId: string; subscriptionId: string | null; url: string }>;
  setAmount(m: Mandate, amountMinor: number): Promise<void>;
  /** Only for a debt that is fully repaid. */
  endMandate(m: Mandate): Promise<void>;
  mandateStatus(m: Mandate): Promise<{ status: Mandate["status"]; subscriptionId: string | null }>;
  /** Checks the signature and returns the notification; null when it is not authentic. */
  verify(p: { raw: string; headers: Headers; url: URL }): any;
  interpret(body: any): Promise<Signal>;
}
