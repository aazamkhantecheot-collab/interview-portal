import { z } from "zod";
import { getCandidateByEmail, updateCandidate } from "@/lib/db";
import { loginCandidate, OTP_LOCK_MINUTES, OTP_MAX_TRIES, otpMatches } from "@/lib/candidateAuth";

// 6 digits for emailed codes; the testing code (TEST_OTP) may be shorter.
const Body = z.object({ email: z.string().trim().email().max(200), code: z.string().trim().regex(/^\d{4,8}$/) });

/** Step 2 of candidate login: check the code, then log this browser in (any older session ends). */
export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Enter the login code." }, { status: 400 });
  const c = getCandidateByEmail(parsed.data.email);
  if (!c || !c.otp_hash || !c.otp_expires_at) return Response.json({ error: "Please ask for a new code." }, { status: 400 });

  const t = Date.now();
  if (c.otp_locked_until && Date.parse(c.otp_locked_until) > t) {
    return Response.json({ error: "Too many wrong codes. Please wait and ask for a new code." }, { status: 429 });
  }
  if (Date.parse(c.otp_expires_at) < t) {
    updateCandidate(c.id, { otp_hash: null });
    return Response.json({ error: "This code has expired. Please ask for a new code." }, { status: 400 });
  }
  if (!otpMatches(c.id, parsed.data.code, c.otp_hash)) {
    const tries = c.otp_attempts + 1;
    if (tries >= OTP_MAX_TRIES) {
      updateCandidate(c.id, { otp_hash: null, otp_attempts: 0, otp_locked_until: new Date(t + OTP_LOCK_MINUTES * 60_000).toISOString() });
      return Response.json({ error: `Too many wrong codes. Please try again in ${OTP_LOCK_MINUTES} minutes.` }, { status: 429 });
    }
    updateCandidate(c.id, { otp_attempts: tries });
    const left = OTP_MAX_TRIES - tries;
    return Response.json({ error: `Wrong code. ${left} ${left === 1 ? "try" : "tries"} left.` }, { status: 400 });
  }

  await loginCandidate(c, req, "otp");
  return Response.json({ ok: true, token: c.token });
}
