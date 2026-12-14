import { requireCandidate } from "@/lib/candidateAuth";
import { startAttempt } from "@/lib/attempts";

type Ctx = { params: Promise<{ token: string }> };

/** Starts a new chance at the test (the candidate has agreed and their camera is on). */
export async function POST(req: Request, { params }: Ctx) {
  const { token } = await params;
  const c = await requireCandidate(token);
  if (c instanceof Response) return c;
  const r = startAttempt(c, req.headers.get("user-agent"));
  if ("error" in r) return Response.json({ error: r.error }, { status: r.status });
  return Response.json(r);
}
