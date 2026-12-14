import { z } from "zod";
import { isAdmin, unauthorized } from "@/lib/auth";
import { createTest, testSummaries } from "@/lib/testStore";

/** Every test with question counts, for the Question bank. */
export async function GET() {
  if (!(await isAdmin())) return unauthorized();
  return Response.json({ tests: testSummaries() });
}

const Create = z.object({
  title: z.string().trim().min(1).max(120),
  role: z.string().trim().max(120).default(""),
  copyFrom: z.string().trim().max(60).optional(),
  withQuestions: z.boolean().optional(),
});

/** A new test (for a new role): empty, or a copy of another test. */
export async function POST(req: Request) {
  if (!(await isAdmin())) return unauthorized();
  const parsed = Create.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Please give the test a name." }, { status: 400 });
  const r = createTest(parsed.data);
  if ("error" in r) return Response.json(r, { status: 400 });
  return Response.json(r);
}
