import { isAdmin, unauthorized } from "@/lib/auth";
import { MAX_FILE_BYTES, jobStatus, qgenModels, startGeneration } from "@/lib/qgen";

/**
 * AI question maker. POST (form data) starts a job and returns its id; GET ?job=<id> tells how it is
 * going and gives the suggested questions when done. Nothing is saved to the test here.
 */
export async function POST(req: Request) {
  if (!(await isAdmin())) return unauthorized();
  const form = await req.formData().catch(() => null);
  if (!form) return Response.json({ error: "Nothing was sent." }, { status: 400 });
  const str = (k: string, max = 200) => String(form.get(k) ?? "").slice(0, max);
  const file = form.get("file");
  if (file instanceof File && file.size > MAX_FILE_BYTES) return Response.json({ error: "The file is larger than 15 MB." }, { status: 400 });
  const kind = str("kind") === "video" ? "video" : "mcq";
  const mode = str("mode") === "import" ? "import" : "generate";
  const count = Math.max(1, Math.min(kind === "video" ? 10 : 30, Number(str("count")) || 10));
  const text = str("text", 120_000);
  const hasFile = file instanceof File && file.size > 0;
  if (!hasFile && !text.trim() && mode === "import") return Response.json({ error: "Upload a file or paste the questions." }, { status: 400 });
  const job = startGeneration({
    testId: str("test", 60),
    level: Math.max(0, Number(str("level")) || 0),
    section: str("section", 40) || "auto",
    kind,
    mode,
    count,
    instructions: str("instructions", 2000),
    text,
    file: hasFile ? { name: file.name, type: file.type, data: Buffer.from(await file.arrayBuffer()) } : null,
  });
  return Response.json({ job });
}

export async function GET(req: Request) {
  if (!(await isAdmin())) return unauthorized();
  const id = new URL(req.url).searchParams.get("job") ?? "";
  if (!id) return Response.json({ models: process.env.OPENROUTER_API_KEY ? qgenModels() : [] });
  const j = jobStatus(id);
  if (!j) return Response.json({ error: "This AI job was not found. Please start it again." }, { status: 404 });
  return Response.json({ status: j.status, result: j.result ?? null, error: j.error ?? null });
}
