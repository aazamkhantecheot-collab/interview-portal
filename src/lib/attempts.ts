import fs from "node:fs";
import path from "node:path";
import {
  db,
  getAttempt,
  getCandidate,
  getAttempts,
  now,
  updateAttempt,
  updateCandidate,
  UPLOAD_DIR,
  type AttemptRow,
  type CandidateRow,
} from "./db";
import { asPaper, buildPaper, levelFor, maxAttempts, paperSeconds, publicParts, publicVideos, testFor, type Item, type PublicPart, type PublicVideo } from "./questions";

/**
 * The test as a series of chances (attempts). Each chance:
 * - has one clock for the whole test (the sum of every question's time), kept by the server,
 * - lets the candidate move freely: skip questions or whole MCQ parts and come back while time is left,
 * - has one video part, done in one go: the camera records only while it is open,
 *   uploaded in small pieces while the test runs,
 * - ends with a single Send (unanswered questions count as wrong), or by itself when the time is up.
 * Leaving the page (or opening the test again) ends the chance; the next one uses harder questions.
 */

/** Extra seconds allowed for network delay after the time is up. */
const GRACE_SEC = 5;
/** A video answer that was running when the time ran out may still be saved this long after. */
const VIDEO_GRACE_SEC = 30;
/** A chance with no activity for this long is treated as left. */
const IDLE_MS = 10 * 60_000;
export const MAX_CHUNK_BYTES = 20 * 1024 * 1024;
const MAX_RECORDING_BYTES = 600 * 1024 * 1024;

type VideoAnswer = { start: number; end: number };
type Answer = number | VideoAnswer | null;

const parse = <T>(s: string | null, fallback: T): T => {
  try {
    return s ? (JSON.parse(s) as T) : fallback;
  } catch {
    return fallback;
  }
};

export const paperOf = (a: AttemptRow) => asPaper(parse<unknown>(a.paper, null), a.level);
export const itemsOf = (a: AttemptRow) => parse<Item[]>(a.items, []);
export const answersOf = (a: AttemptRow) => parse<Answer[]>(a.answers, []);

export function activeAttempt(candidateId: number): AttemptRow | undefined {
  return db().prepare("SELECT * FROM attempts WHERE candidate_id = ? AND status = 'active' ORDER BY n DESC LIMIT 1").get(candidateId) as
    | AttemptRow
    | undefined;
}

/**
 * Called whenever the candidate's page loads: a chance that is still open means they left the
 * test (closed, refreshed or opened it again), so that chance is used up.
 * Returns the ids of chances that were just closed (their recordings are archived afterwards).
 */
export function closeOpenAttempts(c: CandidateRow): number[] {
  const open = db().prepare("SELECT * FROM attempts WHERE candidate_id = ? AND status = 'active'").all(c.id) as AttemptRow[];
  for (const a of open) markLeft(a);
  if (open.length) settleStage(c.id);
  return open.map((a) => a.id);
}

function markLeft(a: AttemptRow) {
  updateAttempt(a.id, { status: "left", ended_at: now() });
}

/** After a chance ends without Send: if no chances are left, the candidate did not finish. */
function settleStage(candidateId: number) {
  const atts = getAttempts(candidateId);
  const c = getCandidate(candidateId);
  if (c?.stage === "invited" && !atts.some((a) => a.status === "completed") && atts.length >= maxAttempts(testFor(c))) {
    updateCandidate(candidateId, { stage: "incomplete" });
  }
}

export function chancesInfo(c: CandidateRow) {
  const atts = getAttempts(c.id);
  const max = maxAttempts(testFor(c));
  return { used: atts.length, max, left: Math.max(0, max - atts.length), lastLeft: atts.at(-1)?.status === "left" };
}

export type StartResult = { attemptId: number; n: number; total: number; max: number } | { error: string; status: number };

export function startAttempt(c: CandidateRow, ua: string | null): StartResult {
  if (c.stage !== "invited") return { error: "The test is not open for this link.", status: 409 };
  if (activeAttempt(c.id)) return { error: "A test is already running in another window.", status: 409 };
  const test = testFor(c);
  const { used, max } = chancesInfo(c);
  if (used >= max) return { error: "You have used all your chances.", status: 409 };
  const n = used + 1;
  const level = levelFor(test, n);
  const { paper, items } = buildPaper(test, level);
  const t = now();
  const deadline = new Date(Date.now() + paperSeconds(paper, items) * 1000).toISOString();
  const r = db()
    .prepare(
      "INSERT INTO attempts (candidate_id, n, level, paper, items, pos, served_at, answers, status, started_at, last_seen_at, ua, deadline, video_state) VALUES (?, ?, ?, ?, ?, 0, NULL, ?, 'active', ?, ?, ?, ?, 'none')",
    )
    .run(c.id, n, level.name, JSON.stringify(paper), JSON.stringify(items), JSON.stringify(items.map(() => null)), t, t, ua?.slice(0, 300) ?? null, deadline);
  updateCandidate(c.id, { consent_at: c.consent_at ?? t, mcq_started_at: c.mcq_started_at ?? t });
  return { attemptId: Number(r.lastInsertRowid), n, total: items.length, max };
}

function ownActive(c: CandidateRow, attemptId: number): AttemptRow | { error: string; status: number } {
  const a = getAttempt(attemptId);
  if (!a || a.candidate_id !== c.id) return { error: "Test not found.", status: 404 };
  if (a.status !== "active") {
    return { error: a.status === "completed" ? "This test is already sent." : "This chance has ended because the test was left or opened again.", status: 409 };
  }
  if (Date.now() - Date.parse(a.last_seen_at) > IDLE_MS) {
    markLeft(a);
    settleStage(c.id);
    return { error: "This chance has ended because there was no activity for a long time.", status: 409 };
  }
  return a;
}

type Err = { error: string; status: number };
const TIME_UP: Err = { error: "The time for this test is up.", status: 409 };

/** Seconds left on the chance's clock (negative once it has run out). */
function secondsLeft(a: AttemptRow): number {
  const end = a.deadline ? Date.parse(a.deadline) : Date.parse(a.started_at) + 3 * 3600_000;
  return (end - Date.now()) / 1000;
}

/** The candidate's own answers as their page shows them: MCQ = position of the option on screen. */
function picksOf(items: Item[], answers: Answer[]) {
  const picks: Record<number, number> = {};
  const videos: number[] = [];
  items.forEach((it, i) => {
    const v = answers[i];
    if (it.t === "mcq" && typeof v === "number" && v >= 0) {
      const shown = it.o.indexOf(v);
      if (shown >= 0) picks[i] = shown;
    } else if (it.t === "video" && v && typeof v === "object") videos.push(i);
  });
  return { picks, videos };
}

export type PaperView = {
  parts: PublicPart[];
  secondsLeft: number;
  video: AttemptRow["video_state"];
  picks: Record<number, number>;
  videos: number[];
};

/** The whole chance for the candidate's page: every part, their answers so far and the time left. */
export function paperView(c: CandidateRow, attemptId: number): PaperView | Err {
  const a = ownActive(c, attemptId);
  if ("error" in a) return a;
  updateAttempt(a.id, { last_seen_at: now() });
  const items = itemsOf(a);
  return {
    parts: publicParts(paperOf(a), items),
    secondsLeft: Math.max(0, Math.floor(secondsLeft(a))),
    video: a.video_state,
    ...picksOf(items, answersOf(a)),
  };
}

/** Saves (or clears, with null) the answer to one MCQ. `pick` is the option's position on screen. */
export function pickAnswer(c: CandidateRow, attemptId: number, pos: number, pick: number | null): { ok: true; secondsLeft: number } | Err {
  const a = ownActive(c, attemptId);
  if ("error" in a) return a;
  if (secondsLeft(a) < -GRACE_SEC) return TIME_UP;
  const items = itemsOf(a);
  const it = items[pos];
  if (!it || it.t !== "mcq") return { error: "Question not found.", status: 400 };
  if (pick !== null && (pick < 0 || pick >= it.o.length)) return { error: "Invalid answer.", status: 400 };
  const answers = answersOf(a);
  answers[pos] = pick === null ? -1 : it.o[pick];
  updateAttempt(a.id, { answers: JSON.stringify(answers), last_seen_at: now() });
  return { ok: true, secondsLeft: Math.max(0, Math.floor(secondsLeft(a))) };
}

/** Opens the video part (the page starts recording now) and returns its questions. It cannot be opened again once done. */
export function openVideo(c: CandidateRow, attemptId: number): { videos: PublicVideo[]; think: number; answered: number[] } | Err {
  const a = ownActive(c, attemptId);
  if ("error" in a) return a;
  if (a.video_state === "done") return { error: "The video part is already done.", status: 409 };
  if (secondsLeft(a) < -GRACE_SEC) return TIME_UP;
  const items = itemsOf(a);
  const paper = paperOf(a);
  updateAttempt(a.id, { video_state: "open", last_seen_at: now() });
  return { videos: publicVideos(paper, items), think: paper.thinkSeconds, answered: picksOf(items, answersOf(a)).videos };
}

/** Saves one video answer: its start and end, in seconds of the video-part recording. Each question is answered once. */
export function saveVideo(c: CandidateRow, attemptId: number, pos: number, answer: unknown): { ok: true } | Err {
  const a = ownActive(c, attemptId);
  if ("error" in a) return a;
  if (a.video_state !== "open") return { error: "The video part is not open.", status: 409 };
  if (secondsLeft(a) < -VIDEO_GRACE_SEC) return TIME_UP;
  const items = itemsOf(a);
  const it = items[pos];
  if (!it || it.t !== "video") return { error: "Question not found.", status: 400 };
  const answers = answersOf(a);
  if (answers[pos]) return { ok: true }; // already saved (a network retry)
  const v = answer as Partial<VideoAnswer> | null;
  const limit = (paperOf(a).video[it.k]?.seconds ?? 120) + GRACE_SEC + 10;
  const ok = v && typeof v.start === "number" && typeof v.end === "number" && v.start >= 0 && v.end >= v.start && v.end - v.start <= limit;
  if (!ok) return { error: "Invalid answer.", status: 400 };
  answers[pos] = { start: Math.round(v.start! * 10) / 10, end: Math.round(v.end! * 10) / 10 };
  updateAttempt(a.id, { answers: JSON.stringify(answers), last_seen_at: now() });
  return { ok: true };
}

/** Closes the video part for good (the page has stopped recording). */
export function closeVideo(c: CandidateRow, attemptId: number): { ok: true } | Err {
  const a = ownActive(c, attemptId);
  if ("error" in a) return a;
  updateAttempt(a.id, { video_state: "done", last_seen_at: now() });
  return { ok: true };
}

export const recordingPath = (file: string) => path.join(UPLOAD_DIR, path.basename(file));

/** Adds the next piece of the video-section recording. Pieces must arrive in order (seq 0, 1, 2 …). */
export function appendChunk(c: CandidateRow, attemptId: number, seq: number, mime: string, data: Buffer) {
  const a = ownActive(c, attemptId);
  if ("error" in a) return a;
  if (seq < a.rec_chunks) return { ok: true as const, next: a.rec_chunks }; // already have it
  if (seq > a.rec_chunks) return { error: "Missing earlier recording piece.", status: 409, next: a.rec_chunks };
  if (a.rec_bytes + data.length > MAX_RECORDING_BYTES) return { error: "The recording is too large.", status: 413 };
  const ext = /mp4/.test(a.rec_mime ?? mime) ? "mp4" : "webm";
  const file = a.rec_file ?? `c${c.id}-attempt${a.n}-${Date.now()}.${ext}`;
  fs.appendFileSync(recordingPath(file), data);
  updateAttempt(a.id, {
    rec_file: file,
    rec_mime: a.rec_mime ?? (mime.split(";")[0] || "video/webm"),
    rec_bytes: a.rec_bytes + data.length,
    rec_chunks: a.rec_chunks + 1,
    last_seen_at: now(),
  });
  return { ok: true as const, next: a.rec_chunks + 1 };
}

export type SendResult = { ok: true; videoAnswers: number } | { error: string; status: number; next?: number };

/**
 * The single Send at the end: checks every recording piece arrived, scores the MCQs (an unanswered
 * question counts as wrong) and creates one answer row per video question (a time range of the
 * recording; a question with no answer is saved as skipped and not graded).
 */
export function sendAttempt(c: CandidateRow, attemptId: number, chunks: number, tabSwitches: number): SendResult {
  const a = ownActive(c, attemptId);
  if ("error" in a) return a;
  const items = itemsOf(a);
  if (a.rec_chunks < chunks) return { error: "Some of the recording has not arrived yet.", status: 409, next: a.rec_chunks };
  const paper = paperOf(a);
  const answers = answersOf(a);
  const hasRecording = !!a.rec_file && a.rec_bytes > 0;
  if (!hasRecording && items.some((x, i) => x.t === "video" && answers[i])) return { error: "No camera recording was received.", status: 409 };
  const sections = paper.sections.map((s) => ({ name: s.name, score: 0, total: 0 }));
  items.forEach((it, i) => {
    if (it.t !== "mcq") return;
    const s = sections[it.s ?? 0];
    if (!s) return;
    s.total++;
    if (answers[i] === paper.mcq[it.k]?.answer) s.score++;
  });
  const shown = sections.filter((s) => s.total > 0);
  const score = shown.reduce((n, s) => n + s.score, 0);
  const total = shown.reduce((n, s) => n + s.total, 0);

  const t = now();
  const d = db();
  d.exec("BEGIN");
  try {
    let qi = 0;
    for (const [i, it] of items.entries()) {
      if (it.t !== "video") continue;
      const v = answers[i] as VideoAnswer | null;
      const vq = paper.video[it.k];
      d.prepare(
        `INSERT INTO answers (candidate_id, q_index, file_name, mime, size, duration_sec, created_at, status, attempt_id, t_start, t_end, question, expected, error)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        c.id,
        qi++,
        a.rec_file ?? "",
        a.rec_mime ?? "video/webm",
        a.rec_bytes,
        v ? Math.round((v.end - v.start) * 10) / 10 : null,
        t,
        v ? "uploaded" : "skipped",
        a.id,
        v?.start ?? null,
        v?.end ?? null,
        vq?.q ?? "",
        JSON.stringify(vq?.expectedPoints ?? []),
        v ? null : "The candidate did not answer this question.",
      );
    }
    d.prepare(
      "UPDATE attempts SET status = 'completed', video_state = 'done', ended_at = ?, last_seen_at = ?, score = ?, total = ?, sections = ?, tab_switches = ? WHERE id = ?",
    ).run(
      t,
      t,
      score,
      total,
      JSON.stringify(shown),
      Math.max(0, Math.min(10_000, Math.floor(tabSwitches))),
      a.id,
    );
    d.prepare(
      "UPDATE candidates SET stage = 'processing', mcq_score = ?, mcq_total = ?, mcq_submitted_at = ?, r2_submitted_at = ?, tab_switches = ? WHERE id = ?",
    ).run(score, total, t, t, Math.max(0, Math.floor(tabSwitches)), c.id);
    d.exec("COMMIT");
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  }
  return { ok: true, videoAnswers: items.filter((x) => x.t === "video").length };
}
