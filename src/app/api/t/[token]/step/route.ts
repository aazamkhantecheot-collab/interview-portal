import { z } from "zod";
import { requireCandidate } from "@/lib/candidateAuth";
import { closeVideo, openVideo, paperView, pickAnswer, saveVideo } from "@/lib/attempts";

type Ctx = { params: Promise<{ token: string }> };

const Id = z.number().int().positive();
const Body = z.discriminatedUnion("op", [
  /** The whole chance: parts, saved answers and time left. */
  z.object({ op: z.literal("paper"), attemptId: Id }),
  /** Save or clear (pick: null) one MCQ answer; pick is the option's position on screen. */
  z.object({ op: z.literal("pick"), attemptId: Id, pos: z.number().int().min(0).max(1000), pick: z.number().int().min(0).max(20).nullable() }),
  /** Open the video part (recording starts) and get its questions. */
  z.object({ op: z.literal("videoOpen"), attemptId: Id }),
  /** Save one video answer as a time range of the recording. */
  z.object({ op: z.literal("video"), attemptId: Id, pos: z.number().int().min(0).max(1000), answer: z.object({ start: z.number().min(0), end: z.number().min(0) }) }),
  /** Close the video part for good (recording stopped). */
  z.object({ op: z.literal("videoClose"), attemptId: Id }),
]);

/** Everything the candidate does during a chance, except recording pieces and Send. */
export async function POST(req: Request, { params }: Ctx) {
  const { token } = await params;
  const c = await requireCandidate(token);
  if (c instanceof Response) return c;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request." }, { status: 400 });
  const b = parsed.data;
  const r =
    b.op === "paper"
      ? paperView(c, b.attemptId)
      : b.op === "pick"
        ? pickAnswer(c, b.attemptId, b.pos, b.pick)
        : b.op === "videoOpen"
          ? openVideo(c, b.attemptId)
          : b.op === "video"
            ? saveVideo(c, b.attemptId, b.pos, b.answer)
            : closeVideo(c, b.attemptId);
  if ("error" in r) return Response.json({ error: r.error }, { status: r.status });
  return Response.json(r);
}
