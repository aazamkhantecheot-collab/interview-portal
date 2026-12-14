import { isAdmin, unauthorized } from "@/lib/auth";
import { db } from "@/lib/db";
import { driveConfigured, driveStorage } from "@/lib/drive";
import { aiProvider } from "@/lib/grade";
import { mailReady } from "@/lib/mail";
import { transcriberConfigured } from "@/lib/transcribe";

type Row = Record<string, number | string | null>;
const one = (sql: string, ...args: (string | number)[]) => db().prepare(sql).get(...args) as Row;
const since = (ms: number) => new Date(Date.now() - ms).toISOString();
const DAY = 86_400_000;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);

/** Usage of the four outside services: Google Drive, Gmail, speech-to-text and AI grading. */
export async function GET() {
  if (!(await isAdmin())) return unauthorized();
  const d1 = since(DAY);
  const d30 = since(30 * DAY);
  const startOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();

  // ---- Google Drive
  // One continuous recording per test chance (video answers are time ranges inside it).
  const local = one("SELECT COUNT(*) AS n, COALESCE(SUM(rec_bytes), 0) AS bytes FROM attempts WHERE rec_bytes > 0");
  let drive: Record<string, unknown> = { connected: driveConfigured(), videos: Number(local.n), videoBytes: Number(local.bytes) };
  if (driveConfigured()) {
    try {
      drive = { ...drive, ...(await driveStorage()) };
    } catch (e) {
      drive.error = errText(e);
    }
  }

  // ---- Gmail (counted by the portal itself)
  const mailCount = (from: string) =>
    db().prepare("SELECT kind, SUM(ok) AS sent, SUM(1 - ok) AS failed FROM mail_log WHERE created_at >= ? GROUP BY kind").all(from) as {
      kind: string; sent: number; failed: number;
    }[];
  const lastFail = one("SELECT error, created_at FROM mail_log WHERE ok = 0 ORDER BY id DESC LIMIT 1") as Row | undefined;
  const gmail = {
    connected: await mailReady(),
    dailyLimit: Number(process.env.GMAIL_DAILY_LIMIT) || 500,
    last24h: mailCount(d1),
    month: mailCount(startOfMonth),
    all: mailCount("0"),
    lastError: lastFail ?? null,
  };

  // ---- Speech-to-text (Deepgram)
  const stt = (from: string) => one("SELECT COALESCE(SUM(seconds), 0) AS sec, SUM(ok) AS ok, SUM(1 - ok) AS failed FROM stt_usage WHERE created_at >= ?", from);
  const transcribed = one("SELECT COUNT(*) AS n, COALESCE(SUM(duration_sec), 0) AS sec FROM answers WHERE transcript IS NOT NULL");
  const speech: Record<string, unknown> = {
    connected: transcriberConfigured(),
    today: stt(d1),
    month: stt(startOfMonth),
    all: stt("0"),
    storedVideos: { count: Number(transcribed.n), seconds: Number(transcribed.sec) },
    balance: null as null | { amount: number; units: string }[],
  };
  if (process.env.DEEPGRAM_API_KEY) {
    try {
      const h = { Authorization: `Token ${process.env.DEEPGRAM_API_KEY}` };
      const p = await fetch("https://api.deepgram.com/v1/projects", { headers: h, signal: AbortSignal.timeout(8000) }).then((r) => r.json());
      const id = p?.projects?.[0]?.project_id;
      if (id) {
        const b = await fetch(`https://api.deepgram.com/v1/projects/${id}/balances`, { headers: h, signal: AbortSignal.timeout(8000) }).then((r) => r.json());
        if (Array.isArray(b?.balances) && b.balances.length) speech.balance = b.balances.map((x: { amount: number; units: string }) => ({ amount: x.amount, units: x.units }));
      }
    } catch {
      /* balance is optional */
    }
  }

  // ---- AI grading
  const ai = (from: string) =>
    one(
      "SELECT COUNT(*) AS calls, SUM(ok) AS ok, SUM(1 - ok) AS failed, COALESCE(SUM(prompt_tokens), 0) AS tin, COALESCE(SUM(completion_tokens), 0) AS tout, SUM(cost) AS cost FROM ai_usage WHERE created_at >= ?",
      from,
    );
  const provider = aiProvider();
  const aiOut: Record<string, unknown> = {
    provider,
    model: provider === "openrouter" ? process.env.OPENROUTER_MODEL || "anthropic/claude-opus-5.5" : process.env.CLAUDE_MODEL || "claude-opus-5-5",
    today: ai(d1),
    month: ai(startOfMonth),
    all: ai("0"),
    last30: ai(d30),
    gradedAnswers: Number(one("SELECT COUNT(*) AS n FROM answers WHERE status = 'graded'").n),
    account: null as unknown,
  };
  if (provider === "openrouter" && process.env.OPENROUTER_API_KEY) {
    try {
      const h = { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}` };
      const [k, c] = await Promise.all([
        fetch("https://openrouter.ai/api/v1/key", { headers: h, signal: AbortSignal.timeout(8000) }).then((r) => r.json()),
        fetch("https://openrouter.ai/api/v1/credits", { headers: h, signal: AbortSignal.timeout(8000) }).then((r) => r.json()).catch(() => null),
      ]);
      const kd = k?.data ?? {};
      aiOut.account = {
        spentTotal: kd.usage ?? null,
        spentToday: kd.usage_daily ?? null,
        spentMonth: kd.usage_monthly ?? null,
        limit: kd.limit ?? null,
        limitRemaining: kd.limit_remaining ?? null,
        freeTier: kd.is_free_tier ?? null,
        freeDaily: kd.free_model_daily_requests ?? null,
        credits: c?.data?.total_credits ?? null,
      };
    } catch (e) {
      aiOut.accountError = errText(e);
    }
  }

  const tracked = one(
    "SELECT MIN(t) AS at FROM (SELECT MIN(created_at) AS t FROM mail_log UNION ALL SELECT MIN(created_at) FROM ai_usage UNION ALL SELECT MIN(created_at) FROM stt_usage)",
  );
  return Response.json({ drive, gmail, speech, ai: aiOut, trackedSince: tracked?.at ?? null, at: new Date().toISOString() });
}
