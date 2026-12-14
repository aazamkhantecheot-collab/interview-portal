import { z } from "zod";
import { isAdmin, unauthorized } from "@/lib/auth";
import { db, type AnswerRow, type AttemptRow, type CandidateRow, type LoginRow } from "@/lib/db";
import { parseDevice } from "@/lib/device";
import { answersOf, itemsOf } from "@/lib/attempts";
import { listTests, maxAttempts, testExists, testFor } from "@/lib/questions";
import { CRITERIA, letterValue, toLetter, type Grading } from "@/lib/grade";
import { folderLink } from "@/lib/drive";
import { createAndInvite } from "@/lib/invites";
import { loginMode } from "@/lib/candidateAuth";
import { portalUrl } from "@/lib/emails";

/** All candidates with their full report data for the dashboard. */
export async function GET(req: Request) {
  if (!(await isAdmin())) return unauthorized();
  const cands = db().prepare("SELECT * FROM candidates ORDER BY id DESC").all() as CandidateRow[];
  const answers = db().prepare("SELECT * FROM answers ORDER BY q_index").all() as AnswerRow[];
  const attempts = db().prepare("SELECT * FROM attempts ORDER BY n").all() as AttemptRow[];
  const logins = db().prepare("SELECT * FROM logins ORDER BY at DESC").all() as LoginRow[];

  const list = cands.map((c) => {
    const mine = answers.filter((a) => a.candidate_id === c.id);
    const vids = mine.map((a) => {
      const grades = a.grades ? (JSON.parse(a.grades) as Grading) : null;
      return {
        id: a.id,
        q: a.q_index,
        question: a.question ?? "",
        attemptId: a.attempt_id,
        tStart: a.t_start,
        tEnd: a.t_end,
        status: a.status,
        error: a.error,
        durationSec: a.duration_sec,
        driveLink: a.drive_link,
        driveError: a.drive_error,
        transcript: a.transcript,
        metrics: a.metrics ? JSON.parse(a.metrics) : null,
        grades,
      };
    });
    const graded = vids.filter((v) => v.grades);
    const critAvg = Object.fromEntries(
      CRITERIA.map((k) => [
        k,
        graded.length ? toLetter(graded.reduce((s, v) => s + letterValue(v.grades![k].grade), 0) / graded.length) : null,
      ]),
    );
    const all = graded.flatMap((v) => CRITERIA.map((k) => letterValue(v.grades![k].grade)));
    const mineAtt = attempts.filter((a) => a.candidate_id === c.id);
    const done = mineAtt.find((a) => a.status === "completed");
    const minutes = done?.ended_at ? Math.max(1, Math.round((Date.parse(done.ended_at) - Date.parse(done.started_at)) / 60000)) : null;
    const test = testFor(c);
    const tries = mineAtt.map((a) => {
      const items = itemsOf(a);
      const ans = answersOf(a);
      return {
        id: a.id,
        n: a.n,
        level: a.level,
        status: a.status,
        startedAt: a.started_at,
        endedAt: a.ended_at,
        // Questions only (section screens do not count). Reached = questions answered so far.
        steps: items.filter((it) => it.t === "mcq" || it.t === "video").length,
        reached: items.filter((it, i) => (it.t === "mcq" && typeof ans[i] === "number" && (ans[i] as number) >= 0) || (it.t === "video" && !!ans[i])).length,
        mcqAnswered: items.filter((it, i) => it.t === "mcq" && typeof ans[i] === "number" && (ans[i] as number) >= 0).length,
        score: a.score,
        total: a.total,
        sections: a.sections ? (JSON.parse(a.sections) as { name: string; score: number; total: number }[]) : null,
        tabSwitches: a.tab_switches,
        device: a.ua ? parseDevice(a.ua).label : null,
        recording: a.rec_bytes > 0 ? { mb: Math.round((a.rec_bytes / 1048576) * 10) / 10, driveLink: a.drive_link, driveError: a.drive_error } : null,
      };
    });
    return {
      id: c.id,
      name: c.name,
      email: c.email,
      role: c.role,
      test: { id: test.id, title: test.title, passPercent: test.passPercent },
      stage: c.stage,
      token: c.token,
      createdAt: c.created_at,
      hrNotes: c.hr_notes,
      mcq:
        c.mcq_score != null
          ? { score: c.mcq_score, total: c.mcq_total, minutes, tabSwitches: c.tab_switches, submittedAt: c.mcq_submitted_at }
          : null,
      vids,
      attempts: tries,
      logins: logins
        .filter((l) => l.candidate_id === c.id)
        .map((l) => ({
          at: l.at,
          method: l.method,
          device: parseDevice(l.ua),
          ip: l.ip,
          country: l.country,
          newDevice: l.new_device === 1,
          duringChance: l.during_chance,
        })),
      chances: maxAttempts(test),
      critAvg,
      overall: all.length ? toLetter(all.reduce((a, b) => a + b, 0) / all.length) : null,
      driveFolder: c.drive_folder_id ? folderLink(c.drive_folder_id) : null,
      invite: { sentAt: c.invite_sent_at, expiresAt: c.invite_expires_at, error: c.invite_error },
      login: { count: c.login_count, last: c.last_login_at, deviceChanges: c.device_changes },
    };
  });

  return Response.json({
    candidates: list,
    tests: listTests().map((t) => ({ id: t.id, title: t.title, role: t.role })),
    loginMode: loginMode(),
    portal: portalUrl(req), // same address the invite emails use
  });
}

const Invite = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(200),
  role: z.string().trim().max(120).default(""),
  test: z.string().trim().max(60),
});

/** Create a candidate and email them the invite (they log in on the portal with this email). */
export async function POST(req: Request) {
  if (!(await isAdmin())) return unauthorized();
  const parsed = Invite.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Please fill name, a valid email and the test." }, { status: 400 });
  if (!testExists(parsed.data.test)) return Response.json({ error: "Please choose a test." }, { status: 400 });
  const r = await createAndInvite(parsed.data, req);
  if ("error" in r) return Response.json({ error: r.error }, { status: 409 });
  return Response.json(r);
}
