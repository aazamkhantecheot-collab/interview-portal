"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import s from "./admin.module.css";
import q from "./qbank.module.css";
import Icon from "@/components/Icon";

/* Same shapes as config/tests/<id>.json */
type Mcq = { q: string; options: string[]; answer: number };
type Video = { q: string; cover: string[]; seconds: number; expectedPoints: string[] };
type Section = { key: string; name: string; seconds: number; count: number };
type Level = { name: string; mcq: Record<string, Mcq[]>; video: Video[] };
type TestFile = {
  role: string; title: string; maxAttempts: number; passPercent: number; videoAfterSection: number; thinkSeconds: number;
  sections: Section[]; levels: Level[];
};
type Summary = {
  id: string; title: string; role: string; minutes: number; sections: string[]; candidates: number;
  levels: { name: string; mcq: number; video: number; short: string[] }[];
};
type Suggested =
  | { kind: "mcq"; section: string; q: string; options: string[]; answer: number; note: string; problem: string | null }
  | { kind: "video"; q: string; cover: string[]; seconds: number; expectedPoints: string[]; note: string; problem: string | null };

const LETTERS = "ABCDEF";
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

/** The Question bank: every test (one per role), its questions and answers, and the AI question maker. */
export default function QuestionBank({ onToast }: { onToast: (m: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  return open ? (
    <TestEditor id={open} onBack={() => setOpen(null)} onToast={onToast} />
  ) : (
    <TestList onOpen={setOpen} onToast={onToast} />
  );
}

/* ---------------- All tests ---------------- */

function TestList({ onOpen, onToast }: { onOpen: (id: string) => void; onToast: (m: string) => void }) {
  const [tests, setTests] = useState<Summary[] | null>(null);
  const [err, setErr] = useState("");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let live = true;
    fetch("/api/admin/tests", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => live && (j.tests ? setTests(j.tests) : setErr(j.error || "Could not load the tests.")))
      .catch(() => live && setErr("Could not load the tests."));
    return () => {
      live = false;
    };
  }, []);

  return (
    <>
      <header className={s.head}>
        <div>
          <p className={s.eyebrow}>Tests</p>
          <h1 className={s.title}>Question bank</h1>
        </div>
        <div className={s.headActions}>
          <button className={`${s.btn} ${s.pri}`} onClick={() => setCreating(true)}><Icon name="plus" size={16} stroke={2.2} /> New test for a role</button>
        </div>
      </header>
      <p className={q.lead}>
        Each role has its own test. Open a test to see every question with its answer, edit or add questions, change the sections and timings, or let the AI make questions from a file.
      </p>
      {err && <p className={s.err}>{err}</p>}
      {!tests && !err && <p className={s.dim}>Loading…</p>}
      <div className={q.cards}>
        {tests?.map((t) => (
          <button key={t.id} className={q.card} onClick={() => onOpen(t.id)}>
            <span className={q.cardTop}>
              <b className={q.cardTitle}>{t.title}</b>
              <span className={s.dim}>{t.role || "Any role"} · about {t.minutes} min</span>
            </span>
            <span className={q.cardSecs}>{t.sections.join(" · ")}</span>
            <span className={q.levelRow}>
              {t.levels.map((l, i) => (
                <span key={i} className={`${q.levelPill} ${l.short.length ? q.levelShort : ""}`} title={l.short.length ? `Not enough questions in: ${l.short.join(", ")}` : undefined}>
                  <b>L{i + 1}</b> {l.mcq} MCQ · {l.video} video
                </span>
              ))}
            </span>
            {t.levels.some((l) => l.short.length) && <span className={q.warnLine}>Some sections have fewer questions than the test asks for</span>}
            <span className={s.dim}>{t.candidates ? `${t.candidates} candidate${t.candidates === 1 ? "" : "s"} invited` : "Not used yet"}</span>
          </button>
        ))}
      </div>
      {creating && tests && (
        <NewTest
          tests={tests}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            onToast("Test created");
            onOpen(id);
          }}
        />
      )}
    </>
  );
}

function NewTest({ tests, onClose, onCreated }: { tests: Summary[]; onClose: () => void; onCreated: (id: string) => void }) {
  const [f, setF] = useState({ title: "", role: "", copyFrom: "", withQuestions: false });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <div className={s.modalBg} onClick={onClose}>
      <form
        className={s.modal}
        onClick={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr("");
          const res = await fetch("/api/admin/tests", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ title: f.title, role: f.role || f.title.replace(/\s*(assessment|test)$/i, ""), copyFrom: f.copyFrom || undefined, withQuestions: f.withQuestions }),
          });
          const j = await res.json().catch(() => ({}));
          setBusy(false);
          if (!res.ok) return setErr(j.error || "Could not create the test.");
          onCreated(j.id);
        }}
      >
        <p className={s.eyebrow}>New role</p>
        <h2 className={s.modalTitle}>New test</h2>
        <label className={s.field}><span>Test name</span><input className={s.input} required autoFocus placeholder="e.g. Sales Executive assessment" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
        <label className={s.field}><span>Role <i className={s.optional}>(filled in when inviting)</i></span><input className={s.input} placeholder="e.g. Sales Executive" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} /></label>
        <label className={s.field}>
          <span>Start from</span>
          <select className={s.input} value={f.copyFrom} onChange={(e) => setF({ ...f, copyFrom: e.target.value })}>
            <option value="">An empty test (one section, 3 levels)</option>
            {tests.map((t) => <option key={t.id} value={t.id}>Copy of: {t.title}</option>)}
          </select>
        </label>
        {f.copyFrom && (
          <label className={q.check}>
            <input type="checkbox" checked={f.withQuestions} onChange={(e) => setF({ ...f, withQuestions: e.target.checked })} />
            <span>Copy its questions too (otherwise only its sections and timings)</span>
          </label>
        )}
        {err && <p className={s.err}>{err}</p>}
        <div className={s.modalActions}>
          <button type="button" className={s.btn} onClick={onClose}>Cancel</button>
          <button className={`${s.btn} ${s.pri}`} disabled={busy}>{busy ? "Creating…" : "Create test"}</button>
        </div>
      </form>
    </div>
  );
}

/* ---------------- One test ---------------- */

type Tab = "questions" | "settings" | "ai";

function TestEditor({ id, onBack, onToast }: { id: string; onBack: () => void; onToast: (m: string) => void }) {
  const [test, setTest] = useState<TestFile | null>(null);
  const [version, setVersion] = useState(0);
  const [used, setUsed] = useState(0);
  const [err, setErr] = useState("");
  const [saveErr, setSaveErr] = useState("");
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<Tab>("questions");
  const [level, setLevel] = useState(0);
  const [confirmDel, setConfirmDel] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/tests/${encodeURIComponent(id)}`, { cache: "no-store" });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return setErr(j.error || "Could not load the test.");
    setTest(j.test);
    setVersion(j.version);
    setUsed(j.candidates);
    setSaveErr("");
  }, [id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load
    load();
  }, [load]);

  /** Saves the whole test; returns true when it worked. */
  const save = useCallback(
    async (next: TestFile, msg = "Saved"): Promise<boolean> => {
      setSaving(true);
      setSaveErr("");
      const res = await fetch(`/api/admin/tests/${encodeURIComponent(id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ test: next, version }),
      });
      const j = await res.json().catch(() => ({}));
      setSaving(false);
      if (!res.ok) {
        setSaveErr(j.error || "Could not save.");
        return false;
      }
      setTest(next);
      setVersion(j.version);
      onToast(msg);
      return true;
    },
    [id, version, onToast],
  );

  if (err) return <p className={s.err}>{err} <button className={s.linkBtn} onClick={onBack}>Back to all tests</button></p>;
  if (!test) return <p className={s.dim}>Loading…</p>;
  const lv = Math.min(level, test.levels.length - 1);

  return (
    <>
      <header className={s.head}>
        <div>
          <button className={`${s.linkBtn} ${q.back}`} onClick={onBack}><Icon name="arrowLeft" size={15} /> All tests</button>
          <h1 className={s.title}>{test.title}</h1>
          <p className={q.sub}>
            {test.role || "Any role"} · {test.sections.length} section{test.sections.length === 1 ? "" : "s"} · {test.levels.length} level{test.levels.length === 1 ? "" : "s"} ·{" "}
            {used ? `${used} candidate${used === 1 ? "" : "s"} invited with it` : "not used yet"}
          </p>
        </div>
        <div className={s.headActions}>
          {saving && <span className={s.dim}>Saving…</span>}
          <button className={`${s.btn} ${s.ghostBad}`} onClick={() => setConfirmDel(true)}>Delete test</button>
        </div>
      </header>
      {saveErr && (
        <div className={`${s.notice} ${s.noticeBad}`}>
          {saveErr} {/Reload/.test(saveErr) && <button className={s.linkBtn} onClick={load}>Reload</button>}
        </div>
      )}
      {used > 0 && <p className={q.info}>Changes apply to tests started from now on. Chances already started keep their questions.</p>}

      <div className={s.tabs} role="tablist">
        <button role="tab" aria-selected={tab === "questions"} className={tab === "questions" ? s.tabOn : ""} onClick={() => setTab("questions")}>Questions and answers</button>
        <button role="tab" aria-selected={tab === "ai"} className={tab === "ai" ? s.tabOn : ""} onClick={() => setTab("ai")}><Icon name="sparkle" size={15} /> Make questions with AI</button>
        <button role="tab" aria-selected={tab === "settings"} className={tab === "settings" ? s.tabOn : ""} onClick={() => setTab("settings")}>Sections and settings</button>
      </div>

      {tab !== "settings" && (
        <div className={q.levelTabs} role="tablist" aria-label="Level">
          {test.levels.map((l, i) => {
            const n = Object.values(l.mcq).reduce((a, x) => a + x.length, 0);
            return (
              <button key={i} role="tab" aria-selected={lv === i} className={`${q.levelTab} ${lv === i ? q.levelOn : ""}`} onClick={() => setLevel(i)}>
                <b>{l.name}</b>
                <span>Chance {i + 1} · {n} MCQ · {l.video.length} video</span>
              </button>
            );
          })}
        </div>
      )}

      {tab === "questions" && <Questions key={lv} test={test} level={lv} save={save} />}
      {tab === "ai" && <AiMaker id={id} test={test} level={lv} save={save} onDone={() => setTab("questions")} />}
      {tab === "settings" && <Settings key={version} test={test} save={save} />}

      {confirmDel && (
        <div className={s.modalBg} onClick={() => setConfirmDel(false)}>
          <div className={s.modal} role="alertdialog" onClick={(e) => e.stopPropagation()}>
            <h2 className={s.modalTitle}>Delete “{test.title}”?</h2>
            <p className={s.help}>
              {used
                ? `${used} candidate${used === 1 ? " was" : "s were"} invited with this test, so it cannot be deleted.`
                : "It disappears from the invite form. The file is kept in config/tests-deleted, so it can be brought back."}
            </p>
            <div className={s.modalActions}>
              <button className={s.btn} onClick={() => setConfirmDel(false)}>Cancel</button>
              {!used && (
                <button
                  className={`${s.btn} ${s.dangerSolid}`}
                  onClick={async () => {
                    const res = await fetch(`/api/admin/tests/${encodeURIComponent(id)}`, { method: "DELETE" });
                    const j = await res.json().catch(() => ({}));
                    setConfirmDel(false);
                    if (!res.ok) return setSaveErr(j.error || "Could not delete.");
                    onToast("Test deleted");
                    onBack();
                  }}
                >
                  Delete test
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/* ---------------- Questions and answers ---------------- */

type Editing = { kind: "mcq"; section: string; index: number | null } | { kind: "video"; index: number | null };

function Questions({ test, level, save }: { test: TestFile; level: number; save: (t: TestFile, msg?: string) => Promise<boolean> }) {
  const [filter, setFilter] = useState<string>("all"); // "all", a section key, or "video"
  const [term, setTerm] = useState("");
  const [editing, setEditing] = useState<Editing | null>(null);
  const [removing, setRemoving] = useState<Editing | null>(null);
  const L = test.levels[level];
  const t = term.trim().toLowerCase();
  const match = (txt: string) => !t || txt.toLowerCase().includes(t);

  const remove = async (e: Editing) => {
    const next = clone(test);
    const l = next.levels[level];
    if (e.kind === "video") l.video.splice(e.index!, 1);
    else l.mcq[e.section].splice(e.index!, 1);
    if (await save(next, "Question deleted")) setRemoving(null);
  };

  const sections = test.sections.filter((x) => filter === "all" || filter === x.key);
  return (
    <>
      <div className={q.toolbar}>
        <div className={q.chips}>
          <button className={`${q.chip} ${filter === "all" ? q.chipOn : ""}`} onClick={() => setFilter("all")}>All</button>
          {test.sections.map((x) => {
            const n = L.mcq[x.key]?.length ?? 0;
            return (
              <button key={x.key} className={`${q.chip} ${filter === x.key ? q.chipOn : ""}`} onClick={() => setFilter(x.key)}>
                {x.name} <i className={n < x.count ? q.chipShort : ""}>{n}/{x.count}</i>
              </button>
            );
          })}
          <button className={`${q.chip} ${filter === "video" ? q.chipOn : ""}`} onClick={() => setFilter("video")}><Icon name="video" size={14} /> Video <i>{L.video.length}</i></button>
        </div>
        <div className={q.toolRight}>
          <input className={s.search} type="search" placeholder="Search questions" aria-label="Search questions" value={term} onChange={(e) => setTerm(e.target.value)} />
          <button className={`${s.btn} ${s.pri}`} onClick={() => setEditing(filter === "video" ? { kind: "video", index: null } : { kind: "mcq", section: filter === "all" ? test.sections[0].key : filter, index: null })}>
            <Icon name="plus" size={15} stroke={2.2} /> Add question
          </button>
        </div>
      </div>

      {filter !== "video" &&
        sections.map((x) => {
          const list = (L.mcq[x.key] ?? []).map((m, i) => [m, i] as const).filter(([m]) => match(m.q) || m.options.some(match));
          const total = L.mcq[x.key]?.length ?? 0;
          return (
            <section key={x.key} className={q.group}>
              <div className={q.groupHead}>
                <h3>{x.name}</h3>
                <span className={s.dim}>{x.seconds} s per question · the test draws {x.count} of {total}</span>
                {total < x.count && <span className={q.short}>Needs {x.count - total} more</span>}
                <button className={s.linkBtn} onClick={() => setEditing({ kind: "mcq", section: x.key, index: null })}><Icon name="plus" size={14} stroke={2.2} /> Add to this section</button>
              </div>
              {list.length === 0 && <p className={q.empty}>{t ? "No question matches the search." : "No questions yet. Add them here or with the AI."}</p>}
              <ol className={q.qList}>
                {list.map(([m, i]) => (
                  <li key={i} className={q.qItem}>
                    <span className={q.qNo}>{i + 1}</span>
                    <div className={q.qBody}>
                      <QText text={m.q} />
                      <ul className={q.opts}>
                        {m.options.map((o, k) => (
                          <li key={k} className={k === m.answer ? q.right : ""}>
                            <span className={q.optKey}>{k === m.answer ? <Icon name="check" size={13} stroke={2.6} /> : LETTERS[k]}</span>
                            <span>{o}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className={q.qActions}>
                      <button className={s.btn} onClick={() => setEditing({ kind: "mcq", section: x.key, index: i })}>Edit</button>
                      <button className={`${s.btn} ${s.ghostBad}`} onClick={() => setRemoving({ kind: "mcq", section: x.key, index: i })} aria-label="Delete question">Delete</button>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          );
        })}

      {(filter === "video" || filter === "all") && (
        <section className={q.group}>
          <div className={q.groupHead}>
            <h3><Icon name="video" size={18} className={q.hIcon} /> Video questions</h3>
            <span className={s.dim}>Answered out loud on camera; all of them are asked in this level</span>
            <button className={s.linkBtn} onClick={() => setEditing({ kind: "video", index: null })}><Icon name="plus" size={14} stroke={2.2} /> Add video question</button>
          </div>
          {L.video.length === 0 && <p className={q.empty}>No video questions in this level.</p>}
          <ol className={q.qList}>
            {L.video
              .map((v, i) => [v, i] as const)
              .filter(([v]) => match(v.q))
              .map(([v, i]) => (
                <li key={i} className={q.qItem}>
                  <span className={q.qNo}>V{i + 1}</span>
                  <div className={q.qBody}>
                    <QText text={v.q} />
                    <p className={q.meta}>{Math.round(v.seconds / 60 * 10) / 10} min to answer</p>
                    {v.cover.length > 0 && (
                      <div className={q.twoCol}>
                        <div><b className={q.miniHead}>Shown to the candidate</b><ul className={q.bullets}>{v.cover.map((c, k) => <li key={k}>{c}</li>)}</ul></div>
                        <div><b className={q.miniHead}>AI checks for</b><ul className={q.bullets}>{v.expectedPoints.map((c, k) => <li key={k}>{c}</li>)}</ul></div>
                      </div>
                    )}
                  </div>
                  <div className={q.qActions}>
                    <button className={s.btn} onClick={() => setEditing({ kind: "video", index: i })}>Edit</button>
                    <button className={`${s.btn} ${s.ghostBad}`} onClick={() => setRemoving({ kind: "video", index: i })} aria-label="Delete video question">Delete</button>
                  </div>
                </li>
              ))}
          </ol>
        </section>
      )}

      {editing?.kind === "mcq" && (
        <McqEditor
          sections={test.sections}
          section={editing.section}
          value={editing.index === null ? null : L.mcq[editing.section][editing.index]}
          onClose={() => setEditing(null)}
          onSave={async (m, section) => {
            const next = clone(test);
            const l = next.levels[level];
            if (editing.index === null) (l.mcq[section] ??= []).push(m);
            else if (section === editing.section) l.mcq[section][editing.index] = m;
            else {
              l.mcq[editing.section].splice(editing.index, 1);
              (l.mcq[section] ??= []).push(m);
            }
            if (await save(next, editing.index === null ? "Question added" : "Question saved")) setEditing(null);
          }}
        />
      )}
      {editing?.kind === "video" && (
        <VideoEditor
          value={editing.index === null ? null : L.video[editing.index]}
          onClose={() => setEditing(null)}
          onSave={async (v) => {
            const next = clone(test);
            const l = next.levels[level];
            if (editing.index === null) l.video.push(v);
            else l.video[editing.index] = v;
            if (await save(next, editing.index === null ? "Video question added" : "Video question saved")) setEditing(null);
          }}
        />
      )}
      {removing && (
        <div className={s.modalBg} onClick={() => setRemoving(null)}>
          <div className={s.modal} role="alertdialog" onClick={(e) => e.stopPropagation()}>
            <h2 className={s.modalTitle}>Delete this question?</h2>
            <p className={s.help}>
              {removing.kind === "video" ? L.video[removing.index!]?.q : L.mcq[removing.section][removing.index!]?.q.split("\n")[0]}
            </p>
            <div className={s.modalActions}>
              <button className={s.btn} onClick={() => setRemoving(null)}>Cancel</button>
              <button className={`${s.btn} ${s.dangerSolid}`} onClick={() => remove(removing)}>Delete</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** Question text: the first line as text, the rest (code, a small table) as written. */
function QText({ text }: { text: string }) {
  const [first, ...rest] = text.split("\n");
  return (
    <>
      <p className={q.qText}>{first}</p>
      {rest.length > 0 && <pre className={q.code}>{rest.join("\n")}</pre>}
    </>
  );
}

function McqEditor({ sections, section, value, onClose, onSave }: {
  sections: Section[]; section: string; value: Mcq | null; onClose: () => void; onSave: (m: Mcq, section: string) => Promise<void>;
}) {
  const [text, setText] = useState(value?.q ?? "");
  const [opts, setOpts] = useState<string[]>(value?.options ?? ["", "", "", ""]);
  const [answer, setAnswer] = useState(value?.answer ?? 0);
  const [sec, setSec] = useState(section);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const seconds = sections.find((x) => x.key === sec)?.seconds ?? 30;
  const tooLong = text.length > seconds * 7;

  const submit = async () => {
    const options = opts.map((o) => o.trim());
    if (!text.trim()) return setErr("Write the question.");
    if (options.length < 2 || options.some((o) => !o)) return setErr("Fill every option (or remove empty ones).");
    if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) return setErr("Two options are the same.");
    if (options.some((o) => /\b(all|none) of the above\b/i.test(o))) return setErr('Options are shuffled for each candidate, so "all/none of the above" does not work. Write the option out.');
    setBusy(true);
    setErr("");
    await onSave({ q: text.trim(), options, answer }, sec);
    setBusy(false);
  };

  return (
    <div className={s.modalBg} onClick={onClose}>
      <div className={`${s.modal} ${q.editor}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-labelledby="mcqTitle">
        <h2 id="mcqTitle" className={s.modalTitle}>{value ? "Edit question" : "New question"}</h2>
        <label className={s.field}>
          <span>Section</span>
          <select className={s.input} value={sec} onChange={(e) => setSec(e.target.value)}>
            {sections.map((x) => <option key={x.key} value={x.key}>{x.name} ({x.seconds} s)</option>)}
          </select>
        </label>
        <label className={s.field}>
          <span>Question <i className={s.optional}>(lines after the first are shown as written: good for code or a small table)</i></span>
          <textarea className={`${s.input} ${q.area}`} rows={4} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
        </label>
        {tooLong && <p className={q.hint}>This is long for {seconds} seconds. Candidates read about 6 to 7 characters a second.</p>}
        <div className={s.field}>
          <span>Options · choose the correct one</span>
          <div className={q.optEdit}>
            {opts.map((o, k) => (
              <div key={k} className={`${q.optRow} ${answer === k ? q.optRowOn : ""}`}>
                <label className={q.radio} title="Correct answer">
                  <input type="radio" name="answer" checked={answer === k} onChange={() => setAnswer(k)} />
                  <span>{LETTERS[k]}</span>
                </label>
                <input className={s.input} value={o} placeholder={`Option ${LETTERS[k]}`} onChange={(e) => setOpts(opts.map((x, j) => (j === k ? e.target.value : x)))} />
                {opts.length > 2 && (
                  <button
                    type="button"
                    className={q.xBtn}
                    aria-label={`Remove option ${LETTERS[k]}`}
                    onClick={() => {
                      setOpts(opts.filter((_, j) => j !== k));
                      setAnswer(answer === k ? 0 : answer > k ? answer - 1 : answer);
                    }}
                  >
                    <Icon name="x" size={15} />
                  </button>
                )}
              </div>
            ))}
          </div>
          {opts.length < 6 && <button type="button" className={s.linkBtn} onClick={() => setOpts([...opts, ""])}><Icon name="plus" size={14} stroke={2.2} /> Add option</button>}
        </div>
        <p className={q.hint}>Options are shuffled for every candidate.</p>
        {err && <p className={s.err}>{err}</p>}
        <div className={s.modalActions}>
          <button className={s.btn} onClick={onClose}>Cancel</button>
          <button className={`${s.btn} ${s.pri}`} disabled={busy} onClick={submit}>{busy ? "Saving…" : "Save question"}</button>
        </div>
      </div>
    </div>
  );
}

const lines = (t: string) => t.split("\n").map((x) => x.trim()).filter(Boolean);

function VideoEditor({ value, onClose, onSave }: { value: Video | null; onClose: () => void; onSave: (v: Video) => Promise<void> }) {
  const [text, setText] = useState(value?.q ?? "");
  const [cover, setCover] = useState((value?.cover ?? []).join("\n"));
  const [points, setPoints] = useState((value?.expectedPoints ?? []).join("\n"));
  const [minutes, setMinutes] = useState(String((value?.seconds ?? 120) / 60));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const submit = async () => {
    const sec = Math.round(Number(minutes) * 60);
    if (!text.trim()) return setErr("Write the question.");
    if (!lines(points).length) return setErr("Add at least one point the AI should check for.");
    if (!(sec >= 10 && sec <= 600)) return setErr("Answer time must be between 0.5 and 10 minutes.");
    setBusy(true);
    setErr("");
    await onSave({ q: text.trim(), cover: lines(cover), expectedPoints: lines(points), seconds: sec });
    setBusy(false);
  };
  return (
    <div className={s.modalBg} onClick={onClose}>
      <div className={`${s.modal} ${q.editor}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-labelledby="vidTitle">
        <h2 id="vidTitle" className={s.modalTitle}>{value ? "Edit video question" : "New video question"}</h2>
        <label className={s.field}><span>Question</span><textarea className={`${s.input} ${q.area}`} rows={3} value={text} onChange={(e) => setText(e.target.value)} autoFocus /></label>
        <label className={s.field}><span>Points shown to the candidate <i className={s.optional}>(one per line)</i></span><textarea className={`${s.input} ${q.area}`} rows={4} value={cover} onChange={(e) => setCover(e.target.value)} /></label>
        <label className={s.field}><span>What a good answer contains: the AI grades against these <i className={s.optional}>(one per line)</i></span><textarea className={`${s.input} ${q.area}`} rows={5} value={points} onChange={(e) => setPoints(e.target.value)} /></label>
        <label className={`${s.field} ${q.narrow}`}><span>Answer time (minutes)</span><input className={s.input} type="number" min={0.5} max={10} step={0.5} value={minutes} onChange={(e) => setMinutes(e.target.value)} /></label>
        {err && <p className={s.err}>{err}</p>}
        <div className={s.modalActions}>
          <button className={s.btn} onClick={onClose}>Cancel</button>
          <button className={`${s.btn} ${s.pri}`} disabled={busy} onClick={submit}>{busy ? "Saving…" : "Save question"}</button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Sections and settings ---------------- */

const keyFrom = (name: string, taken: string[]) => {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "section";
  let k = base;
  for (let i = 2; taken.includes(k); i++) k = `${base}-${i}`;
  return k;
};

function Settings({ test, save }: { test: TestFile; save: (t: TestFile, msg?: string) => Promise<boolean> }) {
  const [t, setT] = useState<TestFile>(() => clone(test));
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(t) !== JSON.stringify(test);
  const set = (patch: Partial<TestFile>) => setT({ ...t, ...patch });
  const setSec = (i: number, patch: Partial<Section>) => set({ sections: t.sections.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  const move = (i: number, d: -1 | 1) => {
    const a = [...t.sections];
    [a[i], a[i + d]] = [a[i + d], a[i]];
    set({ sections: a });
  };
  const inSection = (key: string) => t.levels.reduce((n, l) => n + (l.mcq[key]?.length ?? 0), 0);
  const mins = Math.round(
    (t.sections.reduce((n, x) => n + x.count * x.seconds, 0) + (t.levels[0]?.video.reduce((n, v) => n + v.seconds + t.thinkSeconds, 0) ?? 0)) / 60,
  );

  return (
    <div className={q.settings}>
      <section className={s.sec}>
        <h3 className={s.secTitle}><span>01</span>The test</h3>
        <div className={q.grid2}>
          <label className={s.field}><span>Test name</span><input className={s.input} value={t.title} onChange={(e) => set({ title: e.target.value })} /></label>
          <label className={s.field}><span>Role (filled in when inviting)</span><input className={s.input} value={t.role} onChange={(e) => set({ role: e.target.value })} /></label>
          <label className={s.field}><span>Pass mark for MCQs (%)</span><input className={s.input} type="number" min={0} max={100} value={t.passPercent} onChange={(e) => set({ passPercent: Number(e.target.value) })} /></label>
          <label className={s.field}><span>Chances</span>
            <select className={s.input} value={t.maxAttempts} onChange={(e) => set({ maxAttempts: Number(e.target.value) })}>
              {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n} disabled={n > t.levels.length}>{n}{n > t.levels.length ? " (add more levels first)" : ""}</option>)}
            </select>
          </label>
          <label className={s.field}><span>Video section comes</span>
            <select className={s.input} value={Math.min(t.videoAfterSection, t.sections.length)} onChange={(e) => set({ videoAfterSection: Number(e.target.value) })}>
              <option value={0}>First, before all MCQ sections</option>
              {t.sections.map((x, i) => <option key={x.key} value={i + 1}>{i + 1 === t.sections.length ? "Last, after all MCQ sections" : `After “${x.name}”`}</option>)}
            </select>
          </label>
          <label className={s.field}><span>Reading time before each video answer (seconds)</span><input className={s.input} type="number" min={0} max={120} value={t.thinkSeconds} onChange={(e) => set({ thinkSeconds: Number(e.target.value) })} /></label>
        </div>
      </section>

      <section className={s.sec}>
        <h3 className={s.secTitle}><span>02</span>MCQ sections, in order · about {mins} minutes in all</h3>
        <div className={q.secTable}>
          <div className={q.secRowHead}><span>Section</span><span>Seconds per question</span><span>Questions asked</span><span /></div>
          {t.sections.map((x, i) => (
            <div key={x.key} className={q.secRow}>
              <input className={s.input} aria-label="Section name" value={x.name} onChange={(e) => setSec(i, { name: e.target.value })} />
              <input className={s.input} aria-label="Seconds per question" type="number" min={5} max={600} value={x.seconds} onChange={(e) => setSec(i, { seconds: Number(e.target.value) })} />
              <input className={s.input} aria-label="Questions asked" type="number" min={0} max={200} value={x.count} onChange={(e) => setSec(i, { count: Number(e.target.value) })} />
              <span className={q.rowBtns}>
                <button type="button" className={q.iconBtn} disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up"><Icon name="arrowUp" size={15} /></button>
                <button type="button" className={q.iconBtn} disabled={i === t.sections.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><Icon name="arrowDown" size={15} /></button>
                <button
                  type="button"
                  className={`${q.iconBtn} ${q.iconBad}`}
                  disabled={t.sections.length === 1}
                  aria-label="Remove section"
                  onClick={() => {
                    const n = inSection(x.key);
                    if (n && !confirm(`Remove “${x.name}” and its ${n} questions?`)) return;
                    set({ sections: t.sections.filter((_, j) => j !== i), videoAfterSection: Math.min(t.videoAfterSection, t.sections.length - 1) });
                  }}
                >
                  <Icon name="x" size={15} />
                </button>
              </span>
            </div>
          ))}
        </div>
        <button
          type="button"
          className={s.linkBtn}
          onClick={() => {
            const key = keyFrom("new section", t.sections.map((x) => x.key));
            set({ sections: [...t.sections, { key, name: "New section", seconds: 30, count: 10 }] });
          }}
        >
          <Icon name="plus" size={15} stroke={2.2} /> Add section
        </button>
        <p className={q.hint}>“Questions asked” is how many are drawn at random from the section for each chance. Add more questions than that for variety.</p>
      </section>

      <section className={s.sec}>
        <h3 className={s.secTitle}><span>03</span>Levels (one question set per chance)</h3>
        {t.levels.map((l, i) => (
          <div key={i} className={q.levelEdit}>
            <span className={q.qNo}>{i + 1}</span>
            <input className={s.input} aria-label={`Level ${i + 1} name`} value={l.name} onChange={(e) => set({ levels: t.levels.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
            <span className={s.dim}>{Object.values(l.mcq).reduce((n, x) => n + x.length, 0)} MCQ · {l.video.length} video</span>
            {t.levels.length > 1 && i === t.levels.length - 1 && (
              <button
                type="button"
                className={`${q.iconBtn} ${q.iconBad}`}
                aria-label="Remove level"
                onClick={() => {
                  const n = Object.values(l.mcq).reduce((a, x) => a + x.length, 0) + l.video.length;
                  if (n && !confirm(`Remove ${l.name} and its ${n} questions?`)) return;
                  set({ levels: t.levels.slice(0, -1), maxAttempts: Math.min(t.maxAttempts, t.levels.length - 1) });
                }}
              >
                <Icon name="x" size={15} />
              </button>
            )}
          </div>
        ))}
        {t.levels.length < 5 && (
          <button
            type="button"
            className={s.linkBtn}
            onClick={() => set({ levels: [...t.levels, { name: `Level ${t.levels.length + 1}`, mcq: Object.fromEntries(t.sections.map((x) => [x.key, []])), video: [] }] })}
          >
            <Icon name="plus" size={15} stroke={2.2} /> Add level
          </button>
        )}
      </section>

      <div className={q.saveBar}>
        <span className={s.dim}>{dirty ? "You have unsaved changes." : "All changes saved."}</span>
        <button className={s.btn} disabled={!dirty || busy} onClick={() => setT(clone(test))}>Undo changes</button>
        <button
          className={`${s.btn} ${s.pri}`}
          disabled={!dirty || busy}
          onClick={async () => {
            setBusy(true);
            await save(t, "Settings saved");
            setBusy(false);
          }}
        >
          {busy ? "Saving…" : "Save settings"}
        </button>
      </div>
    </div>
  );
}

/* ---------------- AI question maker ---------------- */

function AiMaker({ id, test, level, save, onDone }: {
  id: string; test: TestFile; level: number; save: (t: TestFile, msg?: string) => Promise<boolean>; onDone: () => void;
}) {
  const [mode, setMode] = useState<"import" | "generate">("import");
  const [kind, setKind] = useState<"mcq" | "video">("mcq");
  const [section, setSection] = useState("auto");
  const [count, setCount] = useState(10);
  const [text, setText] = useState("");
  const [instructions, setInstructions] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [run, setRun] = useState<{ job: string; started: number } | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [err, setErr] = useState("");
  const [result, setResult] = useState<{ items: (Suggested & { on: boolean })[]; summary: string; model: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [models, setModels] = useState<string[] | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/admin/tests/ai", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => live && setModels(j.models ?? []))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  // Ask the server how the AI job is going every 2 seconds.
  useEffect(() => {
    if (!run) return;
    let live = true;
    const tick = setInterval(async () => {
      if (!live) return;
      setElapsed(Math.round((Date.now() - run.started) / 1000));
      const res = await fetch(`/api/admin/tests/ai?job=${encodeURIComponent(run.job)}`, { cache: "no-store" }).catch(() => null);
      const j = res ? await res.json().catch(() => null) : null;
      if (!live || !j) return;
      if (j.status === "done") {
        setRun(null);
        setResult({ ...j.result, items: j.result.items.map((x: Suggested) => ({ ...x, on: !x.problem })) });
      } else if (j.status === "failed" || j.error) {
        setRun(null);
        setErr(j.error || "The AI could not finish.");
      }
    }, 2000);
    return () => {
      live = false;
      clearInterval(tick);
    };
  }, [run]);

  const start = async () => {
    setErr("");
    setResult(null);
    if (mode === "import" && !file && !text.trim()) return setErr("Upload a file or paste the questions first.");
    if (mode === "generate" && !file && !text.trim() && !instructions.trim()) return setErr("Upload a file, paste sample questions or describe what to ask.");
    const fd = new FormData();
    fd.set("test", id);
    fd.set("level", String(level));
    fd.set("section", kind === "video" ? "auto" : section);
    fd.set("kind", kind);
    fd.set("mode", mode);
    fd.set("count", String(count));
    fd.set("text", text);
    fd.set("instructions", instructions);
    if (file) fd.set("file", file);
    const res = await fetch("/api/admin/tests/ai", { method: "POST", body: fd });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return setErr(j.error || "Could not start the AI.");
    setElapsed(0);
    setRun({ job: j.job, started: Date.now() });
  };

  const picked = result?.items.filter((x) => x.on) ?? [];
  const add = async () => {
    if (!result) return;
    setAdding(true);
    const next = clone(test);
    const l = next.levels[level];
    for (const x of picked) {
      if (x.kind === "video") l.video.push({ q: x.q, cover: x.cover, seconds: x.seconds, expectedPoints: x.expectedPoints });
      else (l.mcq[x.section] ??= []).push({ q: x.q, options: x.options, answer: x.answer });
    }
    const ok = await save(next, `${picked.length} question${picked.length === 1 ? "" : "s"} added to ${l.name}`);
    setAdding(false);
    if (ok) {
      setResult(null);
      onDone();
    }
  };
  const setItem = (i: number, patch: Partial<Suggested & { on: boolean }>) =>
    setResult((r) => (r ? { ...r, items: r.items.map((x, j) => (j === i ? ({ ...x, ...patch } as typeof x) : x)) } : r));

  const secName = useMemo(() => Object.fromEntries(test.sections.map((x) => [x.key, x.name])), [test.sections]);

  return (
    <div className={q.ai}>
      <section className={s.sec}>
        <h3 className={s.secTitle}><span><Icon name="sparkle" size={14} /></span>Make questions for {test.levels[level].name}</h3>
        <p className={q.lead}>
          Upload a question paper, sample questions, a job description or notes. The AI either takes the questions out of it, or writes new ones like it. You check every question before it is added; nothing is added by itself.
        </p>

        <div className={q.grid2}>
          <div className={s.field}>
            <span>What should the AI do?</span>
            <div className={q.seg}>
              <button type="button" className={mode === "import" ? q.segOn : ""} onClick={() => setMode("import")}>Take the questions from my file</button>
              <button type="button" className={mode === "generate" ? q.segOn : ""} onClick={() => setMode("generate")}>Write new questions like these</button>
            </div>
          </div>
          <div className={s.field}>
            <span>Type of question</span>
            <div className={q.seg}>
              <button type="button" className={kind === "mcq" ? q.segOn : ""} onClick={() => setKind("mcq")}>Multiple choice</button>
              <button type="button" className={kind === "video" ? q.segOn : ""} onClick={() => setKind("video")}><Icon name="video" size={15} /> Video (spoken)</button>
            </div>
          </div>
        </div>

        <div className={q.grid2}>
          <div className={s.field}>
            <span>File <i className={s.optional}>(PDF, Word, Excel, CSV, text or a photo · up to 15 MB)</i></span>
            <label className={q.drop}>
              <input
                ref={fileInput}
                type="file"
                accept=".pdf,.docx,.xlsx,.csv,.txt,.md,.png,.jpg,.jpeg,.webp"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
              <b>{file ? file.name : "Choose a file"}</b>
              <span>{file ? `${Math.max(1, Math.round(file.size / 1024))} KB` : "or paste the text on the right"}</span>
            </label>
            {file && <button type="button" className={s.linkBtn} onClick={() => { setFile(null); if (fileInput.current) fileInput.current.value = ""; }}>Remove file</button>}
          </div>
          <label className={s.field}>
            <span>Or paste questions or notes</span>
            <textarea className={`${s.input} ${q.area}`} rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder={"1. What is 15% of 200?\na) 20  b) 25  c) 30  d) 35\nAnswer: c"} />
          </label>
        </div>

        <div className={q.grid3}>
          {kind === "mcq" && (
            <label className={s.field}>
              <span>Put the questions in</span>
              <select className={s.input} value={section} onChange={(e) => setSection(e.target.value)}>
                <option value="auto">The section each one fits (AI decides)</option>
                {test.sections.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}
              </select>
            </label>
          )}
          {mode === "generate" && (
            <label className={s.field}>
              <span>How many</span>
              <input className={s.input} type="number" min={1} max={kind === "video" ? 10 : 30} value={count} onChange={(e) => setCount(Math.max(1, Math.min(kind === "video" ? 10 : 30, Number(e.target.value) || 1)))} />
            </label>
          )}
          <label className={`${s.field} ${q.span2}`}>
            <span>Extra instructions <i className={s.optional}>(optional)</i></span>
            <input className={s.input} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="e.g. Focus on VLOOKUP and pivot tables; Indian company examples" />
          </label>
        </div>

        {err && <p className={s.err}>{err}</p>}
        <div className={q.runRow}>
          <button className={`${s.btn} ${s.pri}`} disabled={!!run} onClick={start}>{run ? <><span className={q.spin} /> AI is working…</> : <><Icon name="sparkle" size={16} /> Run the AI</>}</button>
          {run && <span className={s.dim}>{elapsed} s · large files can take a minute or two</span>}
        </div>
        {models && models.length > 0 && (
          <p className={q.hint}>
            Uses free AI models on OpenRouter: {models.map((m) => m.replace(/:free$/, "")).join(", then ")} (the next one is tried if one is busy).
          </p>
        )}
      </section>

      {result && (
        <section className={s.sec}>
          <h3 className={s.secTitle}><span><Icon name="check" size={14} stroke={2.4} /></span>Check the questions · {result.items.length} found</h3>
          {result.summary && <p className={q.lead}>{result.summary}</p>}
          <p className={q.hint}>Made by {result.model}. Untick anything you do not want, and check the answers: the AI can make mistakes.</p>
          {result.items.length === 0 && <p className={q.empty}>The AI found no questions.</p>}
          <ol className={q.qList}>
            {result.items.map((x, i) => (
              <li key={i} className={`${q.qItem} ${x.on ? "" : q.off}`}>
                <label className={q.pick}><input type="checkbox" checked={x.on} onChange={(e) => setItem(i, { on: e.target.checked })} aria-label="Add this question" /></label>
                <div className={q.qBody}>
                  {x.problem && <p className={q.problem}><Icon name="alert" size={15} /> {x.problem}</p>}
                  {x.note && <p className={q.note}>Note: {x.note}</p>}
                  <QText text={x.q} />
                  {x.kind === "mcq" ? (
                    <>
                      <ul className={q.opts}>
                        {x.options.map((o, k) => (
                          <li key={k} className={k === x.answer ? q.right : ""}>
                            <button type="button" className={q.optKeyBtn} title="Mark as the correct answer" onClick={() => setItem(i, { answer: k })}>{k === x.answer ? <Icon name="check" size={13} stroke={2.6} /> : LETTERS[k]}</button>
                            <span>{o}</span>
                          </li>
                        ))}
                      </ul>
                      <label className={q.inlineSel}>
                        <span>Section</span>
                        <select value={x.section} onChange={(e) => setItem(i, { section: e.target.value })}>
                          {test.sections.map((sx) => <option key={sx.key} value={sx.key}>{secName[sx.key]}</option>)}
                        </select>
                      </label>
                    </>
                  ) : (
                    <div className={q.twoCol}>
                      <div><b className={q.miniHead}>Shown to the candidate</b><ul className={q.bullets}>{x.cover.map((c, k) => <li key={k}>{c}</li>)}</ul></div>
                      <div><b className={q.miniHead}>AI checks for</b><ul className={q.bullets}>{x.expectedPoints.map((c, k) => <li key={k}>{c}</li>)}</ul></div>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ol>
          <div className={q.saveBar}>
            <span className={s.dim}>{picked.length} of {result.items.length} selected</span>
            <button className={s.btn} onClick={() => setResult(null)}>Discard</button>
            <button className={`${s.btn} ${s.pri}`} disabled={!picked.length || adding} onClick={add}>
              {adding ? "Adding…" : `Add ${picked.length} to ${test.levels[level].name}`}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
