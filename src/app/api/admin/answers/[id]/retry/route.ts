import { after } from "next/server";
import { isAdmin, unauthorized } from "@/lib/auth";
import { getAnswer, updateAnswer } from "@/lib/db";
import { processAnswer } from "@/lib/process";

type Ctx = { params: Promise<{ id: string }> };

/** Run Drive upload + AI grading again for one answer (after fixing setup, or a failure). */
export async function POST(_req: Request, { params }: Ctx) {
  if (!(await isAdmin())) return unauthorized();
  const id = Number((await params).id);
  if (!getAnswer(id)) return Response.json({ error: "Answer not found" }, { status: 404 });
  updateAnswer(id, { status: "processing", error: null });
  after(() => processAnswer(id));
  return Response.json({ ok: true });
}
