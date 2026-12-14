import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { randomUUID } from "node:crypto";
import { unzipSync, strFromU8 } from "fflate";
import { z } from "zod";
import { aiProvider } from "./grade";
import { readTable } from "./importSheet";
import { listTests, type TestDef } from "./questions";
import { McqSchema, VideoSchema } from "./testStore";
import { logAi } from "./usage";

/**
 * The AI question maker for the Question bank: reads an uploaded file (a question paper, sample
 * questions, a job description or notes) and either takes the questions out of it ("import") or
 * writes new ones like it ("generate"). Nothing is saved here: HR checks the result and adds it.
 *
 * It runs as a background job, because a long answer from the AI can take longer than the
 * Cloudflare tunnel waits for one request.
 */

export const MAX_FILE_BYTES = 15 * 1024 * 1024;
const MAX_TEXT = 120_000;

export type GenRequest = {
  testId: string;
  level: number;
  /** A section key, or "auto" to let the AI place each question. */
  section: string;
  kind: "mcq" | "video";
  mode: "import" | "generate";
  count: number;
  instructions: string;
  text: string;
  file: { name: string; type: string; data: Buffer } | null;
};

const OutSchema = z.object({
  questions: z.array(
    z.object({
      section: z.string(),
      q: z.string(),
      options: z.array(z.string()),
      answer: z.number().int(),
      note: z.string(),
    }),
  ),
  video: z.array(z.object({ q: z.string(), cover: z.array(z.string()), seconds: z.number().int(), expectedPoints: z.array(z.string()) })),
  summary: z.string(),
});
type Out = z.infer<typeof OutSchema>;

/** One suggested question as HR sees it: with any problem found in it. */
export type Suggested =
  | { kind: "mcq"; section: string; q: string; options: string[]; answer: number; note: string; problem: string | null }
  | { kind: "video"; q: string; cover: string[]; seconds: number; expectedPoints: string[]; note: string; problem: string | null };
export type GenResult = { items: Suggested[]; summary: string; model: string };

/* ---------------- Reading the uploaded file ---------------- */

type Source = { text: string; pdf?: Buffer; image?: { data: Buffer; type: string } };

async function readSource(f: GenRequest["file"], pasted: string): Promise<Source> {
  const pastedText = pasted.trim();
  if (!f) return { text: pastedText };
  const name = f.name.toLowerCase();
  const add = (t: string) => ({ text: [t.trim(), pastedText].filter(Boolean).join("\n\n").slice(0, MAX_TEXT) });
  if (name.endsWith(".pdf") || f.type === "application/pdf") {
    // Read the text here: cheaper, and works on every AI plan. A scanned PDF has (almost) no text,
    // so that one goes to the AI as a file for it to read.
    const text = await pdfText(f.data).catch(() => "");
    return text.replace(/\s+/g, "").length >= 40 ? add(text) : { text: pastedText, pdf: f.data };
  }
  if (/\.(png|jpe?g|webp|gif)$/.test(name)) {
    const type = name.endsWith(".png") ? "image/png" : name.endsWith(".webp") ? "image/webp" : name.endsWith(".gif") ? "image/gif" : "image/jpeg";
    return { text: pastedText, image: { data: f.data, type } };
  }
  if (name.endsWith(".docx")) {
    const files = unzipSync(new Uint8Array(f.data), { filter: (x) => x.name === "word/document.xml" });
    const xml = files["word/document.xml"];
    if (!xml) throw new Error("This Word file could not be read. Save it again as .docx, or as PDF.");
    return add(wordText(strFromU8(xml)));
  }
  if (name.endsWith(".xlsx") || name.endsWith(".csv")) {
    const rows = await readTable(new File([new Uint8Array(f.data)], f.name));
    return add(rows.map((r) => r.filter(Boolean).join(" | ")).filter(Boolean).join("\n"));
  }
  if (/\.(txt|md|json)$/.test(name) || f.type.startsWith("text/")) return add(f.data.toString("utf8"));
  if (name.endsWith(".doc") || name.endsWith(".xls")) throw new Error("Old .doc / .xls files are not supported. Save the file as .docx, .xlsx or PDF.");
  throw new Error("Please upload a PDF, Word (.docx), Excel (.xlsx), CSV, text file or a photo of the questions.");
}

async function pdfText(data: Buffer): Promise<string> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(data));
  const { text } = await extractText(pdf, { mergePages: true });
  return text;
}

/** Plain text of a Word document: one line per paragraph, table cells separated by " | ". */
function wordText(xml: string): string {
  return xml
    .replace(/<w:tab\/>/g, " ")
    .replace(/<\/w:tc>/g, " | ")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<w:br[^>]*\/>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/* ---------------- The prompt ---------------- */

const SYSTEM = `You prepare questions for a company's online hiring test. Candidates answer multiple-choice questions on a timer, and a few questions out loud on camera.
Reply with JSON only, matching the given schema. Put questions in "questions" (multiple choice) or "video" (spoken questions) as the task says, and leave the other list empty.
Rules for multiple-choice questions:
- Exactly one correct option; "answer" is its position counted from 0.
- Options are shuffled when shown, so never use "All of the above", "None of the above", "Both A and B" or refer to an option by letter or position.
- Keep the question readable within its time: about 6 to 7 characters per second of the section's time, options short (under about 75 characters).
- Distractors must be plausible but clearly wrong to someone who knows the subject. The correct option should not usually be the longest one.
- Put the question sentence on the first line. Code or a small table may follow on the next lines, using \\n line breaks.
- Double-check every calculation and fact.
- "note": empty, unless a person should check something (for example "Answer worked out by AI, the source did not give it").
Rules for video questions: "cover" = 3 to 4 short points shown to the candidate; "expectedPoints" = 4 to 6 points a good answer contains, used by the AI that grades the answer; "seconds" = answer time, normally 120.
"summary": one or two plain sentences for HR about what you did and anything you skipped or are unsure about.`;

const LEVEL_TEXT = [
  "Level 1: for freshers; straightforward recall and simple applied questions.",
  "Level 2 (harder): applied questions that need some thinking.",
  "Level 3 (hardest): multi-step and scenario questions where two options look good and one is clearly best.",
];

function userPrompt(t: TestDef, r: GenRequest, src: Source) {
  const level = t.levels[r.level];
  const sections = t.sections.map((s) => `- ${s.key}: ${s.name} (${s.seconds} seconds per question)`).join("\n");
  const target = r.section === "auto" ? "each question in the section (key) it fits best" : `the section "${r.section}"`;
  const existing =
    r.kind === "mcq"
      ? Object.values(level?.mcq ?? {}).flat().map((m) => m.q.split("\n")[0].slice(0, 90))
      : (level?.video ?? []).map((v) => v.q.slice(0, 90));
  const task =
    r.mode === "import"
      ? r.kind === "mcq"
        ? `Take every multiple-choice question out of the source and put ${target}. Keep the wording; fix only obvious typos and formatting. Use the correct answer the source gives; if it gives none, work it out and say so in "note". Skip anything that is not a multiple-choice question unless it can fairly become one, and mention skipped items in "summary". Do not invent questions that are not in the source.`
        : `Take every open (spoken or written) question out of the source as a video question, and add cover points and expected points for each.`
      : r.kind === "mcq"
        ? `Write exactly ${r.count} new multiple-choice questions in total (not per section) for ${target}, on the topics and in the style of the source material (it may be sample questions, a question paper, a job description or notes). Use 4 options each. Do not copy or repeat the source questions word for word, and do not repeat the existing questions listed below.`
        : `Write exactly ${r.count} new video questions (answered out loud, about 2 minutes each) on the topics of the source material, fit for this role and level. Do not repeat the existing ones listed below.`;
  return `Test: ${t.title}${t.role ? ` (role: ${t.role})` : ""}
Level: ${LEVEL_TEXT[r.level] ?? level?.name ?? ""}
Sections (use the key in "section"):
${sections}

Task: ${task}
${r.instructions.trim() ? `\nExtra instructions from HR:\n${r.instructions.trim()}\n` : ""}
Existing questions at this level (do not repeat):
${existing.length ? existing.slice(0, 400).map((q) => `- ${q}`).join("\n") : "(none yet)"}

Source material:
${src.pdf ? "(the attached PDF)" : src.image ? "(the attached image)" : ""}
${src.text ? `<source>\n${src.text}\n</source>` : ""}`;
}

/* ---------------- Calling the AI ---------------- */

let client: Anthropic | null = null;

async function viaClaude(prompt: string, src: Source): Promise<{ out: Out; model: string }> {
  client ??= new Anthropic();
  const model = process.env.CLAUDE_MODEL || "claude-opus-5-5";
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (src.pdf) content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: src.pdf.toString("base64") } });
  if (src.image) {
    content.push({
      type: "image",
      source: { type: "base64", media_type: src.image.type as "image/png" | "image/jpeg" | "image/webp" | "image/gif", data: src.image.data.toString("base64") },
    });
  }
  content.push({ type: "text", text: prompt });
  const res = await client.beta.messages.parse({
    model,
    max_tokens: 32000,
    output_config: { effort: "medium", format: betaZodOutputFormat(OutSchema) },
    system: SYSTEM,
    messages: [{ role: "user", content }],
  });
  logAi({ provider: "claude", model: res.model || model, promptTokens: res.usage?.input_tokens, completionTokens: res.usage?.output_tokens, ok: Boolean(res.parsed_output) });
  if (res.stop_reason === "refusal") throw new Error("The AI declined this request.");
  if (!res.parsed_output) throw new Error(`The AI gave no usable answer (stop reason: ${res.stop_reason}).`);
  return { out: res.parsed_output, model: res.model || model };
}

const { $schema: _drop, ...OUT_JSON_SCHEMA } = z.toJSONSchema(OutSchema) as Record<string, unknown>;
void _drop;

/**
 * Question making uses free OpenRouter models: the first in the list, and the next one if it fails
 * (free models have rate limits and come and go). Change the list with OPENROUTER_QGEN_MODELS
 * (comma-separated) in .env.local.
 */
const FREE_MODELS = ["meta/muse-ember-1.1:free", "nvidia/nemotron-3.5-super-vl:free", "google/gemma-4-31b-it:free", "recursive/flint-v1.1:free"];
export function qgenModels(): string[] {
  const own = (process.env.OPENROUTER_QGEN_MODELS || "").split(",").map((x) => x.trim()).filter(Boolean);
  return own.length ? own : FREE_MODELS;
}

/** Which models can follow a strict JSON schema (from OpenRouter's public model list, kept an hour). */
let strictCache: { at: number; ids: Set<string> } | null = null;
async function strictModels(): Promise<Set<string>> {
  if (strictCache && Date.now() - strictCache.at < 3_600_000) return strictCache.ids;
  try {
    const res = await fetch("https://openrouter.ai/api/v1/models");
    const body = await res.json();
    const ids = new Set<string>(
      (body?.data ?? []).filter((m: { supported_parameters?: string[] }) => m.supported_parameters?.includes("structured_outputs")).map((m: { id: string }) => m.id),
    );
    strictCache = { at: Date.now(), ids };
  } catch {
    strictCache = { at: Date.now() - 3_000_000, ids: new Set(FREE_MODELS.slice(0, 2)) };
  }
  return strictCache.ids;
}

const SHAPE = `Reply with one JSON object only, no other text, in exactly this shape:
{"questions":[{"section":"<section key>","q":"...","options":["...","...","...","..."],"answer":0,"note":""}],"video":[{"q":"...","cover":["..."],"seconds":120,"expectedPoints":["..."]}],"summary":"..."}`;

async function viaOpenRouter(prompt: string, src: Source): Promise<{ out: Out; model: string }> {
  const models = qgenModels();
  const strict = await strictModels();
  const errors: string[] = [];
  for (const model of models) {
    try {
      return await openRouterOnce(model, strict.has(model), prompt, src);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.startsWith("STOP:")) throw new Error(msg.slice(5));
      errors.push(`${model}: ${msg}`);
    }
  }
  throw new Error(`None of the free AI models could do it right now. Please try again in a few minutes. (${errors.join(" | ")})`);
}

async function openRouterOnce(model: string, strict: boolean, prompt: string, src: Source): Promise<{ out: Out; model: string }> {
  const parts: object[] = [{ type: "text", text: strict ? prompt : `${prompt}\n\n${SHAPE}` }];
  if (src.pdf) parts.push({ type: "file", file: { filename: "source.pdf", file_data: `data:application/pdf;base64,${src.pdf.toString("base64")}` } });
  if (src.image) parts.push({ type: "image_url", image_url: { url: `data:${src.image.type};base64,${src.image.data.toString("base64")}` } });
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "Content-Type": "application/json", "X-Title": "Interview Portal" },
    body: JSON.stringify({
      model,
      max_tokens: Number(process.env.OPENROUTER_QGEN_MAX_TOKENS) || 24000,
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: parts },
      ],
      usage: { include: true },
      response_format: strict
        ? { type: "json_schema", json_schema: { name: "questions", strict: true, schema: OUT_JSON_SCHEMA } }
        : { type: "json_object" },
    }),
    signal: AbortSignal.timeout(240_000),
  });
  const body = await res.json().catch(() => null);
  const u = body?.usage;
  const text: string = body?.choices?.[0]?.message?.content ?? "";
  logAi({
    provider: "openrouter",
    model: body?.model ?? model,
    promptTokens: u?.prompt_tokens,
    completionTokens: u?.completion_tokens,
    cost: typeof u?.cost === "number" ? u.cost : null,
    ok: res.ok && Boolean(text),
    error: res.ok ? (text ? undefined : "No answer from the model") : `Error ${res.status}: ${body?.error?.message ?? "no details"}`,
  });
  if (res.status === 402 && (src.pdf || src.image)) {
    throw new Error(
      "STOP:This file has no readable text (a scan or a photo), and the OpenRouter account needs credit to read those. Upload a PDF or Word file with real text, or paste the questions, or add credit on OpenRouter.",
    );
  }
  if (res.status === 401) throw new Error("STOP:The OpenRouter key was refused. Check OPENROUTER_API_KEY in .env.local.");
  if (!res.ok) throw new Error(`error ${res.status} (${body?.error?.message ?? "no details"})`);
  if (!text) throw new Error(`no answer (${body?.choices?.[0]?.finish_reason ?? "unknown"})`);
  let raw: unknown;
  try {
    const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    raw = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1));
  } catch {
    throw new Error(body?.choices?.[0]?.finish_reason === "length" ? "answer cut off; ask for fewer questions" : "answer was not valid JSON");
  }
  // Models without a strict schema may leave a list out.
  const r = raw as Record<string, unknown>;
  const parsed = OutSchema.safeParse({
    questions: (Array.isArray(r?.questions) ? r.questions : []).map((x: Record<string, unknown>) => ({ note: "", section: "", ...x })),
    video: (Array.isArray(r?.video) ? r.video : []).map((x: Record<string, unknown>) => ({ cover: [], seconds: 120, expectedPoints: [], ...x })),
    summary: typeof r?.summary === "string" ? r.summary : "",
  });
  if (!parsed.success) throw new Error("answer was not in the expected format");
  return { out: parsed.data, model: `${body?.model ?? model} (free, OpenRouter)` };
}

/* ---------------- Checking what came back ---------------- */

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const REFERS = /\b(all|none|both|neither) of the above\b|\bboth [a-d] and [a-d]\b/i;

function check(t: TestDef, r: GenRequest, out: Out): Suggested[] {
  const level = t.levels[r.level];
  const keys = new Set(t.sections.map((s) => s.key));
  const have = new Set(
    r.kind === "mcq" ? Object.values(level?.mcq ?? {}).flat().map((m) => norm(m.q)) : (level?.video ?? []).map((v) => norm(v.q)),
  );
  const seen = new Set<string>();
  const dup = (q: string) => {
    const k = norm(q);
    const d = have.has(k) ? "Already in this level" : seen.has(k) ? "Same as another suggestion" : null;
    seen.add(k);
    return d;
  };
  if (r.kind === "video") {
    return out.video.map((v) => {
      const item = { q: v.q.trim(), cover: v.cover, seconds: v.seconds || 120, expectedPoints: v.expectedPoints };
      const ok = VideoSchema.safeParse(item);
      return { kind: "video", ...item, note: "", problem: dup(item.q) ?? (ok.success ? null : ok.error.issues[0].message) };
    });
  }
  return out.questions.map((m) => {
    const section = r.section !== "auto" ? r.section : keys.has(m.section) ? m.section : t.sections[0].key;
    const item = { q: m.q.trim(), options: m.options.map((o) => o.trim()), answer: m.answer };
    const ok = McqSchema.safeParse(item);
    const problem =
      dup(item.q) ??
      (ok.success ? null : ok.error.issues[0].message) ??
      (item.options.some((o) => REFERS.test(o)) ? 'An option says "all/none of the above"; options are shuffled' : null);
    return { kind: "mcq", section, ...item, note: m.note.trim(), problem };
  });
}

/* ---------------- Jobs ---------------- */

type Job = { status: "running" | "done" | "failed"; at: number; result?: GenResult; error?: string };
const g = globalThis as unknown as { __qgenJobs?: Map<string, Job> };
const jobs = (g.__qgenJobs ??= new Map());

/** Starts the AI in the background and returns the job id to ask about. */
export function startGeneration(r: GenRequest): string {
  for (const [id, j] of jobs) if (Date.now() - j.at > 3_600_000) jobs.delete(id);
  const id = randomUUID();
  jobs.set(id, { status: "running", at: Date.now() });
  (async () => {
    try {
      const t = listTests().find((x) => x.id === r.testId);
      if (!t) throw new Error("Test not found.");
      if (!t.levels[r.level]) throw new Error("Level not found.");
      if (r.section !== "auto" && !t.sections.some((s) => s.key === r.section)) throw new Error("Section not found.");
      const src = await readSource(r.file, r.text);
      if (!src.text && !src.pdf && !src.image && r.mode === "import") throw new Error("Upload a file or paste the questions first.");
      const prompt = userPrompt(t, r, src);
      const { out, model } = process.env.OPENROUTER_API_KEY || aiProvider() === "openrouter" ? await viaOpenRouter(prompt, src) : await viaClaude(prompt, src);
      let items = check(t, r, out);
      if (r.mode === "generate") items = items.slice(0, r.count);
      jobs.set(id, { status: "done", at: Date.now(), result: { items, summary: out.summary, model } });
    } catch (e) {
      jobs.set(id, { status: "failed", at: Date.now(), error: e instanceof Error ? e.message : String(e) });
    }
  })();
  return id;
}

export const jobStatus = (id: string) => jobs.get(id) ?? null;
