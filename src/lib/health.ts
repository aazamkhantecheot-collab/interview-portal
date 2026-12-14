import Anthropic from "@anthropic-ai/sdk";
import { google } from "googleapis";
import { db } from "./db";
import { driveConfigured } from "./drive";
import { aiProvider } from "./grade";
import { mailConfigured } from "./mail";
import { transcriberConfigured } from "./transcribe";

/** ok = working; warn = key works but the last real use failed; bad = not working. */
export type Health = { state: "ok" | "warn" | "bad"; reason?: string };

const TIMEOUT = 10_000;
const ok: Health = { state: "ok" };
const bad = (reason: string): Health => ({ state: "bad", reason });

function googleAuth() {
  const auth = new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
  auth.setCredentials({ refresh_token: process.env.GOOGLE_REFRESH_TOKEN });
  return auth;
}

/** Turns a Google API error into a short reason the HR team can act on. */
function googleReason(e: unknown): string {
  const err = e as { response?: { status?: number; data?: { error?: string | { message?: string } } }; code?: number | string; message?: string };
  const data = err.response?.data?.error;
  const code = typeof data === "string" ? data : "";
  const status = err.response?.status ?? (typeof err.code === "number" ? err.code : undefined);
  if (code === "invalid_grant") return "Google sign-in expired or was removed. Run npm run drive:auth again.";
  if (code === "invalid_client" || code === "unauthorized_client") return "Google client ID or secret is wrong.";
  if (status === 404) return "Drive folder not found. Check DRIVE_ROOT_FOLDER_ID.";
  if (status === 403) return typeof data === "object" && data?.message ? data.message.slice(0, 160) : "Google refused access (permission or API turned off).";
  if (status === 401) return "Google sign-in is no longer valid. Run npm run drive:auth again.";
  return `Could not reach Google: ${(err.message ?? String(e)).slice(0, 140)}`;
}

async function withTimeout<T>(p: Promise<T>): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("no answer within 10 seconds")), TIMEOUT))]);
}

async function checkDrive(): Promise<Health> {
  if (!driveConfigured()) return bad("Not set up: Google keys or DRIVE_ROOT_FOLDER_ID missing.");
  try {
    const r = await withTimeout(
      google.drive({ version: "v3", auth: googleAuth() }).files.get({ fileId: process.env.DRIVE_ROOT_FOLDER_ID!, fields: "id, trashed" }),
    );
    if (r.data.trashed) return bad("The Drive folder for videos is in the trash.");
    return ok;
  } catch (e) {
    return bad(googleReason(e));
  }
}

async function checkGmail(): Promise<Health> {
  if (!mailConfigured()) return bad("Not set up: Google keys missing.");
  try {
    const auth = googleAuth();
    const { token } = await withTimeout(auth.getAccessToken());
    if (!token) return bad("Google gave no sign-in. Run npm run drive:auth again.");
    const info = await withTimeout(auth.getTokenInfo(token));
    if (!info.scopes.includes("https://www.googleapis.com/auth/gmail.send")) return bad("Permission to send email is missing. Run npm run drive:auth and allow Gmail.");
    return ok;
  } catch (e) {
    return bad(googleReason(e));
  }
}

async function checkDeepgram(): Promise<Health> {
  if (!transcriberConfigured()) return bad("DEEPGRAM_API_KEY is missing.");
  try {
    const r = await fetch("https://api.deepgram.com/v1/projects", {
      headers: { Authorization: `Token ${process.env.DEEPGRAM_API_KEY}` },
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (r.status === 401 || r.status === 403) return bad("Deepgram key is wrong, expired or deleted.");
    if (r.status === 402) return bad("Deepgram credit is used up.");
    if (!r.ok) return bad(`Deepgram answered with error ${r.status}.`);
    return ok;
  } catch (e) {
    return bad(`Could not reach Deepgram: ${(e as Error).message.slice(0, 120)}`);
  }
}

async function checkOpenRouter(): Promise<Health> {
  try {
    const r = await fetch("https://openrouter.ai/api/v1/key", {
      headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}` },
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (r.status === 401 || r.status === 403) return bad("OpenRouter key is wrong, expired or deleted.");
    if (!r.ok) return bad(`OpenRouter answered with error ${r.status}.`);
    const d = (await r.json())?.data ?? {};
    if (typeof d.limit_remaining === "number" && d.limit_remaining <= 0) return bad("OpenRouter key has reached its spending limit.");
    const model = process.env.OPENROUTER_MODEL ?? "";
    if (model.endsWith(":free") && d.free_model_daily_requests?.remaining === 0) {
      return { state: "warn", reason: "Free model limit for today is used up; grading will fail until tomorrow." };
    }
    return ok;
  } catch (e) {
    return bad(`Could not reach OpenRouter: ${(e as Error).message.slice(0, 120)}`);
  }
}

async function checkClaude(): Promise<Health> {
  try {
    await withTimeout(new Anthropic().models.list({ limit: 1 }));
    return ok;
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (status === 401 || status === 403) return bad("Claude API key is wrong, expired or deleted.");
    return bad(`Could not reach Claude: ${(e as Error).message.slice(0, 120)}`);
  }
}

/** When the last real use of a service failed (and nothing worked after it), say so. */
function lastUse(table: "mail_log" | "ai_usage" | "stt_usage", what: string): Health {
  try {
    const row = db().prepare(`SELECT ok, created_at, error FROM ${table} ORDER BY id DESC LIMIT 1`).get() as
      | { ok: number; created_at: string; error?: string | null }
      | undefined;
    if (!row || row.ok) return ok;
    const at = new Date(row.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    return { state: "warn", reason: `Last ${what} failed (${at})${row.error ? `: ${row.error.slice(0, 120).replace(/[.\s]+$/, "")}` : ""}. Fixed? It clears after the next one works.` };
  } catch {
    return ok;
  }
}

const worst = (a: Health, b: Health): Health => (a.state === "bad" ? a : b.state === "bad" ? b : a.state === "warn" ? a : b);

/** Tests each outside service for real with a small free request. */
export async function checkAll() {
  const provider = aiProvider();
  const [drive, mail, speech, ai] = await Promise.all([
    checkDrive(),
    checkGmail(),
    checkDeepgram(),
    provider === "openrouter" ? checkOpenRouter() : checkClaude(),
  ]);
  return {
    drive,
    mail: worst(mail, lastUse("mail_log", "email")),
    speech: worst(speech, lastUse("stt_usage", "speech-to-text")),
    ai: worst(ai, lastUse("ai_usage", "AI grading")),
    checkedAt: new Date().toISOString(),
  };
}
