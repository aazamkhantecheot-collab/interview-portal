import { LOGO_CID } from "./mail";

/** The emails the portal sends. Plain, readable, with a text version for every HTML one. */
const company = () => process.env.NEXT_PUBLIC_COMPANY_NAME || "Our company";
const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

function wrap(body: string) {
  return `<!doctype html><html><body style="margin:0;background:#f8f5f0;font-family:Arial,Helvetica,sans-serif;color:#1d1519">
<div style="max-width:520px;margin:0 auto;padding:24px 16px">
<table role="presentation" cellpadding="0" cellspacing="0" style="margin-bottom:14px"><tr>
<td style="padding-right:10px"><img src="cid:${LOGO_CID}" width="40" height="40" alt="" style="display:block;border-radius:50%"></td>
<td style="font-weight:bold;font-size:17px;color:#1d1519">${esc(company())}</td></tr></table>
<div style="height:4px;border-radius:4px 4px 0 0;background:#fd2a83;background-image:linear-gradient(90deg,#fd2a83,#ffe81f)"></div>
<div style="background:#fff;border:1px solid #ebe3dc;border-top:0;border-radius:0 0 10px 10px;padding:24px;font-size:15px;line-height:1.55">${body}</div>
<p style="font-size:12px;color:#6e6268;margin-top:12px">You received this email because you applied for a role at ${esc(company())}.</p>
</div></body></html>`;
}
const button = (href: string, label: string) =>
  `<p style="margin:20px 0"><a href="${esc(href)}" style="background:#c9155f;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;display:inline-block;font-weight:bold">${esc(label)}</a></p>`;
const dateText = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });

/**
 * The invite. With a personal link (link login) one click opens the test; otherwise the candidate
 * opens the portal and logs in with their email and an emailed code.
 */
export function inviteEmail(o: { name: string; role: string; email: string; portal: string; expiresAt: string; minutes: number; link?: string }) {
  const free = `Keep about ${o.minutes} minutes free to finish it in one sitting, and use a laptop or computer with a camera, a microphone and a stable internet connection.`;
  const subject = `Interview invitation: ${o.role} at ${company()}`;
  if (o.link) {
    const text = `Hello ${o.name},

You are invited to the online interview for the ${o.role} role at ${company()}.

Open your personal interview link to start the online assessment (no password or code needed):
${o.link}

This link is only for you. Please do not share it.
Please complete the assessment by ${dateText(o.expiresAt)}. ${free}

Best regards,
${company()} HR`;
    const html = wrap(`<p>Hello ${esc(o.name)},</p>
<p>You are invited to the online interview for the <b>${esc(o.role)}</b> role at ${esc(company())}.</p>
<p>Click the button to open your personal interview link and start the online assessment. No password or code is needed.</p>
${button(o.link, "Start my interview")}
<p style="font-size:13px;color:#6e6268">Button not working? Copy this link into your browser:<br><a href="${esc(o.link)}" style="color:#c9155f;word-break:break-all">${esc(o.link)}</a></p>
<p>This link is only for you. Please do not share it.</p>
<p>Please complete the assessment by <b>${dateText(o.expiresAt)}</b>. ${free}</p>
<p>Best regards,<br>${esc(company())} HR</p>`);
    return { subject, text, html };
  }
  const text = `Hello ${o.name},

You are invited to the online interview for the ${o.role} role at ${company()}.

1. Open the interview portal: ${o.portal}
2. Enter this email address: ${o.email}
3. Enter the 6-digit code we email you, then start your online assessment.

Please complete the assessment by ${dateText(o.expiresAt)}. ${free}

Best regards,
${company()} HR`;
  const html = wrap(`<p>Hello ${esc(o.name)},</p>
<p>You are invited to the online interview for the <b>${esc(o.role)}</b> role at ${esc(company())}.</p>
<ol style="padding-left:20px"><li>Open the interview portal.</li><li>Enter this email address: <b>${esc(o.email)}</b></li><li>Enter the 6-digit code we email you, then start your online assessment.</li></ol>
${button(o.portal, "Open interview portal")}
<p>Please complete the assessment by <b>${dateText(o.expiresAt)}</b>. ${free}</p>
<p>Best regards,<br>${esc(company())} HR</p>`);
  return { subject, text, html };
}

export function otpEmail(o: { name: string; code: string; minutes: number }) {
  const subject = `${o.code} is your ${company()} interview login code`;
  const text = `Hello ${o.name},

Your login code is: ${o.code}

It works for ${o.minutes} minutes and only once. Do not share it with anyone.
If you did not try to log in, you can ignore this email.`;
  const html = wrap(`<p>Hello ${esc(o.name)},</p>
<p>Your login code is:</p>
<p style="font-size:30px;font-weight:bold;letter-spacing:6px;margin:12px 0;color:#c9155f">${esc(o.code)}</p>
<p>It works for ${o.minutes} minutes and only once. Do not share it with anyone.</p>
<p style="color:#6e6268;font-size:13px">If you did not try to log in, you can ignore this email.</p>`);
  return { subject, text, html };
}


/** Public address of the portal for links in emails: APP_URL, or the address HR is using. */
export function portalUrl(req: Request) {
  return (process.env.APP_URL || new URL(req.url).origin).replace(/\/$/, "") + "/";
}
