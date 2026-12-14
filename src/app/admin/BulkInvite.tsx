"use client";

import { useMemo, useState } from "react";
import s from "./admin.module.css";
import TestPick, { type TestInfo } from "./TestPick";

type Row = { name: string; email: string; role: string; on: boolean; serverProblem: string | null; serverEmail: string };
type Found = { name: string | null; email: string | null; role: string | null };
type Result = { email: string; ok: boolean; emailed?: boolean; error?: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SAMPLE = "Name,Email,Role\nRiya Sharma,riya@example.com,Sales Executive\nAman Verma,aman@example.com,Developer\n";

/** Upload an Excel/CSV list, check and edit it as a table, then invite everyone ticked with one click. */
export default function BulkInvite({ tests, onClose, onSent }: { tests: TestInfo[]; onClose: () => void; onSent: () => void }) {
  const [test, setTest] = useState("");
  const testRole = (() => {
    const t = tests.find((x) => x.id === test);
    return t ? t.role || t.title : "";
  })();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [fileName, setFileName] = useState("");
  const [extra, setExtra] = useState(0);
  const [roleAll, setRoleAll] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [results, setResults] = useState<Result[] | null>(null);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setErr("");
    setBusy(true);
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/admin/candidates/import", { method: "POST", body: fd });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setErr(j.error || "Could not read this file.");
    setFileName(file.name);
    setFound(j.found);
    setExtra(Math.max(0, j.sheetRows - j.rows.length));
    setRows(
      (j.rows as { name: string; email: string; role: string; problem: string | null }[]).map((r) => ({
        name: r.name, email: r.email, role: r.role, on: !r.problem, serverProblem: r.problem, serverEmail: r.email,
      })),
    );
  };

  // What is wrong with each row right now (after HR's edits).
  const problems = useMemo(() => {
    if (!rows) return [];
    const seen = new Set<string>();
    return rows.map((r) => {
      const role = r.role || roleAll || testRole;
      let p: string | null = null;
      if (!r.name.trim()) p = "Name missing";
      else if (!r.email.trim()) p = "Email missing";
      else if (!EMAIL.test(r.email.trim())) p = "Email looks wrong";
      else if (!role.trim()) p = "Role missing";
      else if (seen.has(r.email.trim().toLowerCase())) p = "Same email twice in this list";
      else if (r.serverProblem && r.email === r.serverEmail && /in progress/.test(r.serverProblem)) p = r.serverProblem;
      if (r.on) seen.add(r.email.trim().toLowerCase());
      return p;
    });
  }, [rows, roleAll, testRole]);

  // Editing a row ticks it, so a fixed row is sent without an extra click.
  const set = (i: number, patch: Partial<Row>) =>
    setRows((rs) => rs!.map((r, k) => (k === i ? { ...r, ...("on" in patch ? {} : { on: true }), ...patch } : r)));
  const ready = rows ? rows.filter((r, i) => r.on && !problems[i]).length : 0;
  const blocked = rows ? rows.filter((r, i) => r.on && problems[i]).length : 0;
  const allOn = rows?.length ? rows.every((r) => r.on) : false;

  const send = async () => {
    if (!rows) return;
    if (!test) return setErr("Please choose the test for these candidates.");
    setBusy(true);
    setErr("");
    const pick = rows.filter((r, i) => r.on && !problems[i]).map((r) => ({ name: r.name.trim(), email: r.email.trim(), role: (r.role || roleAll).trim() }));
    const res = await fetch("/api/admin/candidates/bulk", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rows: pick, test }) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setErr(j.error || "Could not send invites.");
    setResults(j.results);
    onSent();
  };

  if (results) {
    const sent = results.filter((r) => r.ok && r.emailed).length;
    const savedOnly = results.filter((r) => r.ok && !r.emailed).length;
    const failed = results.filter((r) => !r.ok).length;
    return (
      <>
        <div className={`${s.notice} ${failed || savedOnly ? s.noticeBad : s.noticeOk}`}>
          {sent} invite{sent === 1 ? "" : "s"} emailed.
          {savedOnly > 0 && ` ${savedOnly} added but the email could not be sent (use Resend invite email later).`}
          {failed > 0 && ` ${failed} not added.`}
        </div>
        <div className={s.bulkWrap}>
          <table className={s.bulkTable}>
            <thead><tr><th>Email</th><th>Result</th></tr></thead>
            <tbody>
              {results.map((r, i) => (
                <tr key={i}>
                  <td>{r.email}</td>
                  <td className={r.ok && r.emailed ? s.pass : s.fail}>{r.ok ? (r.emailed ? "Invite emailed" : `Added, email not sent: ${r.error}`) : r.error}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className={s.modalActions}><button className={`${s.btn} ${s.pri}`} type="button" onClick={onClose}>Done</button></div>
      </>
    );
  }

  if (!rows) {
    return (
      <>
        <p className={s.help}>Upload an Excel (.xlsx) or CSV file with a heading row such as <b>Name, Email, Role</b>. Headings like “Full Name”, “Email ID”, “Post” or “Designation” also work.</p>
        <label className={s.drop}>
          <input type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => upload(e.target.files?.[0])} disabled={busy} />
          <b>{busy ? "Reading file…" : "Choose Excel or CSV file"}</b>
          <span>Up to 200 candidates at a time. Nothing is sent until you check the list.</span>
        </label>
        <p className={s.small}>
          <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(SAMPLE)}`} download="candidates-sample.csv">Download a sample file</a>
        </p>
        {err && <p className={s.err}>{err}</p>}
        <div className={s.modalActions}><button className={s.btn} type="button" onClick={onClose}>Cancel</button></div>
      </>
    );
  }

  return (
    <>
      <div className={s.bulkInfo}>
        <span><b>{fileName}</b> · {rows.length} candidate{rows.length === 1 ? "" : "s"} found{extra ? ` (first 200 of ${rows.length + extra})` : ""}</span>
        <span className={s.dim}>
          Columns used: Name ← {found?.name ?? "not found"} · Email ← {found?.email} · Role ← {found?.role ?? "not found"}
        </span>
        <button className={s.linkBtn} type="button" onClick={() => { setRows(null); setResults(null); }}>Choose another file</button>
      </div>
      <div className={s.bulkTest}>
        <TestPick tests={tests} value={test} onChange={setTest} />
        {!found?.role && (
          <label className={`${s.field} ${s.roleAll}`}>
            <span>No role column in the file. Role for everyone <i className={s.optional}>(optional)</i>:</span>
            <input className={s.input} placeholder={testRole || "Same as the test"} value={roleAll} onChange={(e) => setRoleAll(e.target.value)} />
          </label>
        )}
      </div>
      <p className={s.small}>Everyone in this list gets the same test. Upload a separate file for each test.</p>
      <div className={s.bulkWrap}>
        <table className={s.bulkTable}>
          <thead>
            <tr>
              <th><input type="checkbox" aria-label="Select all" checked={allOn} onChange={(e) => setRows(rows.map((r) => ({ ...r, on: e.target.checked })))} /></th>
              <th>Name</th><th>Email</th><th>Role</th><th>Check</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className={problems[i] ? s.rowBad : !r.on ? s.rowOff : ""}>
                <td><input type="checkbox" aria-label={`Invite ${r.name || "row " + (i + 1)}`} checked={r.on} onChange={(e) => set(i, { on: e.target.checked })} /></td>
                <td><input className={s.cellInput} value={r.name} onChange={(e) => set(i, { name: e.target.value })} aria-label="Name" /></td>
                <td><input className={s.cellInput} value={r.email} onChange={(e) => set(i, { email: e.target.value })} aria-label="Email" /></td>
                <td><input className={s.cellInput} value={r.role} placeholder={roleAll} onChange={(e) => set(i, { role: e.target.value })} aria-label="Role" /></td>
                <td className={s.checkCell}>{problems[i] ? <span className={s.fail}>{problems[i]}</span> : r.on ? <span className={s.pass}>Ready</span> : <span className={s.dim}>Not selected</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {err && <p className={s.err}>{err}</p>}
      <div className={s.modalActions}>
        {blocked > 0 && <span className={`${s.dim} ${s.grow}`}>{blocked} ticked row{blocked === 1 ? " has" : "s have"} a problem and will be skipped. Fix the cell to include {blocked === 1 ? "it" : "them"}.</span>}
        <button className={s.btn} type="button" onClick={onClose}>Cancel</button>
        <button className={`${s.btn} ${s.pri}`} type="button" disabled={busy || ready === 0} onClick={send}>
          {busy ? `Sending ${ready} invites…` : `Send invites to ${ready} candidate${ready === 1 ? "" : "s"}`}
        </button>
      </div>
    </>
  );
}
