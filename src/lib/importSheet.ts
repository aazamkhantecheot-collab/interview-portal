import { readSheet } from "read-excel-file/universal-single-thread";
import { openInterviewFor } from "./invites";

/**
 * Reads a candidate list from Excel (.xlsx) or CSV and finds the name, email and role columns
 * by their headings (English or Hindi words HR commonly uses). Each row comes back with a status.
 */
export type ImportRow = { name: string; email: string; role: string; problem: string | null };
export type ImportResult = { rows: ImportRow[]; found: { name: string | null; email: string | null; role: string | null }; sheetRows: number };

export const MAX_IMPORT_ROWS = 200;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ALIASES = {
  name: ["name", "full name", "fullname", "candidate", "candidate name", "applicant", "applicant name", "naam", "student name", "employee name"],
  first: ["first name", "firstname", "given name"],
  last: ["last name", "lastname", "surname", "family name"],
  email: ["email", "e-mail", "mail", "email id", "emailid", "email address", "e mail", "gmail", "mail id"],
  role: ["role", "position", "post", "job", "job title", "designation", "profile", "applied for", "applied role", "applied position", "department", "vacancy", "opening"],
};
const norm = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/[_.:*]+/g, " ").replace(/\s+/g, " ").trim();
const cell = (v: unknown) => (v == null ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v)).replace(/\s+/g, " ").trim();

/** Small CSV reader: quotes, escaped quotes, commas / semicolons / tabs, Windows line endings, BOM. */
function parseCsv(text: string): string[][] {
  text = text.replace(/^﻿/, "");
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  const delim = [",", ";", "\t"].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === "") quoted = true;
    else if (ch === delim) { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += ch;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows;
}

export async function readTable(file: File): Promise<string[][]> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".csv") || lower.endsWith(".txt") || file.type === "text/csv") return parseCsv(await file.text());
  if (lower.endsWith(".xlsx") || file.type.includes("spreadsheetml")) {
    const data = (await readSheet(await file.arrayBuffer())) as unknown[][];
    return data.map((r) => r.map(cell));
  }
  if (lower.endsWith(".xls")) throw new Error("Old .xls files are not supported. In Excel choose File → Save As → Excel Workbook (.xlsx) or CSV.");
  throw new Error("Please upload an Excel (.xlsx) or CSV file.");
}

function findColumns(table: string[][]) {
  const pick = (hdr: string[], words: string[]) => {
    const exact = hdr.findIndex((h) => words.includes(h));
    if (exact >= 0) return exact;
    return hdr.findIndex((h) => h && words.some((w) => w.length > 3 && h.includes(w)));
  };
  // The heading row is the first of the top 10 rows that names an email column.
  for (let r = 0; r < Math.min(10, table.length); r++) {
    const hdr = table[r].map(norm);
    const email = pick(hdr, ALIASES.email);
    if (email < 0) continue;
    return {
      headerRow: r,
      email,
      name: pick(hdr, ALIASES.name),
      first: pick(hdr, ALIASES.first),
      last: pick(hdr, ALIASES.last),
      role: pick(hdr, ALIASES.role),
      labels: table[r],
    };
  }
  // No headings: the column that holds emails is the email; the first other text column is the name.
  const width = Math.max(0, ...table.slice(0, 20).map((r) => r.length));
  const score = (c: number) => table.slice(0, 20).filter((r) => EMAIL.test(cell(r[c]))).length;
  let email = -1;
  for (let c = 0; c < width; c++) if (score(c) > 0 && (email < 0 || score(c) > score(email))) email = c;
  const others = Array.from({ length: width }, (_, c) => c).filter((c) => c !== email);
  return { headerRow: -1, email, name: others[0] ?? -1, first: -1, last: -1, role: others[1] ?? -1, labels: [] as string[] };
}

export function toRows(table: string[][]): ImportResult {
  table = table.filter((r) => r.some((v) => cell(v)));
  const c = findColumns(table);
  const label = (i: number) => (i < 0 ? null : c.headerRow >= 0 ? cell(c.labels[i]) || `Column ${i + 1}` : `Column ${i + 1}`);
  const body = table.slice(c.headerRow + 1);
  const seen = new Set<string>();
  const rows: ImportRow[] = body.slice(0, MAX_IMPORT_ROWS).map((r) => {
    const name =
      c.name >= 0 ? cell(r[c.name]) : [c.first >= 0 ? cell(r[c.first]) : "", c.last >= 0 ? cell(r[c.last]) : ""].join(" ").trim();
    const email = c.email >= 0 ? cell(r[c.email]).replace(/^mailto:/i, "").toLowerCase() : "";
    const role = c.role >= 0 ? cell(r[c.role]) : "";
    return { name, email, role, problem: null };
  });
  for (const row of rows) row.problem = check(row, seen);
  return {
    rows,
    found: { name: c.name >= 0 ? label(c.name) : c.first >= 0 ? [label(c.first), label(c.last)].filter(Boolean).join(" + ") : null, email: label(c.email), role: label(c.role) },
    sheetRows: body.length,
  };
}

/** Why a row cannot be invited, or null when it is fine. `seen` tracks emails earlier in the same list. */
export function check(row: { name: string; email: string; role: string }, seen: Set<string>): string | null {
  if (!row.name) return "Name missing";
  if (!row.email) return "Email missing";
  if (!EMAIL.test(row.email)) return "Email looks wrong";
  if (!row.role) return "Role missing";
  const key = row.email.toLowerCase();
  if (seen.has(key)) return "Same email twice in this list";
  seen.add(key);
  const open = openInterviewFor(key);
  if (open) return `Already has an interview in progress (${open.role})`;
  return null;
}
