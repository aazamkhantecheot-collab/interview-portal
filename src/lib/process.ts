import fs from "node:fs";
import { recordingPath } from "./attempts";
import { getAnswer, getAnswers, getAttempt, getCandidate, updateAnswer, updateAttempt, updateCandidate, type AttemptRow } from "./db";
import { candidateFolder, downloadFromDrive, driveConfigured, uploadTextToDrive, uploadToDrive } from "./drive";
import { CRITERIA, gradeAnswer, type SavedGrading } from "./grade";
import { segment, transcribe, transcriberConfigured, type Transcript } from "./transcribe";
import { logStt } from "./usage";

const running = new Set<number>();

/**
 * Pipeline for a sent test (one continuous recording with one or more video questions inside):
 * 1. upload the recording to Google Drive (candidate's folder), then remove the local copy
 * 2. speech-to-text for the whole recording, once
 * 3. for each video question: cut its time range out of the transcript and grade it
 * 4. save a text report per video question next to the recording in Drive
 */
export async function processAttempt(attemptId: number): Promise<void> {
  if (running.has(attemptId)) return;
  running.add(attemptId);
  try {
    await run(attemptId);
  } finally {
    running.delete(attemptId);
  }
}

/** Run the grading again for the answer's whole test recording (the Retry button). */
export async function processAnswer(answerId: number): Promise<void> {
  const a = getAnswer(answerId);
  if (a?.attempt_id) await processAttempt(a.attempt_id);
}

async function ensureFolder(candidateId: number): Promise<string> {
  const c = getCandidate(candidateId)!;
  if (c.drive_folder_id) return c.drive_folder_id;
  const id = await candidateFolder(c.role, c.name, c.id);
  updateCandidate(c.id, { drive_folder_id: id });
  return id;
}

/** Uploads the attempt's recording to Drive once; afterwards the local file is deleted to save disk. */
async function toDrive(att: AttemptRow, label: string): Promise<AttemptRow> {
  if (!driveConfigured() || att.drive_file_id || !att.rec_file) return att;
  const local = recordingPath(att.rec_file);
  if (!fs.existsSync(local)) return att;
  try {
    const folderId = await ensureFolder(att.candidate_id);
    const ext = /mp4/.test(att.rec_mime ?? "") ? ".mp4" : ".webm";
    const up = await uploadToDrive({ folderId, name: `${label}${ext}`, mime: att.rec_mime ?? "video/webm", data: fs.readFileSync(local) });
    updateAttempt(att.id, { drive_file_id: up.id, drive_link: up.link, drive_error: null });
    fs.rmSync(local, { force: true });
    return { ...att, drive_file_id: up.id, drive_link: up.link };
  } catch (e) {
    updateAttempt(att.id, { drive_error: errText(e) });
    return { ...att, drive_error: errText(e) };
  }
}

async function readRecording(att: AttemptRow): Promise<Buffer> {
  const local = att.rec_file ? recordingPath(att.rec_file) : "";
  if (local && fs.existsSync(local)) return fs.readFileSync(local);
  if (att.drive_file_id) return downloadFromDrive(att.drive_file_id);
  throw new Error("The recording file is missing.");
}

async function run(attemptId: number) {
  let att = getAttempt(attemptId);
  if (!att || att.status !== "completed") return;
  const c = getCandidate(att.candidate_id);
  if (!c) return;
  // Questions the candidate did not answer are kept as "skipped" and not graded.
  const vids = getAnswers(c.id).filter((a) => a.attempt_id === att!.id && a.status !== "skipped");
  for (const v of vids) updateAnswer(v.id, { status: "processing", error: null });

  att = await toDrive(att, `Video answers (chance ${att.n})`);
  for (const v of vids) {
    updateAnswer(v.id, { drive_file_id: att.drive_file_id, drive_link: att.drive_link, drive_error: att.drive_error });
  }

  if (!vids.length) return refreshStage(c.id);
  if (!transcriberConfigured()) {
    for (const v of vids) updateAnswer(v.id, { status: "needs_setup", error: "Speech-to-text is not set up yet (DEEPGRAM_API_KEY missing)." });
    return;
  }

  let whole: Transcript;
  try {
    const data = await readRecording(att);
    try {
      whole = await transcribe(data, att.rec_mime ?? "video/webm");
      logStt(whole.metrics.durationSec, true);
    } catch (e) {
      logStt(0, false, errText(e));
      throw e;
    }
  } catch (e) {
    for (const v of vids) updateAnswer(v.id, { status: "failed", error: errText(e) });
    return refreshStage(c.id);
  }

  for (const v of vids) {
    try {
      if (v.t_start == null || v.t_end == null) throw new Error("The time of this answer in the recording is unknown.");
      const part = segment(whole.words, v.t_start, v.t_end);
      updateAnswer(v.id, { transcript: part.text, metrics: JSON.stringify(part.metrics), duration_sec: part.metrics.durationSec });
      const expected = safeList(v.expected);
      const grading = await gradeAnswer({
        question: v.question ?? "",
        expectedPoints: expected,
        transcript: part.text,
        metrics: part.metrics,
        role: c.role,
      });
      if (!getAnswer(v.id)) continue; // candidate deleted meanwhile
      updateAnswer(v.id, { grades: JSON.stringify(grading), status: "graded", error: null });
      if (att.drive_file_id && c.drive_folder_id) {
        uploadTextToDrive(c.drive_folder_id, `Video question ${v.q_index + 1} report.txt`, reportText(v.q_index, v.question ?? "", part.text, grading)).catch(() => {});
      }
    } catch (e) {
      updateAnswer(v.id, { status: "failed", error: errText(e) });
    }
  }
  refreshStage(c.id);
}

/** A chance the candidate left: keep its video-section recording in Drive for HR (not graded). */
export async function archiveLeftRecording(attemptId: number) {
  const att = getAttempt(attemptId);
  if (!att || att.status !== "left") return;
  await toDrive(att, `Video answers (chance ${att.n}, left early)`);
}

/** After the test is sent, move the candidate to "graded" once every answered video question is graded. */
export function refreshStage(candidateId: number) {
  const c = getCandidate(candidateId);
  if (!c || c.stage !== "processing") return;
  const answers = getAnswers(candidateId);
  if (answers.every((x) => x.status === "graded" || x.status === "skipped")) updateCandidate(candidateId, { stage: "graded" });
}

function safeList(s: string | null): string[] {
  try {
    const v = s ? JSON.parse(s) : [];
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

function reportText(i: number, q: string, transcript: string, g: SavedGrading) {
  return [
    `Video question ${i + 1}: ${q}`,
    "",
    ...CRITERIA.map((k) => `${k[0].toUpperCase() + k.slice(1)}: ${g[k].grade} - ${g[k].reason}`),
    "",
    `Summary: ${g.summary}`,
    g.strengths.length ? `Strengths: ${g.strengths.join("; ")}` : "",
    g.concerns.length ? `Concerns: ${g.concerns.join("; ")}` : "",
    g.gradedBy ? `Graded by: ${g.gradedBy}` : "",
    "",
    "Transcript:",
    transcript,
  ].join("\n");
}

function errText(e: unknown) {
  return (e instanceof Error ? e.message : String(e)).slice(0, 500);
}
