import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { isAdmin, unauthorized } from "@/lib/auth";
import { db, getAnswers, getAttempts, getCandidate, updateCandidate, UPLOAD_DIR, type Stage } from "@/lib/db";
import { driveConfigured, trashDriveFile } from "@/lib/drive";
import { sendInvite, type MailResult } from "@/lib/invites";
import { maxAttempts, testFor } from "@/lib/questions";

type Ctx = { params: Promise<{ id: string }> };

const Body = z.object({
  action: z.enum(["reject", "shortlist", "reopen", "notes", "resend"]),
  notes: z.string().max(5000).optional(),
});

/** HR decisions: reject, shortlist, undo, save notes, or resend the invite. */
export async function POST(req: Request, { params }: Ctx) {
  if (!(await isAdmin())) return unauthorized();
  const id = Number((await params).id);
  const c = getCandidate(id);
  if (!c) return Response.json({ error: "Candidate not found" }, { status: 404 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid action" }, { status: 400 });
  const { action, notes } = parsed.data;

  const allowed: Record<string, Stage[]> = {
    reject: ["invited", "r1", "r2", "processing", "graded", "incomplete"],
    shortlist: ["graded", "processing"],
    reopen: ["short", "rej"],
    notes: ["invited", "r1", "r2", "processing", "graded", "short", "rej", "incomplete"],
    resend: ["invited"],
  };
  if (!allowed[action].includes(c.stage)) {
    return Response.json({ error: `Cannot ${action} at this stage` }, { status: 409 });
  }

  let mail: MailResult | null = null;
  if (action === "notes") updateCandidate(id, { hr_notes: notes ?? "" });
  if (action === "resend") mail = await sendInvite(c, req);
  if (action === "reject") updateCandidate(id, { stage: "rej" });
  if (action === "shortlist") updateCandidate(id, { stage: "short" });
  if (action === "reopen") {
    // Back to the step they were at before the decision.
    const atts = getAttempts(id);
    const back: Stage = atts.some((a) => a.status === "completed") || c.r2_submitted_at
      ? "graded"
      : atts.length >= maxAttempts(testFor(c))
        ? "incomplete"
        : "invited";
    updateCandidate(id, { stage: back });
  }
  return Response.json({ ok: true, ...(mail ?? {}) });
}

/**
 * Deletes a candidate from the portal: their answers, videos on this server and AI reports.
 * Their Google Drive folder is moved to the Drive trash, so it can still be restored from Drive for 30 days.
 */
export async function DELETE(_req: Request, { params }: Ctx) {
  if (!(await isAdmin())) return unauthorized();
  const id = Number((await params).id);
  const c = getCandidate(id);
  if (!c) return Response.json({ error: "Candidate not found" }, { status: 404 });
  // Skipped video questions of a chance with no recording have no file (empty name).
  const files = new Set([...getAnswers(id).map((a) => a.file_name), ...getAttempts(id).flatMap((a) => (a.rec_file ? [a.rec_file] : []))].filter(Boolean));

  db().exec("BEGIN");
  try {
    db().prepare("DELETE FROM answers WHERE candidate_id = ?").run(id);
    db().prepare("DELETE FROM attempts WHERE candidate_id = ?").run(id);
    db().prepare("DELETE FROM logins WHERE candidate_id = ?").run(id);
    db().prepare("DELETE FROM candidates WHERE id = ?").run(id);
    db().exec("COMMIT");
  } catch (e) {
    db().exec("ROLLBACK");
    throw e;
  }
  for (const f of files) fs.rmSync(path.join(UPLOAD_DIR, path.basename(f)), { force: true });

  let driveTrashed: boolean | null = null;
  if (c.drive_folder_id && driveConfigured()) {
    driveTrashed = await trashDriveFile(c.drive_folder_id).then(() => true, () => false);
  }
  return Response.json({ ok: true, driveTrashed });
}
