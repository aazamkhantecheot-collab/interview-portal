import { z } from "zod";
import { getCandidateByEmail, now, updateCandidate } from "@/lib/db";
import { loginBlocked, loginMode, maskEmail, newOtp, OTP_MAX_PER_HOUR, OTP_MINUTES, OTP_RESEND_SECONDS, otpHash, testOtp } from "@/lib/candidateAuth";
import { otpEmail } from "@/lib/emails";
import { sendMail } from "@/lib/mail";

const Body = z.object({ email: z.string().trim().email().max(200) });

/** Step 1 of candidate login: check the email is invited, then email a 6-digit code (testing: no email, fixed code). */
export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Please enter a valid email address." }, { status: 400 });
  const c = getCandidateByEmail(parsed.data.email);
  if (!c) {
    return Response.json({ error: "This email is not on our interview list. Use the email address the invite was sent to, or contact HR." }, { status: 404 });
  }
  const blocked = loginBlocked(c);
  if (blocked) return Response.json({ error: blocked }, { status: 403 });

  const t = Date.now();
  if (loginMode() === "link") {
    // Testing: no email and no waiting; the code is the fixed test code.
    const code = testOtp();
    updateCandidate(c.id, { otp_hash: otpHash(c.id, code), otp_expires_at: new Date(t + OTP_MINUTES * 60_000).toISOString(), otp_attempts: 0, otp_locked_until: null });
    return Response.json({ ok: true, sentTo: maskEmail(c.email), resendIn: 0, test: true, length: code.length });
  }
  if (c.otp_locked_until && Date.parse(c.otp_locked_until) > t) {
    const min = Math.ceil((Date.parse(c.otp_locked_until) - t) / 60_000);
    return Response.json({ error: `Too many wrong codes. Please try again in ${min} minute${min > 1 ? "s" : ""}.` }, { status: 429 });
  }
  if (c.otp_sent_at && t - Date.parse(c.otp_sent_at) < OTP_RESEND_SECONDS * 1000) {
    const wait = Math.ceil((OTP_RESEND_SECONDS * 1000 - (t - Date.parse(c.otp_sent_at))) / 1000);
    return Response.json({ error: `Please wait ${wait} seconds before asking for a new code.`, wait }, { status: 429 });
  }
  const freshWindow = !c.otp_window_start || t - Date.parse(c.otp_window_start) > 60 * 60_000;
  const sends = freshWindow ? 0 : c.otp_sends;
  if (sends >= OTP_MAX_PER_HOUR) {
    return Response.json({ error: "Too many codes requested. Please try again in an hour, or contact HR." }, { status: 429 });
  }

  const code = newOtp();
  updateCandidate(c.id, {
    otp_hash: otpHash(c.id, code),
    otp_expires_at: new Date(t + OTP_MINUTES * 60_000).toISOString(),
    otp_attempts: 0,
    otp_sent_at: now(),
    otp_sends: sends + 1,
    otp_window_start: freshWindow ? now() : c.otp_window_start,
  });
  try {
    await sendMail({ to: c.email, kind: "otp", ...otpEmail({ name: c.name, code, minutes: OTP_MINUTES }) });
  } catch (e) {
    if (process.env.NODE_ENV === "development") {
      // Local testing without Gmail: the code is printed in the server terminal only.
      console.warn(`[dev] Email not sent (${e instanceof Error ? e.message : e}). Login code for ${c.email}: ${code}`);
      return Response.json({ ok: true, sentTo: maskEmail(c.email), resendIn: OTP_RESEND_SECONDS, dev: true, length: 6 });
    }
    updateCandidate(c.id, { otp_hash: null, otp_sent_at: null });
    return Response.json({ error: "We could not send the code right now. Please try again in a few minutes or contact HR." }, { status: 502 });
  }
  return Response.json({ ok: true, sentTo: maskEmail(c.email), resendIn: OTP_RESEND_SECONDS, length: 6 });
}
