"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import s from "./admin.module.css";
import BulkInvite from "./BulkInvite";
import TestPick, { type TestInfo } from "./TestPick";
import Usage from "./Usage";
import QuestionBank from "./QuestionBank";
import Aurora from "@/components/Aurora";
import Icon, { type IconName } from "@/components/Icon";

type Letter = "A" | "B" | "C" | "D";
type Crit = { grade: Letter; reason: string };
type Grades = {
  relevance: Crit; content: Crit; clarity: Crit; confidence: Crit; structure: Crit;
  summary: string; strengths: string[]; concerns: string[]; gradedBy?: string;
};
type Vid = {
  id: number; q: number; question: string; attemptId: number | null; tStart: number | null; tEnd: number | null;
  status: "uploaded" | "processing" | "graded" | "failed" | "needs_setup" | "skipped";
  error: string | null; durationSec: number | null; driveLink: string | null; driveError: string | null;
  transcript: string | null;
  metrics: { wordsPerMinute: number; fillerWords: number; longPauses: number; durationSec: number; words: number } | null;
  grades: Grades | null;
};
type Cand = {
  id: number; name: string; email: string; role: string; stage: StageKey; token: string; createdAt: string;
  test: { id: string; title: string; passPercent: number };
  hrNotes: string | null;
  mcq: { score: number; total: number; minutes: number | null; tabSwitches: number; submittedAt: string } | null;
  vids: Vid[]; attempts: Attempt[]; chances: number;
  critAvg: Record<string, Letter | null>; overall: Letter | null; driveFolder: string | null;
  invite: { sentAt: string | null; expiresAt: string | null; error: string | null };
  login: { count: number; last: string | null; deviceChanges: number };
  logins: Login[];
};
type Attempt = {
  id: number; n: number; level: string; status: "active" | "completed" | "left";
  startedAt: string; endedAt: string | null; steps: number; reached: number; mcqAnswered: number;
  score: number | null; total: number | null; tabSwitches: number; device: string | null;
  sections: { name: string; score: number; total: number }[] | null;
  recording: { mb: number; driveLink: string | null; driveError: string | null } | null;
};
type Login = {
  at: string; method: "otp" | "link";
  device: { type: "Phone" | "Tablet" | "Computer"; os: string; browser: string; model: string | null; label: string };
  ip: string | null; country: string | null; newDevice: boolean; duringChance: number | null;
};
type StageKey = "invited" | "r1" | "r2" | "processing" | "graded" | "short" | "rej" | "incomplete";
type Data = { candidates: Cand[]; tests: TestInfo[]; loginMode: "link" | "otp"; portal: string };
/** The candidate's personal invite link (it logs them in directly while link login is on). */
const inviteLink = (portal: string, token: string) => `${portal}t/${encodeURIComponent(token)}`;
type Health = { state: "ok" | "warn" | "bad"; reason?: string };
type Status = { drive: Health; speech: Health; mail: Health; ai: Health; provider: "openrouter" | "claude"; model: string; checkedAt: string };

/** Pipeline stages in order: short labels for badges, longer ones for the sidebar and page title. */
const STAGES: { key: StageKey; label: string; long: string }[] = [
  { key: "invited", label: "Test not sent", long: "Test not sent yet" },
  { key: "processing", label: "AI checking", long: "AI checking video" },
  { key: "graded", label: "Report ready", long: "AI report ready" },
  { key: "short", label: "Shortlisted", long: "Shortlisted" },
  { key: "rej", label: "Rejected", long: "Rejected" },
  { key: "incomplete", label: "Did not finish", long: "Did not finish" },
];
/** Stages from the old two-round flow, only on old records. */
const OLD_STAGES: { key: StageKey; label: string; long: string }[] = [
  { key: "r1", label: "Old: Round 1 done", long: "Old: Round 1 done" },
  { key: "r2", label: "Old: Round 2 open", long: "Old: Round 2 open" },
];
const CRIT: [keyof Grades, string][] = [
  ["relevance", "Relevance"], ["content", "Content"], ["clarity", "Clarity"], ["confidence", "Confidence"], ["structure", "Structure"],
];
const STAGE_ICON: Partial<Record<StageKey, IconName>> = {
  invited: "mail", processing: "wave", graded: "fileCheck", short: "star", rej: "xCircle", incomplete: "hourglass", r1: "file", r2: "file",
};
const stageLabel = (k: StageKey) => [...STAGES, ...OLD_STAGES].find((x) => x.key === k)?.label ?? k;
const clock = (sec: number | null) => (sec == null ? "–" : `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`);
const pct = (m: { score: number; total: number }) => Math.round((m.score / m.total) * 100);
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "–");
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "–";
const initials = (name: string) => name.replace(/\(.*?\)/g, "").trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");
const mailMsg = (j: { emailed?: boolean; emailError?: string }, ok: string) =>
  j.emailed ? ok : j.emailError ? `Email could not be sent: ${j.emailError}` : "";

const Grade = ({ g, size }: { g: Letter | null | undefined; size?: "lg" }) => (
  <span className={`${s.grade} ${g ? s[`g${g}`] : s.gNone} ${size === "lg" ? s.gradeLg : ""}`}>{g ?? "–"}</span>
);
const Badge = ({ stage }: { stage: StageKey }) => <span className={`${s.badge} ${s[`b_${stage}`]}`}>{stageLabel(stage)}</span>;
// eslint-disable-next-line @next/next/no-img-element -- small static logo, no optimisation needed
const Logo = ({ size = 40 }: { size?: number }) => <img src="/logo-256.png" alt="" width={size} height={size} className={s.logo} />;

export default function AdminApp({ company }: { company: string }) {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [filter, setFilterRaw] = useState<StageKey | "all">("all");
  const [view, setView] = useState<"candidates" | "usage" | "tests">("candidates");
  const [menu, setMenu] = useState(false); // phone and tablet: sidebar menu open
  /** Switches what the main area shows; on small screens also closes the menu and goes back to the top. */
  const go = (v: "candidates" | "usage" | "tests", f?: StageKey | "all") => {
    if (f) setFilterRaw(f);
    setView(v);
    setMenu(false);
    if (window.matchMedia("(max-width: 960px)").matches) window.scrollTo({ top: 0 });
  };
  const setFilter = (f: StageKey | "all") => go("candidates", f);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<number | null>(null);
  const [invite, setInvite] = useState(false);
  const [toast, setToast] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/candidates", { cache: "no-store" });
    if (res.status === 401) return setAuthed(false);
    setAuthed(true);
    setData(await res.json());
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load
    load();
  }, [load]);

  useEffect(() => {
    if (!authed) return;
    fetch("/api/admin/status").then((r) => r.json()).then(setStatus).catch(() => {});
  }, [authed]);

  // Refresh while the AI is working on any video.
  const busy = data?.candidates.some((c) => c.vids.some((v) => v.status === "processing" || v.status === "uploaded"));
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [busy, load]);

  // Keep the page behind an open drawer or dialog from scrolling (matters on phones).
  useEffect(() => {
    if (sel == null && !invite) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [sel, invite]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (data?.candidates ?? []).filter(
      (c) => (filter === "all" || c.stage === filter) && `${c.name} ${c.role} ${c.email}`.toLowerCase().includes(term),
    );
  }, [data, filter, q]);
  const cur = data?.candidates.find((c) => c.id === sel) ?? null;
  const count = (k: StageKey) => data?.candidates.filter((c) => c.stage === k).length ?? 0;

  if (authed === false) return <Login company={company} onDone={load} />;
  if (!data) {
    return (
      <div className={s.app}>
        <aside className={s.side} />
        <main className={s.main} aria-label="Loading">
          <div className="skel" style={{ height: 44, width: 280, marginBottom: 24 }} />
          <div className={s.kpis}>{[0, 1, 2, 3, 4].map((k) => <div key={k} className="skel" style={{ height: 92 }} />)}</div>
          <div className="skel" style={{ height: 320 }} />
        </main>
      </div>
    );
  }

  const sysList = status
    ? ([
        ["Google Drive", status.drive],
        ["Gmail", status.mail],
        ["Speech-to-text", status.speech],
        [status.provider === "openrouter" ? "AI grading · OpenRouter" : "AI grading · Claude", status.ai],
      ] as [string, Health][])
    : [];
  const problems = sysList.filter(([, h]) => h.state !== "ok");
  const issues = problems.length;

  return (
    <div className={s.app}>
      <aside className={s.side}>
        <div className={s.brand}>
          <Logo />
          <div>
            <div className={s.brandName}>{company}</div>
            <div className={s.brandSub}>Hiring dashboard</div>
          </div>
          <button className={s.menuBtn} onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-controls="admin-menu">
            {issues > 0 && <i className={s.menuDot} aria-label={`${issues} system problem${issues === 1 ? "" : "s"}`} />}
            <Icon name={menu ? "x" : "menu"} size={16} /> {menu ? "Close" : "Menu"}
          </button>
        </div>

        <div id="admin-menu" className={`${s.sideBody} ${menu ? s.sideOpen : ""}`}>
        <nav className={s.nav} aria-label="Filter by stage">
          <div className={s.navHead}>Pipeline</div>
          <button className={`${s.navItem} ${view === "candidates" && filter === "all" ? s.navOn : ""}`} onClick={() => setFilter("all")}>
            <span><Icon name="users" size={17} className={s.navIcon} />All candidates</span><b>{data.candidates.length}</b>
          </button>
          {[...STAGES, ...OLD_STAGES.filter((o) => count(o.key) > 0)].map((st) => (
            <button key={st.key} className={`${s.navItem} ${view === "candidates" && filter === st.key ? s.navOn : ""}`} onClick={() => setFilter(st.key)}>
              <span><Icon name={STAGE_ICON[st.key] ?? "file"} size={17} className={s.navIcon} />{st.long}</span>
              <b className={st.key === "graded" && count("graded") > 0 ? s.attn : ""}>{count(st.key)}</b>
            </button>
          ))}
        </nav>

        <nav className={s.nav} aria-label="Tests">
          <div className={s.navHead}>Tests</div>
          <button className={`${s.navItem} ${view === "tests" ? s.navOn : ""}`} onClick={() => { go("tests"); setSel(null); }}>
            <span><Icon name="layers" size={17} className={s.navIcon} />Question bank</span>
          </button>
        </nav>

        <nav className={s.nav} aria-label="Reports">
          <div className={s.navHead}>Reports</div>
          <button className={`${s.navItem} ${view === "usage" ? s.navOn : ""}`} onClick={() => { go("usage"); setSel(null); }}>
            <span><Icon name="chart" size={17} className={s.navIcon} />Usage of services</span>
          </button>
        </nav>

        {status && (
          <div className={s.sys}>
            <div className={s.navHead}>System {issues > 0 && <span className={s.sysWarn}>{issues} to fix</span>}</div>
            {sysList.map(([label, h]) => <SysRow key={label} h={h} label={label} />)}
            {status.provider === "openrouter" && <p className={s.sysNote}>Testing model: {status.model}</p>}
            <p className={s.sysNote}>
              {refreshing ? "Checking…" : `Checked ${new Date(status.checkedAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })} · press Refresh to check again`}
            </p>
          </div>
        )}

        <button className={s.logout} onClick={async () => { await fetch("/api/admin/login", { method: "DELETE" }); setAuthed(false); }}>
          <Icon name="logout" size={16} /> Log out
        </button>
        </div>
      </aside>

      <main className={s.main}>
        <SysAlert problems={problems} />
        {view === "tests" ? (
          <QuestionBank onToast={(m) => { setToast(m); }} />
        ) : view === "usage" ? (
          <>
            <header className={s.head}>
              <div>
                <p className={s.eyebrow}>Reports</p>
                <h1 className={s.title}>Usage of services</h1>
              </div>
            </header>
            <Usage />
          </>
        ) : (
          <>
        <header className={s.head}>
          <div>
            <p className={s.eyebrow}>Interviews</p>
            <h1 className={s.title}>{filter === "all" ? "All candidates" : STAGES.find((x) => x.key === filter)!.long}</h1>
          </div>
          <div className={s.headActions}>
            <input className={s.search} type="search" placeholder="Search name, role or email" aria-label="Search candidates" value={q} onChange={(e) => setQ(e.target.value)} />
            <button
              className={`${s.btn} ${s.refresh} ${refreshing ? s.spinning : ""}`}
              title="Reload candidates and system status"
              disabled={refreshing}
              onClick={async () => {
                setRefreshing(true);
                await Promise.all([
                  load(),
                  fetch("/api/admin/status").then((r) => r.json()).then(setStatus).catch(() => {}),
                  new Promise((r) => setTimeout(r, 400)), // keep the spin visible for a moment
                ]);
                setRefreshing(false);
              }}
            >
              <Icon name="refresh" size={16} stroke={2} />
              {refreshing ? "Refreshing…" : "Refresh"}
            </button>
            <button className={`${s.btn} ${s.pri}`} onClick={() => setInvite(true)}><Icon name="plus" size={16} stroke={2.2} /> Invite candidates</button>
          </div>
        </header>

        <section className={s.kpis}>
          <Kpi i={0} icon="users" label="Total candidates" value={data.candidates.length} on={filter === "all"} onClick={() => setFilter("all")} />
          <Kpi i={1} icon="mail" label="Test not sent yet" value={count("invited")} on={filter === "invited"} onClick={() => setFilter("invited")} />
          <Kpi i={2} icon="fileCheck" label="AI reports ready" value={count("graded")} tone={count("graded") ? "attn" : undefined} on={filter === "graded"} onClick={() => setFilter("graded")} />
          <Kpi i={3} icon="hourglass" label="Did not finish" value={count("incomplete")} on={filter === "incomplete"} onClick={() => setFilter("incomplete")} />
          <Kpi i={4} icon="star" label="Shortlisted" value={count("short")} on={filter === "short"} onClick={() => setFilter("short")} />
        </section>

        <section className={s.tableCard}>
          {rows.length === 0 ? (
            <div className={s.empty}>
              <p className={s.emptyTitle}>{data.candidates.length ? "No candidates here" : "No candidates yet"}</p>
              <p>{data.candidates.length ? "Pick another stage or clear the search." : "Invite your first candidate. They get an email with the portal link."}</p>
              {!data.candidates.length && <button className={`${s.btn} ${s.pri}`} onClick={() => setInvite(true)}>+ Invite candidate</button>}
            </div>
          ) : (
            <table className={s.table}>
              <thead>
                <tr>
                  <th>Candidate</th>
                  <th className={s.hideMd}>Role</th>
                  <th>Stage</th>
                  <th>MCQ score</th>
                  <th>Video</th>
                  <th className={s.hideMd}>Invited</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c, ri) => {
                  const p = c.mcq ? pct(c.mcq) : null;
                  return (
                    <tr key={c.id} className={`${c.id === sel ? s.rowOn : ""} ${s.rowIn}`} style={{ "--i": Math.min(ri, 12) } as React.CSSProperties} onClick={() => setSel(c.id)}>
                      <td>
                        <button className={s.person} onClick={(e) => { e.stopPropagation(); setSel(c.id); }}>
                          <span className={s.avatar}>{initials(c.name)}</span>
                          <span className={s.pwho}>
                            <span className={s.pname}>{c.name}</span>
                            <span className={s.pmail}>{c.email}</span>
                          </span>
                        </button>
                      </td>
                      <td className={`${s.hideMd} ${s.cRole}`}>{c.role}{c.test.title !== c.role && <span className={s.testName}>{c.test.title}</span>}</td>
                      <td className={s.cStage}><Badge stage={c.stage} /></td>
                      <td className={s.cMcq} data-label="MCQ">
                        {p == null ? <span className={s.dim}>—</span> : (
                          <span className={s.score}>
                            <span className={p >= c.test.passPercent ? s.pass : s.fail}>{p}%</span>
                            <span className={s.meter}><i style={{ width: `${p}%` }} className={p >= c.test.passPercent ? s.mPass : s.mFail} /></span>
                          </span>
                        )}
                      </td>
                      <td className={s.cVid} data-label="Video"><Grade g={c.overall} /></td>
                      <td className={`${s.hideMd} ${s.dim} ${s.cDate}`}>{day(c.createdAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
        <p className={s.foot}>
          {data.loginMode === "link" ? (
            <>Testing mode: each invite email has a personal link that opens the test directly (copy it from a candidate&apos;s details). On <span className={s.mono}>{data.portal}</span> the login code is the test code, and no login email is sent.</>
          ) : (
            <>Candidates log in at <span className={s.mono}>{data.portal}</span> with their email and a one-time code.</>
          )}
        </p>
          </>
        )}
      </main>

      {cur && (
        <Drawer
          key={cur.id}
          c={cur}
          passPercent={cur.test.passPercent}
          link={data.loginMode === "link" ? inviteLink(data.portal, cur.token) : null}
          onClose={() => setSel(null)}
          onChange={load}
          onDeleted={(msg) => { setSel(null); setToast(msg); load(); }}
        />
      )}
      {invite && <Invite tests={data.tests} portal={data.portal} linkMode={data.loginMode === "link"} onClose={() => setInvite(false)} onCreated={async (id) => { await load(); setSel(id); }} onBulkSent={load} />}
      {toast && <div key={toast} className={s.toast} role="status"><Icon name="checkCircle" size={18} /> {toast}</div>}
    </div>
  );
}

function SysRow({ h, label }: { h: Health; label: string }) {
  return (
    <div className={s.sysRow} title={h.reason}>
      <i className={h.state === "ok" ? s.dotOk : h.state === "warn" ? s.dotWarn : s.dotBad} />
      <span>{label}</span>
      {h.reason && <em className={h.state === "warn" ? s.emWarn : ""}>{h.reason}</em>}
    </div>
  );
}

/** Red (or amber) bar at the top of the page when a service is not working. */
function SysAlert({ problems }: { problems: [string, Health][] }) {
  if (!problems.length) return null;
  const hard = problems.some(([, h]) => h.state === "bad");
  return (
    <div className={`${s.alert} ${hard ? s.alertBad : s.alertWarn}`} role="alert">
      <b>{hard ? "Something is not working" : "Needs attention"}</b>
      <ul>
        {problems.map(([label, h]) => <li key={label}><strong>{label}:</strong> {h.reason}</li>)}
      </ul>
    </div>
  );
}

function Kpi({ label, value, tone, on, onClick, icon, i }: {
  label: string; value: number; tone?: "attn" | "good"; on: boolean; onClick: () => void; icon: IconName; i: number;
}) {
  const shown = useCountUp(value);
  return (
    <button className={`${s.kpi} ${tone ? s[`kpi_${tone}`] : ""} ${on ? s.kpiOn : ""} rise`} style={{ "--i": i } as React.CSSProperties} onClick={onClick} aria-pressed={on}>
      <span className={s.kpiTop}>
        <span className={s.kpiVal}>{shown}</span>
        <span className={s.kpiIcon}><Icon name={icon} size={17} /></span>
      </span>
      <span className={s.kpiLabel}>{label}</span>
    </button>
  );
}

/** Counts up to a number (once on load, then to each new value). */
function useCountUp(target: number) {
  const [n, setN] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    const ms = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 700;
    let raf = 0;
    const tick = (t: number) => {
      const k = ms ? Math.min(1, (t - start) / ms) : 1;
      const v = Math.round(a + (target - a) * (1 - Math.pow(1 - k, 3)));
      setN(v);
      if (k < 1) raf = requestAnimationFrame(tick);
      else from.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return n;
}

function Login({ company, onDone }: { company: string; onDone: () => void }) {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  return (
    <main className={s.loginWrap}>
      <Aurora tone="dark" />
      <form className={`${s.loginCard} pop`} onSubmit={async (e) => {
        e.preventDefault();
        setErr("");
        const res = await fetch("/api/admin/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: pw }) });
        if (res.ok) onDone();
        else setErr((await res.json().catch(() => ({}))).error || "Login failed");
      }}>
        <Logo size={64} />
        <p className={s.eyebrow}>{company}</p>
        <h1 className={s.title}>Hiring dashboard</h1>
        <p className={s.loginLead}>Sign in to see candidates, reports and the question bank.</p>
        <label className={s.field}><span>Password</span><input className={s.input} type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus /></label>
        <button className={`${s.btn} ${s.pri} ${s.wide}`} type="submit">Sign in <Icon name="arrowRight" size={16} /></button>
        {err && <p className={s.err}><Icon name="alert" size={16} /> {err}</p>}
      </form>
    </main>
  );
}

function Invite({ tests, portal, linkMode, onClose, onCreated, onBulkSent }: {
  tests: TestInfo[]; portal: string; linkMode: boolean; onClose: () => void; onCreated: (id: number) => void; onBulkSent: () => void;
}) {
  const [tab, setTab] = useState<"one" | "file">("one");
  const [f, setF] = useState({ name: "", email: "", role: "", test: "" });
  const picked = tests.find((t) => t.id === f.test);
  const [done, setDone] = useState<{ emailed: boolean; emailError?: string; token: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  return (
    <div className={s.modalBg} onClick={onClose}>
      <div className={`${s.modal} ${tab === "file" ? s.modalWide : ""}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-labelledby="inviteTitle">
        <p className={s.eyebrow}>New candidates</p>
        <h2 id="inviteTitle" className={s.modalTitle}>Invite candidates</h2>
        {!done && (
          <div className={s.tabs} role="tablist">
            <button role="tab" aria-selected={tab === "one"} className={tab === "one" ? s.tabOn : ""} onClick={() => setTab("one")}>One candidate</button>
            <button role="tab" aria-selected={tab === "file"} className={tab === "file" ? s.tabOn : ""} onClick={() => setTab("file")}>Upload Excel / CSV</button>
          </div>
        )}
        {tab === "file" ? (
          <BulkInvite tests={tests} onClose={onClose} onSent={onBulkSent} />
        ) : !done ? (
          <form onSubmit={async (e) => {
            e.preventDefault();
            setErr("");
            setBusy(true);
            const res = await fetch("/api/admin/candidates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) });
            const j = await res.json();
            setBusy(false);
            if (!res.ok) return setErr(j.error || "Could not create");
            setDone({ emailed: j.emailed, emailError: j.emailError, token: j.token });
            onCreated(j.id);
          }}>
            <p className={s.help}>
              {linkMode
                ? "They get an email with their personal link. One click opens the test, no code needed."
                : "They get an email with the portal link, then log in with this email and a one-time code."}
            </p>
            <label className={s.field}><span>Full name</span><input className={s.input} required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></label>
            <label className={s.field}><span>Email</span><input className={s.input} type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
            <TestPick tests={tests} value={f.test} onChange={(test) => setF({ ...f, test })} />
            <label className={s.field}>
              <span>Role shown to the candidate <i className={s.optional}>(optional)</i></span>
              <input className={s.input} placeholder={picked ? picked.role || picked.title : "Same as the test"} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} />
            </label>
            {err && <p className={s.err}>{err}</p>}
            <div className={s.modalActions}>
              <button className={s.btn} type="button" onClick={onClose}>Cancel</button>
              <button className={`${s.btn} ${s.pri}`} type="submit" disabled={busy}>{busy ? "Sending…" : "Create and email invite"}</button>
            </div>
          </form>
        ) : (
          <>
            {done.emailed ? (
              <div className={`${s.notice} ${s.noticeOk}`}>Invite emailed to <b>{f.name}</b> ({f.email}).</div>
            ) : (
              <div className={`${s.notice} ${s.noticeBad}`}>Candidate saved, but the email could not be sent: {done.emailError}</div>
            )}
            {linkMode ? (
              <p className={s.help}>{done.emailed ? "Their personal link (it opens the test directly, keep it private):" : "Send them this personal link yourself. It opens the test directly:"}</p>
            ) : (
              <p className={s.help}>{done.emailed ? "They log in on the portal with" : "Send them this portal address yourself. They log in with"} <b>{f.email}</b>.</p>
            )}
            <div className={s.linkBox}>{linkMode ? inviteLink(portal, done.token) : portal}</div>
            <div className={s.modalActions}>
              <button className={s.btn} type="button" onClick={async () => { try { await navigator.clipboard.writeText(linkMode ? inviteLink(portal, done.token) : portal); setCopied(true); } catch {} }}>{copied ? "Copied" : linkMode ? "Copy invite link" : "Copy portal link"}</button>
              <button className={`${s.btn} ${s.pri}`} type="button" onClick={onClose}>Done</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Drawer({ c, passPercent, link, onClose, onChange, onDeleted }: {
  c: Cand; passPercent: number; link: string | null; onClose: () => void; onChange: () => void; onDeleted: (msg: string) => void;
}) {
  const [linkCopied, setLinkCopied] = useState(false);
  const [open, setOpen] = useState<number | null>(c.vids.find((v) => v.status !== "skipped")?.id ?? null);
  const [notes, setNotes] = useState(c.hrNotes ?? "");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (confirmDel) setConfirmDel(false);
      else onClose();
    };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose, confirmDel]);

  const act = async (action: string, extra: object = {}) => {
    setMsg("");
    setBusy(true);
    const res = await fetch(`/api/admin/candidates/${c.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...extra }) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) setMsg(j.error || "Failed");
    else if (action === "notes") setMsg("Notes saved.");
    else if (action === "resend") setMsg(mailMsg(j, "Invite emailed again (valid for 7 more days)."));
    onChange();
  };
  const retry = async (id: number) => {
    await fetch(`/api/admin/answers/${id}/retry`, { method: "POST" });
    onChange();
  };
  const del = async () => {
    setBusy(true);
    const res = await fetch(`/api/admin/candidates/${c.id}`, { method: "DELETE" });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setConfirmDel(false);
      return setMsg(j.error || "Could not delete");
    }
    onDeleted(`${c.name} deleted.${j.driveTrashed ? " Their Drive folder is in the Drive trash." : ""}`);
  };

  const p = c.mcq ? pct(c.mcq) : 0;
  const pass = p >= passPercent;

  return (
    <div className={s.drawerBg} onClick={onClose}>
      <aside className={s.drawer} onClick={(e) => e.stopPropagation()} aria-label={`${c.name} report`}>
        <header className={s.dHead}>
          <span className={`${s.avatar} ${s.avatarLg}`}>{initials(c.name)}</span>
          <div className={s.dWho}>
            <h2 className={s.dName}>{c.name}</h2>
            <p className={s.dMeta}><span>{c.role}</span><span className={s.dSep}> · </span><span>{c.email}</span></p>
            <div className={s.dTags}>
              <Badge stage={c.stage} />
              {c.login.deviceChanges > 0 && <span className={`${s.badge} ${s.b_warn}`}>{c.login.deviceChanges + 1} devices used</span>}
              {c.logins.some((l) => l.duringChance) && <span className={`${s.badge} ${s.b_warn}`}>Logged in during the test</span>}
            </div>
          </div>
          {c.overall && <div className={s.dOverall}><Grade g={c.overall} size="lg" /><span>Overall</span></div>}
          <button className={s.close} onClick={onClose} aria-label="Close"><Icon name="x" size={18} /></button>
        </header>

        <div className={s.dBody}>
          <NextStep c={c} busy={busy} act={act} />
          {msg && <p className={s.msg}>{msg}</p>}

          <section className={s.sec}>
            <h3 className={s.secTitle}><span>01</span>Test chances · {c.attempts.length} of {c.chances} used</h3>
            {c.attempts.length === 0 ? <p className={s.none}>Not started yet.</p> : (
              <ul className={s.tries}>
                {c.attempts.map((a) => (
                  <li key={a.id} className={s.try}>
                    <div className={s.tryHead}>
                      <b>Chance {a.n}</b>
                      <span className={s.dim}>{a.level}</span>
                      <span className={`${s.badge} ${a.status === "completed" ? s.b_short : a.status === "left" ? s.b_rej : s.b_processing}`}>
                        {a.status === "completed" ? "Sent" : a.status === "left" ? "Left early" : "In progress"}
                      </span>
                    </div>
                    <p className={s.tryText}>
                      {when(a.startedAt)}
                      {a.status === "completed" && a.total != null && <> · {a.score}/{a.total} MCQ correct</>}
                      {a.status !== "completed" && (a.reached ? <> · answered {a.reached} of {a.steps} questions</> : <> · left before answering a question</>)}
                      {a.tabSwitches > 0 && <> · <span className={s.fail}>left the page {a.tabSwitches}×</span></>}
                    </p>
                    {a.sections && a.sections.length > 1 && (
                      <ul className={s.secScores}>
                        {a.sections.map((x, i) => {
                          const sp = x.total ? Math.round((x.score / x.total) * 100) : 0;
                          return (
                            <li key={i}>
                              <span>{x.name}</span>
                              <span className={s.meter}><i style={{ width: `${sp}%` }} className={sp >= passPercent ? s.mPass : s.mFail} /></span>
                              <b className={sp >= passPercent ? s.pass : s.fail}>{x.score}/{x.total}</b>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    {a.device && <p className={s.tryText}>On {a.device}</p>}
                    {a.recording && (
                      <p className={s.tryText}>
                        Video answers {a.recording.mb} MB ·{" "}
                        <a href={`/api/admin/attempts/${a.id}/video`} target="_blank" rel="noreferrer">Watch</a>
                        {a.recording.driveLink && <> · <a href={a.recording.driveLink} target="_blank" rel="noreferrer">Google Drive ↗</a></>}
                        {a.recording.driveError && <> · <span className={s.err}>Drive upload failed</span></>}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={s.sec}>
            <h3 className={s.secTitle}><span>02</span>MCQ test</h3>
            {c.mcq ? (
              <>
                <div className={s.stats}>
                  <Stat v={`${c.mcq.score}/${c.mcq.total}`} l="Correct" />
                  <Stat v={`${p}%`} l={`${pass ? "Above" : "Below"} ${passPercent}% cut-off`} tone={pass ? "good" : "bad"} />
                  <Stat v={c.mcq.minutes != null ? `${c.mcq.minutes} min` : "–"} l="Whole test took" />
                  <Stat v={String(c.mcq.tabSwitches)} l="Left the page" tone={c.mcq.tabSwitches ? "bad" : undefined} />
                </div>
                <div className={s.cut}><i style={{ width: `${p}%` }} className={pass ? s.mPass : s.mFail} /><em style={{ left: `${passPercent}%` }} /></div>
              </>
            ) : <p className={s.none}>No test sent yet.</p>}
          </section>

          <section className={s.sec}>
            <h3 className={s.secTitle}><span>03</span>Video answers</h3>
            {c.vids.length === 0 ? (
              <p className={s.none}>{c.mcq ? "This test had no video question." : "No test sent yet."}</p>
            ) : (
              <>
                {c.vids.map((v) => (
                  <div key={v.id} className={s.vid}>
                    <button className={s.vidHead} onClick={() => setOpen(open === v.id ? null : v.id)} aria-expanded={open === v.id} disabled={v.status === "skipped"}>
                      <span className={s.vidQ}><b>V{v.q + 1}</b> {v.question}</span>
                      <span className={s.vidGrades}>{CRIT.map(([k]) => <Grade key={k} g={v.grades ? (v.grades[k] as Crit).grade : null} />)}</span>
                    </button>
                    {v.status !== "graded" && <p className={v.status === "failed" || v.status === "needs_setup" ? s.err : s.none}>{statusText(v)}</p>}
                    {open === v.id && v.status !== "skipped" && <Detail v={v} onRetry={() => retry(v.id)} />}
                  </div>
                ))}
                {c.driveFolder && <p className={s.small}><a href={c.driveFolder} target="_blank" rel="noreferrer">Open candidate folder in Google Drive ↗</a></p>}
              </>
            )}
          </section>

          <section className={s.sec}>
            <h3 className={s.secTitle}><span>04</span>Activity</h3>
            <dl className={s.facts}>
              <dt>Invited</dt><dd>{when(c.createdAt)}</dd>
              <dt>Invite email</dt><dd>{c.invite.error ? <span className={s.err}>Not sent: {c.invite.error}</span> : c.invite.sentAt ? `Sent ${when(c.invite.sentAt)}` : "Not sent"}</dd>
              {c.stage === "invited" && c.invite.expiresAt && <><dt>Invite valid till</dt><dd>{when(c.invite.expiresAt)}</dd></>}
              {link && (
                <>
                  <dt>Invite link</dt>
                  <dd>
                    <button className={s.linkBtn} onClick={async () => { try { await navigator.clipboard.writeText(link); setLinkCopied(true); } catch {} }}>{linkCopied ? "Copied" : "Copy link"}</button>
                    {" · "}<a href={link} target="_blank" rel="noreferrer">Open ↗</a>
                  </dd>
                </>
              )}
              <dt>Logins</dt><dd>{c.login.count}{c.login.last ? ` · last ${when(c.login.last)}` : ""}</dd>
              {c.login.deviceChanges > 0 && <><dt>Devices</dt><dd className={s.err}>Logged in from {c.login.deviceChanges + 1} different devices or browsers</dd></>}
            </dl>
            <LoginHistory logins={c.logins} />
          </section>

          <section className={s.sec}>
            <h3 className={s.secTitle}><span>05</span>HR notes</h3>
            <textarea className={`${s.input} ${s.notes}`} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Your own notes about this candidate (only HR sees these)" />
            <button className={s.btn} onClick={() => act("notes", { notes })} disabled={busy || notes === (c.hrNotes ?? "")}>Save notes</button>
          </section>

          <section className={`${s.sec} ${s.danger}`}>
            <div>
              <b>Delete candidate</b>
              <p className={s.none}>Removes their answers, videos and AI report from the portal.</p>
            </div>
            <button className={`${s.btn} ${s.dangerBtn}`} onClick={() => setConfirmDel(true)}>Delete…</button>
          </section>
        </div>
      </aside>

      {confirmDel && (
        <div className={s.modalBg} onClick={(e) => { e.stopPropagation(); setConfirmDel(false); }}>
          <div className={s.modal} role="alertdialog" aria-labelledby="delTitle" onClick={(e) => e.stopPropagation()}>
            <p className={`${s.eyebrow} ${s.fail}`}>Delete candidate</p>
            <h2 id="delTitle" className={s.modalTitle}>Delete {c.name}?</h2>
            <ul className={s.delList}>
              <li>Their test answers, video answers, transcripts and AI report are removed from the portal.</li>
              <li>Their login stops working.</li>
              <li>{c.driveFolder ? "Their Google Drive folder is moved to the Drive trash (you can restore it from Drive for 30 days)." : "Nothing of theirs is stored in Google Drive."}</li>
            </ul>
            <p className={s.help}><b>This cannot be undone in the portal.</b></p>
            <div className={s.modalActions}>
              <button className={s.btn} onClick={() => setConfirmDel(false)} autoFocus>Cancel</button>
              <button className={`${s.btn} ${s.dangerSolid}`} onClick={del} disabled={busy}>{busy ? "Deleting…" : "Delete candidate"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** The one decision or status HR needs first for this candidate. */
function NextStep({ c, busy, act }: {
  c: Cand; busy: boolean; act: (a: string) => void;
}) {
  const box = (tone: string, title: string, text: string, buttons?: React.ReactNode) => (
    <div className={`${s.next} ${s[`next_${tone}`]}`}>
      <div>
        <p className={s.nextLabel}>Next step</p>
        <p className={s.nextTitle}>{title}</p>
        <p className={s.nextText}>{text}</p>
      </div>
      {buttons && <div className={s.nextBtns}>{buttons}</div>}
    </div>
  );
  const reject = <button className={`${s.btn} ${s.ghostBad}`} disabled={busy} onClick={() => act("reject")}>Reject</button>;
  switch (c.stage) {
    case "invited": {
      const used = c.attempts.length;
      const live = c.attempts.some((a) => a.status === "active");
      const text = live
        ? "The candidate is taking the test right now."
        : used
          ? `${used} of ${c.chances} chances used without sending. ${c.chances - used} left.`
          : c.login.count
            ? "The candidate has logged in but not started the test."
            : "The candidate has not logged in yet.";
      return box("wait", live ? "Test in progress" : "Waiting for the test", text,
        <><button className={s.btn} disabled={busy} onClick={() => act("resend")}>Resend invite email</button>{reject}</>);
    }
    case "incomplete":
      return box("closed", "Did not finish", `All ${c.chances} chances were used without sending the test. Any partial recordings are listed below.`, reject);
    case "r1":
    case "r2":
      return box("wait", "Old two-round record", "This candidate was invited before the rapid-fire test. Reject or keep for reference.", reject);
    case "processing":
      return box("wait", "AI is checking the video", "The report appears here in a minute or two.", reject);
    case "graded":
      return box("go", "AI report is ready", "Watch the video and read the grades below, then decide.",
        <><button className={`${s.btn} ${s.pri}`} disabled={busy} onClick={() => act("shortlist")}>Shortlist</button>{reject}</>);
    case "short":
      return box("done", "Shortlisted", "This candidate is on your shortlist.", <button className={s.btn} disabled={busy} onClick={() => act("reopen")}>Move back</button>);
    case "rej":
      return box("closed", "Rejected", "This application is closed. The candidate cannot continue.", <button className={s.btn} disabled={busy} onClick={() => act("reopen")}>Move back</button>);
  }
}

function Stat({ v, l, tone }: { v: string; l: string; tone?: "good" | "bad" }) {
  return (
    <div className={s.stat}>
      <span className={`${s.statV} ${tone === "good" ? s.pass : tone === "bad" ? s.fail : ""}`}>{v}</span>
      <span className={s.statL}>{l}</span>
    </div>
  );
}

function statusText(v: Vid) {
  if (v.status === "processing" || v.status === "uploaded") return "AI is checking this video…";
  if (v.status === "needs_setup") return v.error || "Setup needed";
  if (v.status === "failed") return `Failed: ${v.error ?? "unknown error"}`;
  if (v.status === "skipped") return "Not answered: the candidate skipped this question.";
  return "";
}

/**
 * Plays the part of the continuous test recording where this video question was answered.
 * Browser recordings often have no length stored, so the player first reads to the end once,
 * then jumps to the answer.
 */
function ClipPlayer({ v }: { v: Vid }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const start = v.tStart ?? 0;
  const go = (t: number) => {
    const el = ref.current;
    if (!el) return;
    el.currentTime = t;
    el.play().catch(() => {});
  };
  const onMeta = () => {
    const el = ref.current;
    if (!el) return;
    if (el.duration === Infinity || Number.isNaN(el.duration)) {
      const fix = () => {
        el.removeEventListener("timeupdate", fix);
        el.currentTime = start;
        setReady(true);
      };
      el.addEventListener("timeupdate", fix);
      el.currentTime = 1e7;
    } else {
      el.currentTime = start;
      setReady(true);
    }
  };
  if (!v.attemptId) return null;
  return (
    <>
      <video ref={ref} src={`/api/admin/attempts/${v.attemptId}/video`} controls playsInline preload="metadata" onLoadedMetadata={onMeta} />
      <p className={s.small}>
        Answer at <b>{clock(v.tStart)}–{clock(v.tEnd)}</b> of the full test recording ·{" "}
        <button className={s.linkBtn} onClick={() => go(start)} disabled={!ready}>Play from the answer</button>
      </p>
    </>
  );
}

function Detail({ v, onRetry }: { v: Vid; onRetry: () => void }) {
  const g = v.grades;
  return (
    <div className={s.detail}>
      <ClipPlayer v={v} />
      <div className={s.small}>
        {v.driveLink ? <a href={v.driveLink} target="_blank" rel="noreferrer">Open in Google Drive ↗</a> : <span className={s.dim}>{v.driveError ? `Drive upload failed: ${v.driveError}` : "Not in Drive yet."}</span>}
        {(v.status === "failed" || v.status === "needs_setup" || v.driveError) && <> · <button className={s.linkBtn} onClick={onRetry}>Run again</button></>}
      </div>
      {v.metrics && (
        <div className={s.chips}>
          <span>{v.durationSec ? `${Math.round(v.durationSec)} s` : "–"}</span>
          <span>{v.metrics.words} words</span>
          <span>{v.metrics.wordsPerMinute} words/min</span>
          <span>{v.metrics.fillerWords} filler words</span>
          <span>{v.metrics.longPauses} long pauses</span>
        </div>
      )}
      {g && (
        <>
          <p className={s.summary}>{g.summary}</p>
          <ul className={s.reasons}>
            {CRIT.map(([k, l]) => {
              const cr = g[k] as Crit;
              return <li key={k}><Grade g={cr.grade} /><span><b>{l}</b> {cr.reason}</span></li>;
            })}
          </ul>
          {g.strengths.length > 0 && <p className={s.small}><b className={s.pass}>Strengths</b> · {g.strengths.join(" · ")}</p>}
          {g.concerns.length > 0 && <p className={s.small}><b className={s.fail}>Concerns</b> · {g.concerns.join(" · ")}</p>}
          {g.gradedBy && <p className={s.dimSmall}>Graded by {g.gradedBy}</p>}
        </>
      )}
      {v.transcript != null && (
        <details className={s.transcript}>
          <summary>Transcript</summary>
          <p>{v.transcript || "(no speech detected)"}</p>
        </details>
      )}
    </div>
  );
}

/** Every login of the candidate, newest first, with the device and warnings HR should look at. */
function LoginHistory({ logins }: { logins: Login[] }) {
  if (!logins.length) return null;
  const icon = (t: Login["device"]["type"]) => (t === "Phone" ? "📱" : t === "Tablet" ? "▭" : "💻");
  return (
    <div className={s.logins}>
      <p className={s.loginsTitle}>Login history</p>
      <ol className={s.loginList}>
        {logins.map((l, i) => (
          <li key={i} className={l.duringChance ? s.loginBad : l.newDevice ? s.loginWarn : ""}>
            <span className={s.loginIcon} aria-hidden>{icon(l.device.type)}</span>
            <div>
              <b>{when(l.at)}</b>
              <span className={s.loginDev}>{l.device.label}</span>
              <span className={s.loginMeta}>
                {l.method === "otp" ? "Email code" : "Invite link"}
                {" · "}
                {l.ip ? `IP ${l.ip}${l.country ? ` (${l.country})` : ""}` : "IP not known (opened on the portal computer)"}
              </span>
              {l.duringChance ? (
                <span className={s.loginFlag}>Logged in while chance {l.duringChance} was running on another device or tab. That chance ended.</span>
              ) : l.newDevice ? (
                <span className={s.loginFlag}>New device or browser. The earlier one was logged out.</span>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
