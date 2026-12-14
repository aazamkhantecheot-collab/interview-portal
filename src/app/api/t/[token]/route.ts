import { after } from "next/server";
import { closeOpenAttempts, chancesInfo } from "@/lib/attempts";
import { linkLogin, loginBlocked, loginMode, requireCandidate } from "@/lib/candidateAuth";
import { getCandidateByToken } from "@/lib/db";
import { getCandidate } from "@/lib/db";
import { archiveLeftRecording } from "@/lib/process";
import { levelFor, testFor, testMinutes } from "@/lib/questions";

type Ctx = { params: Promise<{ token: string }> };

/**
 * What the candidate's page should show. Loading the page while a chance is still running means
 * the candidate left the test (closed, refreshed or opened it again): that chance is used up.
 */
export async function GET(req: Request, { params }: Ctx) {
  const { token } = await params;
  let c = await requireCandidate(token);
  // Link login (testing): opening the personal invite link logs this browser in directly.
  if (c instanceof Response && c.status === 401 && loginMode() === "link") {
    const cand = getCandidateByToken(token)!;
    const blocked = loginBlocked(cand);
    if (blocked) return Response.json({ error: blocked }, { status: 403 });
    await linkLogin(cand, req);
    c = getCandidate(cand.id)!;
  }
  if (c instanceof Response) return c;

  const closed = closeOpenAttempts(c);
  if (closed.length) {
    after(async () => {
      for (const id of closed) await archiveLeftRecording(id).catch(() => {});
    });
    c = getCandidate(c.id)!;
  }

  const base = { name: c.name, role: c.role, stage: c.stage };
  if (c.stage === "invited") {
    const ch = chancesInfo(c);
    // What the next chance looks like, for the rules screen.
    const t = testFor(c);
    const level = levelFor(t, ch.used + 1);
    const sections = t.sections
      .map((s) => ({ name: s.name, count: Math.min(s.count, level.mcq[s.key]?.length ?? 0), seconds: s.seconds }))
      .filter((s) => s.count > 0);
    return Response.json({
      ...base,
      step: "welcome",
      chances: ch,
      justLeft: closed.length > 0,
      test: {
        title: t.title,
        minutes: testMinutes(t, level),
        sections,
        video: level.video.length
          ? { count: level.video.length, seconds: Math.max(...level.video.map((v) => v.seconds)), after: Math.min(t.videoAfterSection, sections.length) }
          : null,
      },
    });
  }
  if (c.stage === "incomplete") return Response.json({ ...base, step: "no_chances", chances: chancesInfo(c) });
  if (c.stage === "rej") return Response.json({ ...base, step: "closed" });
  return Response.json({ ...base, step: "sent" });
}
