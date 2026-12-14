import { isAdmin, unauthorized } from "@/lib/auth";
import { deleteTest, readTestFile, saveTest, testUsage, testVersion } from "@/lib/testStore";

type Ctx = { params: Promise<{ id: string }> };

/** One test with all its questions and answers, and its version for saving. */
export async function GET(_req: Request, { params }: Ctx) {
  if (!(await isAdmin())) return unauthorized();
  const { id } = await params;
  const test = readTestFile(id);
  if (!test) return Response.json({ error: "Test not found." }, { status: 404 });
  return Response.json({ id, test, version: testVersion(id), candidates: testUsage(id) });
}

/** Saves the whole test. Chances already started keep the questions they started with. */
export async function PUT(req: Request, { params }: Ctx) {
  if (!(await isAdmin())) return unauthorized();
  const { id } = await params;
  const body = (await req.json().catch(() => null)) as { test?: unknown; version?: unknown } | null;
  if (!body || typeof body.version !== "number") return Response.json({ error: "Nothing to save." }, { status: 400 });
  const r = saveTest(id, body.test, body.version);
  if ("error" in r) return Response.json(r, { status: r.status });
  return Response.json(r);
}

export async function DELETE(_req: Request, { params }: Ctx) {
  if (!(await isAdmin())) return unauthorized();
  const { id } = await params;
  const r = deleteTest(id);
  if ("error" in r) return Response.json({ error: r.error }, { status: r.status });
  return Response.json(r);
}
