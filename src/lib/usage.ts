import { db, now } from "./db";

/** Small usage records, so the dashboard can show how much of each service the portal used. */
export type MailKind = "invite" | "otp" | "round2";

export function logMail(kind: MailKind, ok: boolean, error?: string) {
  try {
    db().prepare("INSERT INTO mail_log (kind, ok, error, created_at) VALUES (?, ?, ?, ?)").run(kind, ok ? 1 : 0, error?.slice(0, 300) ?? null, now());
  } catch {
    /* usage records must never break the real work */
  }
}

export function logAi(r: { provider: string; model: string | null; promptTokens?: number; completionTokens?: number; cost?: number | null; ok: boolean; error?: string }) {
  try {
    db()
      .prepare("INSERT INTO ai_usage (provider, model, prompt_tokens, completion_tokens, cost, ok, error, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(r.provider, r.model, r.promptTokens ?? 0, r.completionTokens ?? 0, r.cost ?? null, r.ok ? 1 : 0, r.error?.slice(0, 300) ?? null, now());
  } catch {
    /* ignore */
  }
}

export function logStt(seconds: number, ok: boolean, error?: string) {
  try {
    db().prepare("INSERT INTO stt_usage (seconds, ok, error, created_at) VALUES (?, ?, ?, ?)").run(seconds, ok ? 1 : 0, error?.slice(0, 300) ?? null, now());
  } catch {
    /* ignore */
  }
}
