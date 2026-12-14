import { newToken } from "./auth";
import { db, getCandidate, now, updateCandidate, type CandidateRow } from "./db";
import { inviteValidDays, loginMode } from "./candidateAuth";
import { inviteEmail, portalUrl } from "./emails";
import { testFor, testMinutes } from "./questions";
import { sendMail } from "./mail";

export type MailResult = { emailed: boolean; emailError?: string };

/** Emails the invite and (re)starts the invite's validity window. Never throws. */
export async function sendInvite(c: CandidateRow, req: Request): Promise<MailResult> {
  const expiresAt = new Date(Date.now() + inviteValidDays() * 86_400_000).toISOString();
  updateCandidate(c.id, { invite_expires_at: expiresAt });
  try {
    const portal = portalUrl(req);
    const link = loginMode() === "link" ? `${portal}t/${encodeURIComponent(c.token)}` : undefined;
    await sendMail({ to: c.email, kind: "invite", ...inviteEmail({ name: c.name, role: c.role, email: c.email, portal, expiresAt, minutes: testMinutes(testFor(c)), link }) });
    updateCandidate(c.id, { invite_sent_at: now(), invite_error: null });
    return { emailed: true };
  } catch (e) {
    const emailError = e instanceof Error ? e.message : String(e);
    updateCandidate(c.id, { invite_error: emailError });
    return { emailed: false, emailError };
  }
}


/** The role name a test fills in when HR leaves the role empty. */
export function testRole(id: string): string {
  const t = testFor({ test_id: id });
  return t.role || t.title;
}

/** Name of the open interview for this email, if any (one open interview per email). */
export function openInterviewFor(email: string): { name: string; role: string } | undefined {
  return db()
    .prepare("SELECT name, role FROM candidates WHERE lower(email) = lower(?) AND stage IN ('invited','r1','r2','processing') LIMIT 1")
    .get(email.trim()) as { name: string; role: string } | undefined;
}

/** Creates a candidate and emails the invite. Returns an error instead if the email already has an open interview. */
export async function createAndInvite(
  input: { name: string; email: string; role: string; test: string },
  req: Request,
): Promise<({ id: number; token: string } & MailResult) | { error: string }> {
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  const role = input.role.trim() || testRole(input.test);
  const open = openInterviewFor(email);
  if (open) return { error: `This email already has an interview in progress (${open.name}, ${open.role}).` };
  const token = newToken();
  const r = db()
    .prepare("INSERT INTO candidates (token, name, email, role, test_id, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(token, name, email, role, input.test, now());
  const id = Number(r.lastInsertRowid);
  const mail = await sendInvite(getCandidate(id)!, req);
  return { id, token, ...mail };
}
