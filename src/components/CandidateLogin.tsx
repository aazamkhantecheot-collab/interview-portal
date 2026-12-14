"use client";

import { useEffect, useRef, useState } from "react";
import Icon from "./Icon";
import st from "./login.module.css";

/** Candidate login: email, then the 6-digit code sent to that email (testing mode: a fixed code, no email). */
export default function CandidateLogin({ onDone, note, testMode }: { onDone: (token: string) => void; note?: string; testMode?: boolean }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [sentTo, setSentTo] = useState("");
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [dev, setDev] = useState(false);
  const [test, setTest] = useState(false);
  const [len, setLen] = useState(6);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const askCode = async () => {
    setBusy(true);
    setErr("");
    const res = await fetch("/api/login/otp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      if (j.wait) setWait(j.wait);
      return setErr(j.error || "Could not send the code.");
    }
    setSentTo(j.sentTo);
    setDev(Boolean(j.dev));
    setTest(Boolean(j.test));
    setLen(j.length ?? 6);
    setWait(j.resendIn ?? 60);
    setCode("");
    setStep("code");
  };

  const verify = async (value = code) => {
    setBusy(true);
    setErr("");
    const res = await fetch("/api/login/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, code: value }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) {
      setBusy(false);
      setCode("");
      return setErr(j.error || "Login failed.");
    }
    onDone(j.token);
  };

  return (
    <div className={st.login}>
      {note && (
        <p className={st.note}>
          <Icon name="info" size={18} />
          <span>{note}</span>
        </p>
      )}
      {step === "email" ? (
        <form key="email" className={`${st.form} rise`} onSubmit={(e) => { e.preventDefault(); askCode(); }}>
          <label className="field">
            <span>Email address</span>
            <input
              className="input"
              type="email"
              required
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoFocus
            />
          </label>
          <button className={`btn pri lg ${st.wide}`} type="submit" disabled={busy || wait > 0}>
            {busy ? "Please wait…" : wait > 0 ? `Wait ${wait}s` : testMode ? "Continue" : "Send login code"}
            {!busy && wait <= 0 && <Icon name="arrowRight" size={18} />}
          </button>
        </form>
      ) : (
        <form key="code" className={`${st.form} rise`} onSubmit={(e) => { e.preventDefault(); verify(); }}>
          <div className={st.sent}>
            <span className={st.sentIcon}><Icon name="mail" size={20} /></span>
            <div>
              {test ? (
                <p>Testing mode: no email is sent. Enter the {len}-digit test code for <b>{sentTo}</b>.</p>
              ) : (
                <p>We sent a {len}-digit code to <b>{sentTo}</b>. It works for 10 minutes.</p>
              )}
              {!test && <p className="tiny">Not in your inbox? Check Spam or Promotions.</p>}
              {dev && <p className="tiny">Testing mode: email is not connected yet, so the code is shown in the server terminal.</p>}
            </div>
          </div>
          <Otp
            len={len}
            value={code}
            disabled={busy}
            onChange={(v) => {
              setCode(v);
              setErr("");
              if (v.length === len) verify(v);
            }}
          />
          <button className={`btn pri lg ${st.wide}`} type="submit" disabled={busy || code.length !== len}>
            {busy ? "Checking…" : "Log in"}
          </button>
          <div className={st.links}>
            <button type="button" className={st.link} onClick={() => { setStep("email"); setErr(""); }}>
              <Icon name="arrowLeft" size={15} /> Different email
            </button>
            {!test && (
              <button type="button" className={st.link} disabled={busy || wait > 0} onClick={askCode}>
                {wait > 0 ? `Resend code in ${wait}s` : "Resend code"}
              </button>
            )}
          </div>
        </form>
      )}
      {err && (
        <p className={`err ${st.err}`} role="alert">
          <Icon name="alert" size={17} /> {err}
        </p>
      )}
    </div>
  );
}

/** The code as separate boxes. One real input sits on top, so paste and the phone's code autofill keep working. */
function Otp({ len, value, disabled, onChange }: { len: number; value: string; disabled: boolean; onChange: (v: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [focus, setFocus] = useState(true);
  return (
    <div className={st.otp} onClick={() => ref.current?.focus()} style={{ "--n": len } as React.CSSProperties}>
      <input
        ref={ref}
        className={st.otpInput}
        inputMode="numeric"
        autoComplete="one-time-code"
        aria-label="Login code"
        pattern={`[0-9]{${len}}`}
        maxLength={len}
        required
        autoFocus
        disabled={disabled}
        value={value}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, len))}
      />
      {Array.from({ length: len }, (_, i) => (
        <span
          key={i}
          aria-hidden="true"
          className={`${st.digit} ${value[i] ? st.filled : ""} ${focus && i === Math.min(value.length, len - 1) ? st.active : ""}`}
        >
          {value[i] ?? ""}
        </span>
      ))}
    </div>
  );
}
