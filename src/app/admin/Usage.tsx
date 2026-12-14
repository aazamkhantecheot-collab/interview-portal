"use client";

import { useCallback, useEffect, useState } from "react";
import s from "./admin.module.css";

type Count = { kind: string; sent: number; failed: number };
type Stt = { sec: number; ok: number | null; failed: number | null };
type Ai = { calls: number; ok: number | null; failed: number | null; tin: number; tout: number; cost: number | null };
type UsageData = {
  drive: { connected: boolean; videos: number; videoBytes: number; limit?: number | null; used?: number; appBytes?: number; appFiles?: number; error?: string };
  gmail: { connected: boolean; dailyLimit: number; last24h: Count[]; month: Count[]; all: Count[]; lastError: { error: string; created_at: string } | null };
  speech: { connected: boolean; today: Stt; month: Stt; all: Stt; storedVideos: { count: number; seconds: number }; balance: { amount: number; units: string }[] | null };
  ai: {
    provider: "openrouter" | "claude"; model: string; today: Ai; month: Ai; all: Ai; gradedAnswers: number;
    account: null | {
      spentTotal: number | null; spentToday: number | null; spentMonth: number | null; limit: number | null; limitRemaining: number | null;
      freeTier: boolean | null; freeDaily: { used: number; limit: number; remaining: number } | null; credits: number | null;
    };
    accountError?: string;
  };
  trackedSince: string | null;
  at: string;
};

const num = (n: number | null | undefined) => (n ?? 0).toLocaleString("en-IN");
const plural = (n: number | null | undefined, word: string) => `${num(n)} ${word}${(n ?? 0) === 1 ? "" : "s"}`;
const bytes = (b: number | null | undefined) => {
  const v = b ?? 0;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(0)} KB`;
  if (v < 1024 ** 3) return `${(v / 1024 / 1024).toFixed(1)} MB`;
  return `${(v / 1024 ** 3).toFixed(2)} GB`;
};
const minutes = (sec: number | null | undefined) => {
  const m = (sec ?? 0) / 60;
  return m < 10 ? `${m.toFixed(1)} min` : `${Math.round(m).toLocaleString("en-IN")} min`;
};
const usd = (v: number | null | undefined) => (v == null ? "–" : `$${v < 1 ? v.toFixed(4) : v.toFixed(2)}`);
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const total = (rows: Count[], key: "sent" | "failed") => rows.reduce((a, r) => a + (r[key] ?? 0), 0);
const byKind = (rows: Count[], kind: string) => rows.find((r) => r.kind === kind)?.sent ?? 0;
const KINDS: [string, string][] = [["invite", "Invites"], ["otp", "Login codes"], ["round2", "Round 2 emails (old)"]];

/** Usage of Google Drive, Gmail, speech-to-text and the AI, in one view. */
export default function Usage() {
  const [d, setD] = useState<UsageData | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    setErr("");
    const res = await fetch("/api/admin/usage", { cache: "no-store" });
    setBusy(false);
    if (!res.ok) return setErr("Could not load usage.");
    setD(await res.json());
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load
    load();
  }, [load]);

  if (!d) return <p className={s.dim}>{err || "Loading usage…"}</p>;

  const g24 = total(d.gmail.last24h, "sent");
  const storagePct = d.drive.limit ? Math.min(100, ((d.drive.used ?? 0) / d.drive.limit) * 100) : null;
  const acc = d.ai.account;

  return (
    <>
      <div className={s.usageBar}>
        <span className={s.dim}>Updated {when(d.at)}</span>
        <button className={s.btn} onClick={load} disabled={busy}>{busy ? "Refreshing…" : "Refresh"}</button>
      </div>

      <div className={s.usageGrid}>
        {/* Google Drive */}
        <section className={s.uCard}>
          <UHead title="Google Drive" sub="Interview videos and reports" ok={d.drive.connected} />
          <div className={s.uBig}><b>{bytes(d.drive.appBytes ?? d.drive.videoBytes)}</b><span>stored by the portal{d.drive.appFiles != null ? ` in ${plural(d.drive.appFiles, "file")}` : ""}</span></div>
          {storagePct != null && (
            <Meter pct={storagePct} label={`Whole Google account: ${bytes(d.drive.used)} of ${bytes(d.drive.limit)} used (${storagePct.toFixed(0)}%)`} warn={storagePct > 85} />
          )}
          <dl className={s.uList}>
            <dt>Test recordings</dt><dd>{num(d.drive.videos)} · {bytes(d.drive.videoBytes)}</dd>
            <dt>Free space left</dt><dd>{d.drive.limit ? bytes(d.drive.limit - (d.drive.used ?? 0)) : "–"}</dd>
          </dl>
          {d.drive.error && <p className={s.err}>{d.drive.error}</p>}
        </section>

        {/* Gmail */}
        <section className={s.uCard}>
          <UHead title="Gmail" sub="Invites and login codes" ok={d.gmail.connected} />
          <div className={s.uBig}><b>{num(g24)} <small>/ {num(d.gmail.dailyLimit)}</small></b><span>emails in the last 24 hours</span></div>
          <Meter pct={(g24 / d.gmail.dailyLimit) * 100} label={`${num(Math.max(0, d.gmail.dailyLimit - g24))} left of Gmail's daily sending limit`} warn={g24 > d.gmail.dailyLimit * 0.8} />
          <table className={s.uTable}>
            <thead><tr><th></th><th>24 hours</th><th>This month</th><th>All</th></tr></thead>
            <tbody>
              {KINDS.map(([k, l]) => (
                <tr key={k}><td>{l}</td><td>{num(byKind(d.gmail.last24h, k))}</td><td>{num(byKind(d.gmail.month, k))}</td><td>{num(byKind(d.gmail.all, k))}</td></tr>
              ))}
              <tr className={s.uFail}><td>Failed</td><td>{num(total(d.gmail.last24h, "failed"))}</td><td>{num(total(d.gmail.month, "failed"))}</td><td>{num(total(d.gmail.all, "failed"))}</td></tr>
            </tbody>
          </table>
          {d.gmail.lastError && <p className={s.dimSmall}>Last failure {when(d.gmail.lastError.created_at)}: {d.gmail.lastError.error}</p>}
        </section>

        {/* Speech-to-text */}
        <section className={s.uCard}>
          <UHead title="Speech-to-text" sub="Deepgram turns each video into text" ok={d.speech.connected} />
          <div className={s.uBig}><b>{minutes(d.speech.month.sec)}</b><span>of video turned into text this month</span></div>
          <dl className={s.uList}>
            <dt>Last 24 hours</dt><dd>{minutes(d.speech.today.sec)} · {plural(d.speech.today.ok, "video")}</dd>
            <dt>All time (counted)</dt><dd>{minutes(d.speech.all.sec)} · {plural(d.speech.all.ok, "video")}</dd>
            <dt>Failed</dt><dd>{num(d.speech.all.failed)}</dd>
            <dt>Videos with a transcript now</dt><dd>{num(d.speech.storedVideos.count)} · {minutes(d.speech.storedVideos.seconds)}</dd>
            <dt>Credit left</dt>
            <dd>
              {d.speech.balance
                ? d.speech.balance.map((b) => `${b.units === "usd" ? "$" : ""}${b.amount.toFixed(2)}${b.units === "usd" ? "" : ` ${b.units}`}`).join(", ")
                : <a href="https://console.deepgram.com" target="_blank" rel="noreferrer">See Deepgram console ↗</a>}
            </dd>
          </dl>
        </section>

        {/* AI grading */}
        <section className={s.uCard}>
          <UHead title={d.ai.provider === "openrouter" ? "AI grading · OpenRouter" : "AI grading · Claude"} sub={d.ai.model} ok />
          <div className={s.uBig}><b>{num(d.ai.month.tin + d.ai.month.tout)}</b><span>tokens this month · {plural(d.ai.month.ok, "grading")}</span></div>
          {acc?.freeDaily && (
            <Meter pct={(acc.freeDaily.used / acc.freeDaily.limit) * 100} label={`Free model requests today: ${num(acc.freeDaily.used)} of ${num(acc.freeDaily.limit)} used`} warn={acc.freeDaily.remaining < 10} />
          )}
          <table className={s.uTable}>
            <thead><tr><th></th><th>24 hours</th><th>This month</th><th>All</th></tr></thead>
            <tbody>
              <tr><td>Gradings</td><td>{num(d.ai.today.ok)}</td><td>{num(d.ai.month.ok)}</td><td>{num(d.ai.all.ok)}</td></tr>
              <tr><td>Input tokens</td><td>{num(d.ai.today.tin)}</td><td>{num(d.ai.month.tin)}</td><td>{num(d.ai.all.tin)}</td></tr>
              <tr><td>Output tokens</td><td>{num(d.ai.today.tout)}</td><td>{num(d.ai.month.tout)}</td><td>{num(d.ai.all.tout)}</td></tr>
              <tr><td>Cost</td><td>{usd(d.ai.today.cost)}</td><td>{usd(d.ai.month.cost)}</td><td>{usd(d.ai.all.cost)}</td></tr>
              <tr className={s.uFail}><td>Failed</td><td>{num(d.ai.today.failed)}</td><td>{num(d.ai.month.failed)}</td><td>{num(d.ai.all.failed)}</td></tr>
            </tbody>
          </table>
          {acc && (
            <dl className={s.uList}>
              <dt>OpenRouter account spend</dt><dd>{usd(acc.spentTotal)} total · {usd(acc.spentMonth)} this month</dd>
              <dt>Credit bought</dt><dd>{usd(acc.credits)}{acc.freeTier ? " · free plan" : ""}</dd>
            </dl>
          )}
          {d.ai.accountError && <p className={s.err}>{d.ai.accountError}</p>}
        </section>
      </div>

      <p className={s.foot}>
        Emails, AI tokens and speech minutes are counted by the portal {d.trackedSince ? `since ${when(d.trackedSince)}` : "from now on"}; earlier activity is not included.
        Drive storage and the OpenRouter account spend come straight from Google and OpenRouter, so they include everything.
      </p>
    </>
  );
}

function UHead({ title, sub, ok }: { title: string; sub: string; ok: boolean }) {
  return (
    <header className={s.uHead}>
      <div><h3>{title}</h3><p>{sub}</p></div>
      <span className={`${s.badge} ${ok ? s.b_short : s.b_rej}`}>{ok ? "Connected" : "Not connected"}</span>
    </header>
  );
}

function Meter({ pct, label, warn }: { pct: number; label: string; warn?: boolean }) {
  return (
    <div className={s.uMeter}>
      <div className={s.uTrack}><i style={{ width: `${Math.max(1, Math.min(100, pct))}%` }} className={warn ? s.mFail : s.uFill} /></div>
      <span>{label}</span>
    </div>
  );
}
