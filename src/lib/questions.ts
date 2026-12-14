import { randomInt } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/**
 * Tests, one per role: config/tests/<id>.json. Read on every call, so edits apply without a restart.
 *
 * A test has MCQ sections (each with its own time per question and how many questions to draw)
 * and one video section placed after section `videoAfterSection`. Each chance uses the next level,
 * which has its own question pools, so a candidate never sees the same question twice.
 */

export type McqQuestion = { q: string; options: string[]; answer: number };
/** cover: points shown to the candidate; expectedPoints: what the AI checks for. */
export type VideoQuestion = { q: string; cover?: string[]; seconds: number; expectedPoints: string[] };
export type Section = { key: string; name: string; seconds: number; count: number };
export type Level = { name: string; mcq: Record<string, McqQuestion[]>; video: VideoQuestion[] };
export type TestDef = {
  id: string;
  /** Role name filled in when inviting with this test (HR can change it). */
  role: string;
  title: string;
  maxAttempts: number;
  passPercent: number;
  /** The video section comes after this many MCQ sections (0 = first, ≥ sections = last). */
  videoAfterSection: number;
  /** Seconds to read a video question before answering starts. */
  thinkSeconds: number;
  sections: Section[];
  levels: Level[];
};

const DIR = path.join(process.cwd(), "config", "tests");
export const DEFAULT_TEST = "general";
const ID = /^[a-z0-9-]{1,60}$/;

function readTest(id: string): TestDef | null {
  if (!ID.test(id)) return null;
  const file = path.join(DIR, `${id}.json`);
  if (!fs.existsSync(file)) return null;
  const t = JSON.parse(fs.readFileSync(file, "utf8")) as Omit<TestDef, "id" | "thinkSeconds" | "videoAfterSection"> &
    Partial<Pick<TestDef, "thinkSeconds" | "videoAfterSection">>;
  if (!Array.isArray(t.sections) || !t.sections.length || !Array.isArray(t.levels) || !t.levels.length) {
    throw new Error(`config/tests/${id}.json needs 'sections' and at least one level.`);
  }
  return { ...t, thinkSeconds: t.thinkSeconds ?? 20, videoAfterSection: t.videoAfterSection ?? t.sections.length, id };
}

/** Every test, for the invite form: the general one last. */
export function listTests(): TestDef[] {
  const ids = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)) : [];
  return ids
    .map((id) => readTest(id))
    .filter((t): t is TestDef => !!t)
    .sort((a, b) => (a.id === DEFAULT_TEST ? 1 : b.id === DEFAULT_TEST ? -1 : a.title.localeCompare(b.title)));
}

export const testExists = (id: string) => ID.test(id) && fs.existsSync(path.join(DIR, `${id}.json`));

/** The test for a candidate (the general test when none was chosen, or the chosen one was removed). */
export function testFor(c: { test_id: string | null }): TestDef {
  const t = (c.test_id && readTest(c.test_id)) || readTest(DEFAULT_TEST) || listTests()[0];
  if (!t) throw new Error("No test found in config/tests.");
  return t;
}

/** Chances a candidate gets: each chance uses its own level, so questions never repeat. */
export const maxAttempts = (t: TestDef) => Math.max(1, Math.min(t.maxAttempts, t.levels.length));

/** The level for attempt n (1-based), or the hardest one if the test has fewer levels. */
export const levelFor = (t: TestDef, n: number) => t.levels[Math.min(n - 1, t.levels.length - 1)];

/** About how long the test takes, in minutes (MCQs + video answers with reading time + section screens). */
export function testMinutes(t: TestDef, level = t.levels[0]): number {
  const mcq = t.sections.reduce((s, x) => s + Math.min(x.count, level.mcq[x.key]?.length ?? 0) * x.seconds, 0);
  const vid = level.video.reduce((s, v) => s + v.seconds + t.thinkSeconds, 0);
  return Math.round((mcq + vid + (t.sections.length + 1) * 10) / 60);
}

/**
 * The questions of one chance, fixed when it starts so later edits to the test do not change it:
 * the drawn MCQs (flat, k indexes into mcq) and the level's video questions.
 */
export type Paper = {
  test: string;
  title: string;
  name: string;
  sections: { name: string; seconds: number }[];
  thinkSeconds: number;
  mcq: McqQuestion[];
  video: VideoQuestion[];
};

/**
 * One step of a chance, as stored on the server.
 * section / vsection: the screen before an MCQ section / the video section.
 * mcq: s = section, k = question in paper.mcq, o = option order shown (o[j] = option at position j).
 * video: k = video question in the paper.
 */
export type Item =
  | { t: "section"; s: number }
  | { t: "mcq"; s: number; k: number; o: number[] }
  | { t: "vsection" }
  | { t: "video"; k: number };

function shuffled(n: number): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * A new chance: each section draws its questions at random from the level's pool (random order,
 * shuffled options), sections come in the test's order, and the video section sits after section
 * `videoAfterSection`.
 */
export function buildPaper(t: TestDef, level: Level): { paper: Paper; items: Item[] } {
  const mcq: McqQuestion[] = [];
  const blocks: Item[][] = t.sections.map((sec, s) => {
    const pool = level.mcq[sec.key] ?? [];
    const picked = shuffled(pool.length).slice(0, Math.max(0, sec.count));
    if (!picked.length) return [];
    const steps: Item[] = [{ t: "section", s }];
    for (const i of picked) {
      steps.push({ t: "mcq", s, k: mcq.length, o: shuffled(pool[i].options.length) });
      mcq.push(pool[i]);
    }
    return steps;
  });
  if (level.video.length) {
    const at = Math.max(0, Math.min(t.videoAfterSection, blocks.length));
    blocks.splice(at, 0, [{ t: "vsection" }, ...level.video.map((_, k) => ({ t: "video" as const, k }))]);
  }
  return {
    paper: {
      test: t.id,
      title: t.title,
      name: level.name,
      sections: t.sections.map((x) => ({ name: x.name, seconds: x.seconds })),
      thinkSeconds: t.thinkSeconds,
      mcq,
      video: level.video,
    },
    items: blocks.flat(),
  };
}

/** Old chances (before sections) stored a level with one flat MCQ list and a global time. */
export function asPaper(raw: unknown, levelName: string): Paper {
  const p = (raw ?? {}) as Partial<Paper> & { mcq?: unknown };
  return {
    test: p.test ?? DEFAULT_TEST,
    title: p.title ?? "Online assessment",
    name: p.name ?? levelName,
    sections: p.sections?.length ? p.sections : [{ name: "Questions", seconds: 10 }],
    thinkSeconds: p.thinkSeconds ?? 0,
    mcq: Array.isArray(p.mcq) ? (p.mcq as McqQuestion[]) : [],
    video: p.video ?? [],
  };
}

/**
 * What the candidate's page gets when a chance starts: every part in order, never the correct answers.
 * MCQ parts carry their questions (the candidate moves freely between them); the video part only
 * says how many questions it has: they are shown when the candidate opens it (recording starts then).
 */
export type PublicPart =
  | { kind: "mcq"; name: string; seconds: number; questions: { pos: number; q: string; options: string[] }[] }
  | { kind: "video"; name: string; count: number; seconds: number; think: number };

export type PublicVideo = { pos: number; q: string; cover: string[]; seconds: number };

export function publicParts(paper: Paper, items: Item[]): PublicPart[] {
  const parts: PublicPart[] = [];
  items.forEach((it, pos) => {
    if (it.t === "section") {
      const s = paper.sections[it.s];
      parts.push({ kind: "mcq", name: s?.name ?? "Questions", seconds: s?.seconds ?? 10, questions: [] });
    } else if (it.t === "mcq") {
      const last = parts.at(-1);
      const m = paper.mcq[it.k];
      if (last?.kind === "mcq" && m) last.questions.push({ pos, q: m.q, options: it.o.map((j) => m.options[j]) });
    } else if (it.t === "vsection") {
      const vids = items.filter((x): x is Extract<Item, { t: "video" }> => x.t === "video");
      const longest = Math.max(0, ...vids.map((v) => paper.video[v.k]?.seconds ?? 120));
      parts.push({ kind: "video", name: "Video questions", count: vids.length, seconds: longest, think: paper.thinkSeconds });
    }
  });
  return parts.filter((p) => p.kind === "video" || p.questions.length > 0);
}

export function publicVideos(paper: Paper, items: Item[]): PublicVideo[] {
  return items.flatMap((it, pos) => {
    if (it.t !== "video") return [];
    const v = paper.video[it.k];
    return v ? [{ pos, q: v.q, cover: v.cover ?? [], seconds: v.seconds }] : [];
  });
}

/** Seconds for the whole chance: every MCQ's time, every video question's reading and answer time, and a minute to move around. */
export function paperSeconds(paper: Paper, items: Item[]): number {
  let total = 60;
  for (const it of items) {
    if (it.t === "mcq") total += paper.sections[it.s ?? 0]?.seconds ?? 10;
    else if (it.t === "video") total += (paper.video[it.k]?.seconds ?? 120) + paper.thinkSeconds;
  }
  return total;
}
