import { after } from "next/server";
import { z } from "zod";
import { requireCandidate } from "@/lib/candidateAuth";
import { sendAttempt } from "@/lib/attempts";
import { processAttempt } from "@/lib/process";

type Ctx = { params: Promise<{ token: string }> };

const Body = z.object({
  attemptId: z.number().int().positive(),
  chunks: z.number().int().min(0).max(100_000),
  tabSwitches: z.number().int().min(0).max(10_000),
});

/** The single Send at the end of the test. The recording is then checked by the AI in the background. */
export async function POST(req: Request, { params }: Ctx) {
  const { token } = await params;
  const c = await requireCandidate(token);
  if (c instanceof Response) return c;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request." }, { status: 400 });
  const r = sendAttempt(c, parsed.data.attemptId, parsed.data.chunks, parsed.data.tabSwitches);
  if ("error" in r) return Response.json(r, { status: r.status });
  after(() => processAttempt(parsed.data.attemptId));
  return Response.json(r);
}
