import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import type { VoiceMetrics } from "./transcribe";
import { logAi } from "./usage";

const Letter = z.enum(["A", "B", "C", "D"]);
const Criterion = z.object({ grade: Letter, reason: z.string() });

export const GradingSchema = z.object({
  relevance: Criterion,
  content: Criterion,
  clarity: Criterion,
  confidence: Criterion,
  structure: Criterion,
  summary: z.string(),
  strengths: z.array(z.string()),
  concerns: z.array(z.string()),
});
export type Grading = z.infer<typeof GradingSchema>;
export const CRITERIA = ["relevance", "content", "clarity", "confidence", "structure"] as const;

const SYSTEM = `You evaluate recorded video interview answers for a hiring team. You receive the interview question, the points a good answer should cover, a machine transcript of the candidate's spoken answer, and measurements of their voice.

Grade five criteria from A to D:
- relevance: does the answer address the question that was asked?
- content: how well does it cover the expected points, with specific, believable detail?
- clarity: is it easy to follow; are ideas expressed clearly?
- confidence: judge only from the voice measurements and the wording: steady pace (roughly 110-170 words per minute is comfortable), few filler words, few long pauses, decisive statements rather than repeated hedging.
- structure: does it have a clear start, a main point with an example, and an ending?

Scale: A = strong, clearly meets the bar; B = good with minor gaps; C = weak, significant gaps; D = poor, off-topic, or almost no answer.

Rules:
- Candidates may speak English, Hindi or a mix. Never mark down for language choice, accent, or grammar typical of spoken language. Judge the substance.
- The transcript comes from speech recognition and may contain small errors; do not penalise likely recognition mistakes.
- You cannot see the video. Do not guess about appearance or anything not in the transcript or measurements.
- If the transcript is empty or only a few words, grade D and say so.
- Each reason is one or two short sentences a recruiter can check against the video. The summary is two or three sentences. List at most three strengths and three concerns.`;

export type GradeInput = {
  question: string;
  expectedPoints: string[];
  transcript: string;
  metrics: VoiceMetrics;
  role: string;
};

/** The grading as saved: the AI's answer plus which model produced it. */
export type SavedGrading = Grading & { gradedBy?: string };

/** "openrouter" when OPENROUTER_API_KEY is set (handy for testing), otherwise Claude directly. */
export function aiProvider(): "openrouter" | "claude" {
  return process.env.OPENROUTER_API_KEY ? "openrouter" : "claude";
}

export async function gradeAnswer(input: GradeInput): Promise<SavedGrading> {
  return aiProvider() === "openrouter" ? gradeViaOpenRouter(input) : gradeViaClaude(input);
}

function userPrompt(input: GradeInput) {
  const m = input.metrics;
  return `Role applied for: ${input.role}

Question:
${input.question}

A good answer should cover:
${input.expectedPoints.map((p) => `- ${p}`).join("\n")}

Voice measurements:
- Answer length: ${m.durationSec} seconds, ${m.words} words
- Speaking speed: ${m.wordsPerMinute} words per minute
- Filler words: ${m.fillerWords}${m.fillerList.length ? ` (${[...new Set(m.fillerList)].join(", ")})` : ""}
- Pauses longer than 2 seconds: ${m.longPauses} (longest ${m.longestPauseSec}s)
- Silence before first word: ${m.secondsBeforeFirstWord}s

Transcript:
<transcript>
${input.transcript || "(empty: no speech detected)"}
</transcript>`;
}

/* ---------- Claude directly (default) ---------- */

let client: Anthropic | null = null;

async function gradeViaClaude(input: GradeInput): Promise<SavedGrading> {
  client ??= new Anthropic();
  const model = process.env.CLAUDE_MODEL || "claude-opus-5-5";
  const res = await client.beta.messages.parse({
    model,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(GradingSchema) },
    system: SYSTEM,
    messages: [{ role: "user", content: userPrompt(input) }],
  });

  logAi({ provider: "claude", model: res.model || model, promptTokens: res.usage?.input_tokens, completionTokens: res.usage?.output_tokens, ok: Boolean(res.parsed_output) });
  if (res.stop_reason === "refusal") {
    throw new Error(`AI declined to grade this answer${res.stop_details?.explanation ? `: ${res.stop_details.explanation}` : ""}`);
  }
  if (!res.parsed_output) throw new Error(`AI returned no usable grading (stop reason: ${res.stop_reason})`);
  return { ...res.parsed_output, gradedBy: res.model || model };
}

/* ---------- OpenRouter (testing option) ---------- */

const { $schema: _drop, ...GRADING_JSON_SCHEMA } = z.toJSONSchema(GradingSchema) as Record<string, unknown>;
void _drop;

async function gradeViaOpenRouter(input: GradeInput): Promise<SavedGrading> {
  const model = process.env.OPENROUTER_MODEL || "anthropic/claude-opus-5.5";
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
      "Content-Type": "application/json",
      "X-Title": "Interview Portal",
    },
    body: JSON.stringify({
      model,
      max_tokens: Number(process.env.OPENROUTER_MAX_TOKENS) || 1500,
      messages: [
        { role: "system", content: `${SYSTEM}\n\nReply with JSON only, matching the given schema.` },
        { role: "user", content: userPrompt(input) },
      ],
      usage: { include: true },
      response_format: {
        type: "json_schema",
        json_schema: { name: "grading", strict: true, schema: GRADING_JSON_SCHEMA },
      },
    }),
  });
  const body = await res.json().catch(() => null);
  const u = body?.usage;
  logAi({
    provider: "openrouter",
    model: body?.model ?? model,
    promptTokens: u?.prompt_tokens,
    completionTokens: u?.completion_tokens,
    cost: typeof u?.cost === "number" ? u.cost : null,
    ok: res.ok && Boolean(body?.choices?.[0]?.message?.content),
    error: res.ok ? (body?.choices?.[0]?.message?.content ? undefined : "No answer from the model") : `Error ${res.status}: ${body?.error?.message ?? "no details"}`,
  });
  if (!res.ok) {
    throw new Error(`OpenRouter error (${res.status}): ${body?.error?.message ?? "no details"}`);
  }
  const choice = body?.choices?.[0];
  const text: string = choice?.message?.content ?? "";
  if (!text) {
    throw new Error(`OpenRouter returned no answer (finish reason: ${choice?.finish_reason ?? "unknown"})`);
  }
  return { ...parseGradingJson(text), gradedBy: `${body?.model ?? model} (OpenRouter)` };
}

/** Parses the model's JSON reply, tolerating a ```json fence around it. */
export function parseGradingJson(text: string): Grading {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  let raw: unknown;
  try {
    raw = JSON.parse(cleaned);
  } catch {
    throw new Error("AI reply was not valid JSON");
  }
  const parsed = GradingSchema.safeParse(raw);
  if (!parsed.success) throw new Error(`AI reply did not match the grading format: ${parsed.error.issues[0]?.message ?? ""}`);
  return parsed.data;
}

const NUM = { A: 4, B: 3, C: 2, D: 1 } as const;
export function toLetter(avg: number): "A" | "B" | "C" | "D" {
  return avg >= 3.5 ? "A" : avg >= 2.75 ? "B" : avg >= 2 ? "C" : "D";
}
export function letterValue(l: "A" | "B" | "C" | "D") {
  return NUM[l];
}
