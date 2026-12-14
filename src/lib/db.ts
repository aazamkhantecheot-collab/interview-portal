import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

export const DATA_DIR = path.join(process.cwd(), "data");
export const UPLOAD_DIR = path.join(DATA_DIR, "uploads");

/** invited = not finished yet (chances left); incomplete = every chance used without finishing.
 *  r1 / r2 are from the old two-round flow and only appear on old records. */
export type Stage = "invited" | "r1" | "r2" | "processing" | "graded" | "short" | "rej" | "incomplete";

export type CandidateRow = {
  id: number;
  token: string;
  name: string;
  email: string;
  role: string;
  /** Which test (config/tests/<id>.json) this candidate takes; null = the general test. */
  test_id: string | null;
  stage: Stage;
  created_at: string;
  consent_at: string | null;
  mcq_started_at: string | null;
  mcq_submitted_at: string | null;
  mcq_answers: string | null; // JSON number[] in paper order (-1 = not answered)
  mcq_order: string | null; // JSON McqOrder: this candidate's shuffled question and option order
  mcq_score: number | null;
  mcq_total: number | null;
  tab_switches: number;
  r2_submitted_at: string | null;
  drive_folder_id: string | null;
  hr_notes: string | null;
  // Invite email and OTP login
  invite_expires_at: string | null;
  invite_sent_at: string | null;
  invite_error: string | null;
  otp_hash: string | null;
  otp_expires_at: string | null;
  otp_attempts: number;
  otp_sent_at: string | null;
  otp_sends: number;
  otp_window_start: string | null;
  otp_locked_until: string | null;
  session_id: string | null;
  session_ua: string | null;
  last_login_at: string | null;
  login_count: number;
  device_changes: number;
};

export type AnswerStatus = "uploaded" | "processing" | "graded" | "failed" | "needs_setup" | "skipped";

export type AnswerRow = {
  id: number;
  candidate_id: number;
  q_index: number;
  file_name: string;
  mime: string;
  size: number;
  duration_sec: number | null;
  created_at: string;
  drive_file_id: string | null;
  drive_link: string | null;
  drive_error: string | null;
  status: AnswerStatus;
  error: string | null;
  transcript: string | null;
  metrics: string | null; // JSON VoiceMetrics
  grades: string | null; // JSON Grading
  // Video questions inside a continuous test recording
  attempt_id: number | null;
  t_start: number | null; // seconds into the attempt's recording
  t_end: number | null;
  question: string | null;
  expected: string | null; // JSON string[]: what a good answer covers
};

export type AttemptStatus = "active" | "completed" | "left";

/** One chance at the test: its questions, answers and the recording of the video section. */
export type AttemptRow = {
  id: number;
  candidate_id: number;
  n: number; // 1 = first chance
  level: string; // level name
  paper: string; // JSON Level snapshot, so later config edits do not change this attempt
  items: string; // JSON Item[]
  pos: number; // index of the step being shown; = items.length when all steps are done
  served_at: string | null; // when the current step was shown
  answers: string; // JSON: per step, chosen level option (-1 = none) or {start,end} recording seconds
  status: AttemptStatus;
  started_at: string;
  last_seen_at: string;
  ended_at: string | null;
  score: number | null;
  total: number | null;
  tab_switches: number;
  ua: string | null;
  rec_file: string | null;
  rec_mime: string | null;
  rec_bytes: number;
  rec_chunks: number;
  drive_file_id: string | null;
  drive_link: string | null;
  drive_error: string | null;
  /** JSON [{ name, score, total }] per MCQ section, set when the chance is sent. */
  sections: string | null;
  /** When the time for the whole chance runs out (one clock for the whole test). */
  deadline: string | null;
  /** The video part: not started, open (recording) or done. It is done in one go. */
  video_state: "none" | "open" | "done";
};

const g = globalThis as unknown as { __db?: DatabaseSync; __dbMigrated?: number };
const SCHEMA_VERSION = 8;

function open(): DatabaseSync {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const db = new DatabaseSync(path.join(DATA_DIR, "app.db"));
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS candidates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      role TEXT NOT NULL,
      stage TEXT NOT NULL DEFAULT 'invited',
      created_at TEXT NOT NULL,
      consent_at TEXT,
      mcq_started_at TEXT,
      mcq_submitted_at TEXT,
      mcq_answers TEXT,
      mcq_score INTEGER,
      mcq_total INTEGER,
      tab_switches INTEGER NOT NULL DEFAULT 0,
      r2_submitted_at TEXT,
      drive_folder_id TEXT,
      hr_notes TEXT
    );
    CREATE TABLE IF NOT EXISTS answers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      candidate_id INTEGER NOT NULL REFERENCES candidates(id),
      q_index INTEGER NOT NULL,
      file_name TEXT NOT NULL,
      mime TEXT NOT NULL,
      size INTEGER NOT NULL,
      duration_sec REAL,
      created_at TEXT NOT NULL,
      drive_file_id TEXT,
      drive_link TEXT,
      drive_error TEXT,
      status TEXT NOT NULL DEFAULT 'uploaded',
      error TEXT,
      transcript TEXT,
      metrics TEXT,
      grades TEXT,
      UNIQUE(candidate_id, q_index)
    );
  `);
  return db;
}

/** Columns added after the first version: add them to older databases. */
function migrate(db: DatabaseSync) {
  const cols = (db.prepare("PRAGMA table_info(candidates)").all() as { name: string }[]).map((c) => c.name);
  const add: [string, string][] = [
    ["mcq_order", "TEXT"],
    ["invite_expires_at", "TEXT"],
    ["invite_sent_at", "TEXT"],
    ["invite_error", "TEXT"],
    ["otp_hash", "TEXT"],
    ["otp_expires_at", "TEXT"],
    ["otp_attempts", "INTEGER NOT NULL DEFAULT 0"],
    ["otp_sent_at", "TEXT"],
    ["otp_sends", "INTEGER NOT NULL DEFAULT 0"],
    ["otp_window_start", "TEXT"],
    ["otp_locked_until", "TEXT"],
    ["session_id", "TEXT"],
    ["session_ua", "TEXT"],
    ["last_login_at", "TEXT"],
    ["login_count", "INTEGER NOT NULL DEFAULT 0"],
    ["device_changes", "INTEGER NOT NULL DEFAULT 0"],
    ["test_id", "TEXT"],
  ];
  for (const [name, type] of add) if (!cols.includes(name)) db.exec(`ALTER TABLE candidates ADD COLUMN ${name} ${type}`);
  // Usage records for the dashboard's Usage section (no email addresses or content stored).
  db.exec(`
    CREATE TABLE IF NOT EXISTS mail_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      ok INTEGER NOT NULL,
      error TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ai_usage (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL,
      model TEXT,
      prompt_tokens INTEGER NOT NULL DEFAULT 0,
      completion_tokens INTEGER NOT NULL DEFAULT 0,
      cost REAL,
      ok INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS stt_usage (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      seconds REAL NOT NULL,
      ok INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS mail_log_at ON mail_log(created_at);
    CREATE INDEX IF NOT EXISTS ai_usage_at ON ai_usage(created_at);
    CREATE INDEX IF NOT EXISTS stt_usage_at ON stt_usage(created_at);
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      candidate_id INTEGER NOT NULL REFERENCES candidates(id),
      n INTEGER NOT NULL,
      level TEXT NOT NULL,
      paper TEXT NOT NULL,
      items TEXT NOT NULL,
      pos INTEGER NOT NULL DEFAULT 0,
      served_at TEXT,
      answers TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'active',
      started_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      ended_at TEXT,
      score INTEGER,
      total INTEGER,
      tab_switches INTEGER NOT NULL DEFAULT 0,
      ua TEXT,
      rec_file TEXT,
      rec_mime TEXT,
      rec_bytes INTEGER NOT NULL DEFAULT 0,
      rec_chunks INTEGER NOT NULL DEFAULT 0,
      drive_file_id TEXT,
      drive_link TEXT,
      drive_error TEXT,
      UNIQUE(candidate_id, n)
    );
  `);
  // One row per candidate login (email code or invite link), for HR's login history.
  db.exec(`
    CREATE TABLE IF NOT EXISTS logins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      candidate_id INTEGER NOT NULL REFERENCES candidates(id),
      at TEXT NOT NULL,
      method TEXT NOT NULL,
      ua TEXT,
      ip TEXT,
      country TEXT,
      new_device INTEGER NOT NULL DEFAULT 0,
      during_chance INTEGER
    );
    CREATE INDEX IF NOT EXISTS logins_candidate ON logins(candidate_id);
  `);
  const aCols = (db.prepare("PRAGMA table_info(answers)").all() as { name: string }[]).map((c) => c.name);
  for (const [name, type] of [["attempt_id", "INTEGER"], ["t_start", "REAL"], ["t_end", "REAL"], ["question", "TEXT"], ["expected", "TEXT"]]) {
    if (!aCols.includes(name)) db.exec(`ALTER TABLE answers ADD COLUMN ${name} ${type}`);
  }
  const tCols = (db.prepare("PRAGMA table_info(attempts)").all() as { name: string }[]).map((c) => c.name);
  if (!tCols.includes("sections")) db.exec("ALTER TABLE attempts ADD COLUMN sections TEXT");
  if (!tCols.includes("deadline")) db.exec("ALTER TABLE attempts ADD COLUMN deadline TEXT");
  if (!tCols.includes("video_state")) db.exec("ALTER TABLE attempts ADD COLUMN video_state TEXT NOT NULL DEFAULT 'none'");
  for (const t of ["ai_usage", "stt_usage"]) {
    const has = (db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).some((c) => c.name === "error");
    if (!has) db.exec(`ALTER TABLE ${t} ADD COLUMN error TEXT`);
  }
}

export function db(): DatabaseSync {
  if (!g.__db) g.__db = open();
  if (g.__dbMigrated !== SCHEMA_VERSION) {
    migrate(g.__db);
    g.__dbMigrated = SCHEMA_VERSION;
  }
  return g.__db;
}

export const now = () => new Date().toISOString();

export function getCandidateByToken(token: string): CandidateRow | undefined {
  return db().prepare("SELECT * FROM candidates WHERE token = ?").get(token) as CandidateRow | undefined;
}

export function getCandidate(id: number): CandidateRow | undefined {
  return db().prepare("SELECT * FROM candidates WHERE id = ?").get(id) as CandidateRow | undefined;
}

export function getAnswers(candidateId: number): AnswerRow[] {
  return db().prepare("SELECT * FROM answers WHERE candidate_id = ? ORDER BY q_index").all(candidateId) as AnswerRow[];
}

export function getAnswer(id: number): AnswerRow | undefined {
  return db().prepare("SELECT * FROM answers WHERE id = ?").get(id) as AnswerRow | undefined;
}

export function updateAnswer(id: number, fields: Partial<AnswerRow>) {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  const sql = `UPDATE answers SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`;
  db().prepare(sql).run(...keys.map((k) => (fields as Record<string, string | number | null>)[k]), id);
}

export function updateCandidate(id: number, fields: Partial<CandidateRow>) {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  const sql = `UPDATE candidates SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`;
  db().prepare(sql).run(...keys.map((k) => (fields as Record<string, string | number | null>)[k]), id);
}

/** The candidate for a login email: an open application first, otherwise the newest. */
export function getCandidateByEmail(email: string): CandidateRow | undefined {
  const rows = db().prepare("SELECT * FROM candidates WHERE lower(email) = lower(?) ORDER BY id DESC").all(email.trim()) as CandidateRow[];
  return rows.find((r) => r.stage !== "rej") ?? rows[0];
}

export type LoginRow = {
  id: number; candidate_id: number; at: string; method: "otp" | "link"; ua: string | null; ip: string | null; country: string | null;
  /** 1 when another browser or device was logged in before this one (that one was logged out). */
  new_device: number;
  /** The test chance that was running on the earlier device when this login happened, if any. */
  during_chance: number | null;
};

export function addLogin(row: Omit<LoginRow, "id">) {
  db()
    .prepare("INSERT INTO logins (candidate_id, at, method, ua, ip, country, new_device, during_chance) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(row.candidate_id, row.at, row.method, row.ua, row.ip, row.country, row.new_device, row.during_chance);
}

export function getAttempts(candidateId: number): AttemptRow[] {
  return db().prepare("SELECT * FROM attempts WHERE candidate_id = ? ORDER BY n").all(candidateId) as AttemptRow[];
}

export function getAttempt(id: number): AttemptRow | undefined {
  return db().prepare("SELECT * FROM attempts WHERE id = ?").get(id) as AttemptRow | undefined;
}

export function updateAttempt(id: number, fields: Partial<AttemptRow>) {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  const sql = `UPDATE attempts SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`;
  db().prepare(sql).run(...keys.map((k) => (fields as Record<string, string | number | null>)[k]), id);
}
