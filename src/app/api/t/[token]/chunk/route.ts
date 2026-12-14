import { requireCandidate } from "@/lib/candidateAuth";
import { appendChunk, MAX_CHUNK_BYTES } from "@/lib/attempts";

type Ctx = { params: Promise<{ token: string }> };

/** One piece of the continuous camera recording: /chunk?a=<attemptId>&seq=<0,1,2…>, raw bytes in the body. */
export async function POST(req: Request, { params }: Ctx) {
  const { token } = await params;
  const c = await requireCandidate(token);
  if (c instanceof Response) return c;
  const url = new URL(req.url);
  const attemptId = Number(url.searchParams.get("a"));
  const seq = Number(url.searchParams.get("seq"));
  if (!Number.isInteger(attemptId) || !Number.isInteger(seq) || seq < 0) return Response.json({ error: "Invalid request." }, { status: 400 });
  const data = Buffer.from(await req.arrayBuffer());
  if (!data.length) return Response.json({ error: "Empty piece." }, { status: 400 });
  if (data.length > MAX_CHUNK_BYTES) return Response.json({ error: "Piece too large." }, { status: 413 });
  const r = appendChunk(c, attemptId, seq, req.headers.get("content-type") ?? "video/webm", data);
  if ("error" in r) return Response.json(r, { status: r.status });
  return Response.json(r);
}
