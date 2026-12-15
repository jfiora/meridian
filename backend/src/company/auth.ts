// Company sign-in: email and password, by invitation only. Separate from the
// investor side, which is identified by a wallet. Sessions are an httpOnly
// cookie; the database stores only hashes of tokens and passwords.
import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

import { atomic, one, record, run } from "./db.js";

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;
const SESSION_MS = 12 * 3_600_000;
export const SESSION_COOKIE = "meridian_company";
export const hash = (value: string) => createHash("sha256").update(value).digest("hex");
export const token = () => randomBytes(32).toString("base64url");

async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await derive(password, salt, 64)).toString("hex")}`;
}
async function verifyPassword(password: string, stored: string) {
  const [salt, key] = stored.split(":").map((x) => Buffer.from(x, "hex"));
  return timingSafeEqual(await derive(password, salt, 64), key);
}
const decoy = hashPassword(token()); // an unknown email takes as long as a wrong password

export type CompanyUser = { id: number; company_id: string; email: string };

export function invite(companyId: string, email: string) {
  const raw = token();
  const taken = one<{ company_id: string }>("select company_id from company_users where email = ?", email.trim().toLowerCase());
  if (taken && taken.company_id !== companyId) throw new Error(`${email} already belongs to another company.`);
  // A new invitation replaces any older one for the same person.
  run("delete from company_invites where email = ?", email.trim().toLowerCase());
  run("insert into company_invites (token_hash, company_id, email, expires_at) values (?, ?, ?, ?)",
    hash(raw), companyId, email.trim().toLowerCase(), Date.now() + 7 * 86_400_000);
  return raw;
}

export class AuthError extends Error {
  constructor(public status: 400 | 401 | 429, message: string) { super(message); }
}

export async function acceptInvite(raw: string, password: string) {
  if (password.length < 12 || password.length > 200) throw new AuthError(400, "Use a password of at least 12 characters.");
  const stored = await hashPassword(password);
  const user = atomic(() => {
    const i = one<{ company_id: string; email: string }>("select * from company_invites where token_hash = ? and expires_at > ?", hash(raw), Date.now());
    if (!i) throw new AuthError(400, "This invitation is no longer valid. Ask Meridian for a new one.");
    run("delete from company_invites where email = ?", i.email); // every link for this person is spent
    const other = one<{ company_id: string }>("select company_id from company_users where email = ?", i.email);
    if (other && other.company_id !== i.company_id) throw new AuthError(400, "This invitation is no longer valid. Ask Meridian for a new one.");
    // A second invitation to the same person resets their password.
    run("insert into company_users (company_id, email, password, created_at) values (?, ?, ?, ?) on conflict (email) do update set password = excluded.password",
      i.company_id, i.email, stored, Date.now());
    const u = one<CompanyUser>("select id, company_id, email from company_users where email = ?", i.email)!;
    run("delete from company_sessions where user_id = ?", u.id);
    record(i.company_id, "account", `${i.email} set their password`);
    return u;
  });
  return session(user.id);
}

const attempts = new Map<string, { n: number; until: number }>();
const WINDOW = 15 * 60_000;
/** Counts an attempt; false when the key is over its limit. Counted before checking, so parallel guesses count too. */
function allow(key: string, limit: number, now: number) {
  const a = attempts.get(key);
  if (a && a.until > now && a.n >= limit) return false;
  attempts.set(key, { n: a && a.until > now ? a.n + 1 : 1, until: a && a.until > now ? a.until : now + WINDOW });
  return true;
}

/**
 * Guesses are limited per address and per email from that address, so nobody
 * can lock a company out by guessing its email from elsewhere.
 */
export async function login(emailInput: string, password: string, ip = "") {
  const email = emailInput.trim().toLowerCase();
  const now = Date.now();
  if (attempts.size > 10_000) for (const [k, v] of attempts) if (v.until < now) attempts.delete(k);
  if (!allow(`ip ${ip}`, 30, now) || !allow(`${ip} ${email}`, 8, now)) throw new AuthError(429, "Too many attempts. Try again in 15 minutes.");
  const user = one<CompanyUser & { password: string }>("select * from company_users where email = ?", email);
  const ok = await verifyPassword(password.slice(0, 200), user?.password ?? (await decoy));
  if (!user || !ok) throw new AuthError(401, "The email or the password is not right.");
  attempts.delete(`${ip} ${email}`);
  return session(user.id);
}

function session(userId: number) {
  const raw = token();
  run("delete from company_sessions where expires_at < ?", Date.now());
  run("insert into company_sessions (token_hash, user_id, expires_at) values (?, ?, ?)", hash(raw), userId, Date.now() + SESSION_MS);
  return { token: raw, maxAge: SESSION_MS / 1000 };
}

export const userOf = (raw: string | undefined) => raw
  ? one<CompanyUser>("select u.id, u.company_id, u.email from company_sessions s join company_users u on u.id = s.user_id where s.token_hash = ? and s.expires_at > ?", hash(raw), Date.now())
  : undefined;
export const logout = (raw: string) => run("delete from company_sessions where token_hash = ?", hash(raw));

// ---------------------------------------------- provider tokens, encrypted

function key() {
  const hex = process.env.COMPANY_SECRET_KEY?.trim() ?? "";
  if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error("COMPANY_SECRET_KEY must be 64 hex characters (openssl rand -hex 32).");
  return Buffer.from(hex, "hex");
}
export const canSeal = () => /^[0-9a-f]{64}$/i.test(process.env.COMPANY_SECRET_KEY?.trim() ?? "");

export function seal(text: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}
export function open(sealed: string) {
  const b = Buffer.from(sealed, "base64");
  const d = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}
