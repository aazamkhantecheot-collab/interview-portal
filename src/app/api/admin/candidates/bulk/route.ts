import { z } from "zod";
import { isAdmin, unauthorized } from "@/lib/auth";
import { MAX_IMPORT_ROWS, check } from "@/lib/importSheet";
import { createAndInvite, testRole } from "@/lib/invites";
import { testExists } from "@/lib/questions";

const Body = z.object({
  rows: z
    .array(z.object({ name: z.string().trim().max(120), email: z.string().trim().max(200), role: z.string().trim().max(120) }))
    .min(1)
    .max(MAX_IMPORT_ROWS),
  /** One test for the whole list; a row without a role gets the test's role. */
  test: z.string().trim().max(60),
});

/** Creates and emails every row HR confirmed. Rows are checked again here; each gets its own result. */
export async function POST(req: Request) {
  if (!(await isAdmin())) return unauthorized();
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: `Send between 1 and ${MAX_IMPORT_ROWS} candidates.` }, { status: 400 });
  const test = parsed.data.test;
  if (!testExists(test)) return Response.json({ error: "Please choose a test." }, { status: 400 });
  const role = testRole(test);

  const seen = new Set<string>();
  const results: { email: string; ok: boolean; emailed?: boolean; error?: string }[] = [];
  // One after another, so Gmail is not flooded.
  for (const r0 of parsed.data.rows) {
    const row = { ...r0, role: r0.role || role, test };
    const problem = check(row, seen);
    if (problem) {
      results.push({ email: row.email, ok: false, error: problem });
      continue;
    }
    const r = await createAndInvite(row, req);
    if ("error" in r) results.push({ email: row.email, ok: false, error: r.error });
    else results.push({ email: row.email, ok: true, emailed: r.emailed, error: r.emailed ? undefined : r.emailError });
  }
  return Response.json({ results });
}
