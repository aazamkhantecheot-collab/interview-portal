import fs from "node:fs";
import path from "node:path";
import { google, type gmail_v1 } from "googleapis";
import { logMail, type MailKind } from "./usage";

/**
 * Sends email from the connected Google account (the same one used for Drive)
 * through the Gmail API. Needs the gmail.send permission: run `npm run drive:auth` once.
 */
const SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";

function googleAuth() {
  const auth = new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
  auth.setCredentials({ refresh_token: process.env.GOOGLE_REFRESH_TOKEN });
  return auth;
}

export function mailConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REFRESH_TOKEN);
}

let checked: { at: number; ok: boolean } | null = null;
/** True when the saved Google sign-in includes permission to send email (cached for 10 minutes). */
export async function mailReady(): Promise<boolean> {
  if (!mailConfigured()) return false;
  if (checked && Date.now() - checked.at < 10 * 60_000) return checked.ok;
  let ok = false;
  try {
    const auth = googleAuth();
    const { token } = await auth.getAccessToken();
    ok = Boolean(token && (await auth.getTokenInfo(token)).scopes.includes(SEND_SCOPE));
  } catch {
    ok = false;
  }
  checked = { at: Date.now(), ok };
  return ok;
}

let client: gmail_v1.Gmail | null = null;
function gmail() {
  if (!client) client = google.gmail({ version: "v1", auth: googleAuth() });
  return client;
}

const encodeHeader = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`);
const b64lines = (s: string) => Buffer.from(s, "utf8").toString("base64").replace(/.{76}/g, "$&\r\n");

/** Content-ID of the logo attached inside every email (HTML uses src="cid:..."). */
export const LOGO_CID = "logo@interview-portal";
let logo: Buffer | null | undefined;
function logoBytes(): Buffer | null {
  if (logo === undefined) {
    try {
      logo = fs.readFileSync(path.join(process.cwd(), "public", "logo-email.png"));
    } catch {
      logo = null;
    }
  }
  return logo;
}

export async function sendMail(opts: { to: string; subject: string; text: string; html: string; kind: MailKind }) {
  try {
    await send(opts);
    logMail(opts.kind, true);
  } catch (e) {
    logMail(opts.kind, false, e instanceof Error ? e.message : String(e));
    throw e;
  }
}

async function send(opts: { to: string; subject: string; text: string; html: string }) {
  if (!mailConfigured()) throw new Error("Email is not set up (Google account not connected).");
  if (/[\r\n]/.test(opts.to)) throw new Error("Invalid email address.");
  const id = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
  const boundary = `alt_${id}`;
  const related = `rel_${id}`;
  const img = logoBytes();
  const html = img ? opts.html : opts.html.replace(/<img[^>]*cid:[^>]*>/g, "");
  const fromName = process.env.MAIL_FROM_NAME || process.env.NEXT_PUBLIC_COMPANY_NAME;
  const fromAddr = process.env.MAIL_FROM_ADDRESS;
  const lines = [
    ...(fromName && fromAddr ? [`From: ${encodeHeader(fromName)} <${fromAddr}>`] : []),
    `To: ${opts.to}`,
    `Subject: ${encodeHeader(opts.subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/related; boundary="${related}"`,
    "",
    `--${related}`,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    b64lines(opts.text),
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    b64lines(html),
    `--${boundary}--`,
    ...(img
      ? [
          `--${related}`,
          'Content-Type: image/png; name="logo.png"',
          "Content-Transfer-Encoding: base64",
          `Content-ID: <${LOGO_CID}>`,
          'Content-Disposition: inline; filename="logo.png"',
          "",
          img.toString("base64").replace(/.{76}/g, "$&\r\n"),
        ]
      : []),
    `--${related}--`,
    "",
  ];
  try {
    await gmail().users.messages.send({ userId: "me", requestBody: { raw: Buffer.from(lines.join("\r\n")).toString("base64url") } });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/insufficient|scope|permission/i.test(msg)) {
      checked = { at: Date.now(), ok: false };
      throw new Error("Gmail permission missing. Run `npm run drive:auth` once and allow sending email.");
    }
    if (/has not been used|is disabled/i.test(msg)) throw new Error("Gmail API is not turned on in Google Cloud (see README).");
    throw new Error(`Email could not be sent: ${msg.slice(0, 200)}`);
  }
}
