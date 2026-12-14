import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { db } from "./db";
import { DEFAULT_TEST, listTests, testMinutes, type TestDef } from "./questions";

/**
 * Editing tests from the dashboard. Each test stays one JSON file in config/tests/, so it can
 * still be edited by hand. Every save checks the file's version (its change time), so two people
 * editing at once cannot silently overwrite each other. Deleted tests move to config/tests-deleted/.
 */

const DIR = path.join(process.cwd(), "config", "tests");
const BIN = path.join(process.cwd(), "config", "tests-deleted");
const fileOf = (id: string) => path.join(DIR, `${id}.json`);

const text = (max: number) => z.string().trim().min(1, "Text is missing").max(max, `Text is longer than ${max} characters`);

export const McqSchema = z
  .object({
    q: text(2000),
    options: z.array(text(300)).min(2, "A question needs at least 2 options").max(6, "At most 6 options"),
    answer: z.number().int().min(0),
  })
  .refine((m) => m.answer < m.options.length, { message: "The correct option is not one of the options" })
  .refine((m) => new Set(m.options.map((o) => o.toLowerCase())).size === m.options.length, { message: "Two options are the same" });

export const VideoSchema = z.object({
  q: text(1000),
  cover: z.array(text(200)).max(8).default([]),
  seconds: z.number().int().min(10).max(600),
  expectedPoints: z.array(text(300)).min(1, "Add at least one expected point for the AI").max(10),
});

const SectionSchema = z.object({
  key: z.string().regex(/^[a-z0-9_-]{1,40}$/, "Section key: small letters, numbers and dashes only"),
  name: text(80),
  seconds: z.number().int().min(5).max(600),
  count: z.number().int().min(0).max(200),
});

export const TestFileSchema = z
  .object({
    role: z.string().trim().max(120),
    title: text(120),
    maxAttempts: z.number().int().min(1).max(5),
    passPercent: z.number().min(0).max(100),
    videoAfterSection: z.number().int().min(0).max(20),
    thinkSeconds: z.number().int().min(0).max(120),
    sections: z.array(SectionSchema).min(1, "A test needs at least one section").max(12),
    levels: z
      .array(z.object({ name: text(60), mcq: z.record(z.string(), z.array(McqSchema)), video: z.array(VideoSchema).max(10) }))
      .min(1)
      .max(5),
  })
  .refine((t) => new Set(t.sections.map((s) => s.key)).size === t.sections.length, { message: "Two sections have the same key" });
export type TestFile = z.infer<typeof TestFileSchema>;

/** The file's version: its last change time. */
export function testVersion(id: string): number {
  return Math.floor(fs.statSync(fileOf(id)).mtimeMs);
}

/** How many candidates were invited with this test (the general test also covers old candidates without one). */
export function testUsage(id: string): number {
  const sql = id === DEFAULT_TEST ? "SELECT count(*) n FROM candidates WHERE test_id = ? OR test_id IS NULL" : "SELECT count(*) n FROM candidates WHERE test_id = ?";
  return (db().prepare(sql).get(id) as { n: number }).n;
}

/** One line per test for the Question bank list. */
export function testSummaries() {
  return listTests().map((t) => ({
    id: t.id,
    title: t.title,
    role: t.role,
    minutes: testMinutes(t),
    sections: t.sections.map((s) => s.name),
    levels: t.levels.map((l) => ({
      name: l.name,
      mcq: Object.values(l.mcq).reduce((n, qs) => n + qs.length, 0),
      video: l.video.length,
      // Sections whose pool is smaller than the number of questions the test draws from it.
      short: t.sections.filter((s) => (l.mcq[s.key]?.length ?? 0) < s.count).map((s) => s.name),
    })),
    candidates: testUsage(t.id),
  }));
}

function writeAtomic(file: string, data: unknown) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
  fs.renameSync(tmp, file);
}

/** Drops question lists for sections that no longer exist, and keeps the keys in section order. */
function tidy(t: TestFile): TestFile {
  return {
    ...t,
    levels: t.levels.map((l) => ({ ...l, mcq: Object.fromEntries(t.sections.map((s) => [s.key, l.mcq[s.key] ?? []])) })),
  };
}

export type SaveResult = { ok: true; version: number } | { error: string; status: number; version?: number };

/** Saves a whole test, if nobody changed it since `version` was read. */
export function saveTest(id: string, raw: unknown, version: number): SaveResult {
  if (!fs.existsSync(fileOf(id))) return { error: "This test no longer exists.", status: 404 };
  const current = testVersion(id);
  if (current !== version) return { error: "Someone else changed this test meanwhile. Reload it and make your change again.", status: 409, version: current };
  const parsed = TestFileSchema.safeParse(raw);
  if (!parsed.success) return { error: problemText(parsed.error), status: 400 };
  writeAtomic(fileOf(id), tidy(parsed.data));
  return { ok: true, version: testVersion(id) };
}

/** A readable first problem of a failed check, with where it is ("Level 2 · Excel · question 4"). */
function problemText(e: z.ZodError): string {
  const i = e.issues[0];
  const p = i.path;
  const where: string[] = [];
  if (p[0] === "levels" && typeof p[1] === "number") where.push(`Level ${p[1] + 1}`);
  if (p[2] === "mcq" && typeof p[3] === "string") where.push(`section "${p[3]}"`);
  if (p[2] === "video") where.push("video questions");
  const n = p[2] === "mcq" ? p[4] : p[2] === "video" ? p[3] : undefined;
  if (typeof n === "number") where.push(`question ${n + 1}`);
  if (p[0] === "sections" && typeof p[1] === "number") where.push(`section ${p[1] + 1}`);
  return where.length ? `${where.join(" · ")}: ${i.message}` : i.message;
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "test";

/** A new test: empty, or a copy of another test's sections and settings (optionally with its questions). */
export function createTest(input: { title: string; role: string; copyFrom?: string; withQuestions?: boolean }): { id: string } | { error: string } {
  const title = input.title.trim();
  if (!title) return { error: "Please give the test a name." };
  let id = slug(title);
  for (let i = 2; fs.existsSync(fileOf(id)); i++) id = `${slug(title)}-${i}`;

  const src = input.copyFrom ? listTests().find((t) => t.id === input.copyFrom) : undefined;
  if (input.copyFrom && !src) return { error: "The test to copy from was not found." };
  const names = ["Level 1", "Level 2 (harder)", "Level 3 (hardest)"];
  const base: TestFile = src
    ? {
        role: input.role.trim(),
        title,
        maxAttempts: src.maxAttempts,
        passPercent: src.passPercent,
        videoAfterSection: src.videoAfterSection,
        thinkSeconds: src.thinkSeconds,
        sections: src.sections,
        levels: input.withQuestions
          ? src.levels.map((l) => ({ ...l, video: l.video.map((v) => ({ ...v, cover: v.cover ?? [] })) }))
          : src.levels.map((l) => ({ name: l.name, mcq: Object.fromEntries(src.sections.map((s) => [s.key, []])), video: [] })),
      }
    : {
        role: input.role.trim(),
        title,
        maxAttempts: 3,
        passPercent: 60,
        videoAfterSection: 1,
        thinkSeconds: 20,
        sections: [{ key: "general", name: "General", seconds: 30, count: 20 }],
        levels: names.map((name) => ({ name, mcq: { general: [] }, video: [] })),
      };
  fs.mkdirSync(DIR, { recursive: true });
  writeAtomic(fileOf(id), base);
  return { id };
}

/** Moves a test out of use (kept in config/tests-deleted/). Refused while candidates use it. */
export function deleteTest(id: string): { ok: true } | { error: string; status: number } {
  if (!fs.existsSync(fileOf(id))) return { error: "Test not found.", status: 404 };
  if (id === DEFAULT_TEST) return { error: "The general test is used when no test is chosen, so it cannot be deleted.", status: 409 };
  const n = testUsage(id);
  if (n > 0) return { error: `${n} candidate${n === 1 ? " was" : "s were"} invited with this test, so it cannot be deleted.`, status: 409 };
  fs.mkdirSync(BIN, { recursive: true });
  fs.renameSync(fileOf(id), path.join(BIN, `${id}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`));
  return { ok: true };
}

/** The test as stored (without the id), for the editor. */
export function readTestFile(id: string): TestFile | null {
  const t: TestDef | undefined = listTests().find((x) => x.id === id);
  if (!t) return null;
  const { id: _id, ...rest } = t;
  void _id;
  return rest as TestFile;
}
