import crypto from "node:crypto";
import { cookies } from "next/headers";
import { addLogin, db, getCandidateByToken, now, updateCandidate, type CandidateRow } from "./db";
import { clientCountry, clientIp } from "./device";

/**
 * How candidates log in, set by CANDIDATE_LOGIN in .env.local:
 * - "link" (default, for testing): the personal invite link logs them in directly, and on the
 *   portal page the code is always TEST_OTP (default 12345). No login email is sent.
 * - "otp": the invite links to the portal; they enter their email and get a 6-digit code by email.
 */
export const loginMode = (): "link" | "otp" => (process.env.CANDIDATE_LOGIN === "otp" ? "otp" : "link");
export const testOtp = () => (process.env.TEST_OTP || "12345").trim();

/**
 * Candidate login: email + one-time code (OTP) sent by email, or the invite link (see loginMode).
 * After login the browser holds a signed cookie for one candidate and one session.
 * A new login (for example on another device) replaces the old session.
 */
export const CANDIDATE_COOKIE = "ip_cand";
export const OTP_MINUTES = 10;
export const OTP_MAX_TRIES = 5;
export const OTP_LOCK_MINUTES = 15;
export const OTP_RESEND_SECONDS = 60;
export const OTP_MAX_PER_HOUR = 5;
export const inviteValidDays = () => Number(process.env.INVITE_VALID_DAYS) || 7;

function secret(): string {
  const base = process.env.SESSION_SECRET || process.env.ADMIN_PASSWORD;
  if (!base) throw new Error("Set ADMIN_PASSWORD (or SESSION_SECRET) in .env.local");
  return crypto.createHmac("sha256", base).update("interview-portal-candidate-v1").digest("hex");
}
const sign = (text: string) => crypto.createHmac("sha256", secret()).update(text).digest("hex");
const same = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function newOtp(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
}
export const otpHash = (candidateId: number, code: string) => sign(`otp:${candidateId}:${code}`);
export const otpMatches = (candidateId: number, code: string, hash: string) => same(otpHash(candidateId, code), hash);

/** Logs this browser in as the candidate (any older session ends) and records the login for HR. */
export async function loginCandidate(c: CandidateRow, req: Request, method: "otp" | "link") {
  const ua = (req.headers.get("user-agent") || "").slice(0, 300);
  // A test chance still running means it was going on another device (or tab) when this login came in.
  const running = db().prepare("SELECT n FROM attempts WHERE candidate_id = ? AND status = 'active'").get(c.id) as { n: number } | undefined;
  addLogin({
    candidate_id: c.id,
    at: now(),
    method,
    ua,
    ip: clientIp(req),
    country: clientCountry(req),
    new_device: c.session_id && c.session_ua !== ua ? 1 : 0,
    during_chance: running?.n ?? null,
  });
  const sid = await startSession(c.id);
  updateCandidate(c.id, {
    otp_hash: null,
    otp_expires_at: null,
    otp_attempts: 0,
    otp_locked_until: null,
    otp_sent_at: null,
    session_id: sid,
    session_ua: ua,
    last_login_at: now(),
    login_count: c.login_count + 1,
    // Logged in before from a different browser or device: HR sees this on the dashboard.
    device_changes: c.device_changes + (c.session_ua && c.session_ua !== ua ? 1 : 0),
  });
}

/**
 * Link login. If this same browser was logged in a few seconds ago (the page asks twice at once,
 * or opened twice), it gets that session again instead of a new one, so the two never knock
 * each other out.
 */
export async function linkLogin(c: CandidateRow, req: Request) {
  const ua = (req.headers.get("user-agent") || "").slice(0, 300);
  const recent = c.session_id && c.session_ua === ua && c.last_login_at && Date.now() - Date.parse(c.last_login_at) < 15_000;
  if (recent) await startSession(c.id, c.session_id!);
  else await loginCandidate(c, req, "link");
}

/** Why this candidate may not log in now (closed or expired invite), or null. */
export function loginBlocked(c: CandidateRow): string | null {
  if (c.stage === "rej") return "This application is closed. Thank you for your time.";
  if (c.stage === "invited" && !c.mcq_started_at && c.invite_expires_at && Date.parse(c.invite_expires_at) < Date.now()) {
    return "Your invite has expired. Please contact HR for a new invite.";
  }
  return null;
}

export async function startSession(candidateId: number, reuse?: string): Promise<string> {
  const sid = reuse ?? crypto.randomBytes(16).toString("base64url");
  (await cookies()).set(CANDIDATE_COOKIE, `${candidateId}.${sid}.${sign(`s:${candidateId}.${sid}`)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
  return sid;
}

async function sessionOf(): Promise<{ id: number; sid: string } | null> {
  const raw = (await cookies()).get(CANDIDATE_COOKIE)?.value;
  const [id, sid, sig] = raw?.split(".") ?? [];
  if (!id || !sid || !sig || !same(sig, sign(`s:${id}.${sid}`))) return null;
  return { id: Number(id), sid };
}

/**
 * For the candidate API routes: the candidate behind this link, only if this browser
 * is logged in as them with their current session. Otherwise an error response.
 */
export async function requireCandidate(token: string): Promise<CandidateRow | Response> {
  const c = getCandidateByToken(token);
  if (!c) return Response.json({ error: "This link is not valid." }, { status: 404 });
  const s = await sessionOf();
  if (!s || s.id !== c.id || !c.session_id || !same(s.sid, c.session_id)) {
    const other = s && s.id === c.id; // logged in here before, then logged in somewhere else
    return Response.json(
      { error: other ? "You were logged out because you logged in on another device. Please log in again." : "Please log in to continue.", login: true },
      { status: 401 },
    );
  }
  return c;
}

/** "ro****@gmail.com" style, to show where the code went. */
export function maskEmail(email: string) {
  const [user, domain] = email.split("@");
  return `${user.slice(0, 2)}${"*".repeat(Math.max(2, user.length - 2))}@${domain}`;
}
