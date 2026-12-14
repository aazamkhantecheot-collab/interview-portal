"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import Aurora from "@/components/Aurora";
import CandidateLogin from "@/components/CandidateLogin";
import Icon, { type IconName } from "@/components/Icon";
import styles from "./candidate.module.css";

type Chances = { used: number; max: number; left: number; lastLeft: boolean };
type State = {
  name: string;
  role: string;
  step: "welcome" | "no_chances" | "closed" | "sent";
  chances?: Chances;
  justLeft?: boolean;
  test?: {
    title: string;
    minutes: number;
    sections: { name: string; count: number; seconds: number }[];
    video: { count: number; seconds: number; after: number } | null;
  };
};
const api = (token: string, p = "") => `/api/t/${encodeURIComponent(token)}${p}`;
const vars = (v: Record<string, string | number>) => v as React.CSSProperties;
const initials = (name: string) => name.replace(/\(.*?\)/g, "").trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");

type Block = { name: string; text: string; count: number; seconds: number; video?: boolean };
/** The parts of the test in order, with the video part in its place. */
function planOf(t: State["test"]): Block[] {
  const blocks: Block[] = (t?.sections ?? []).map((x) => ({
    name: x.name,
    count: x.count,
    seconds: x.seconds,
    text: `${x.count} question${x.count === 1 ? "" : "s"} · about ${Math.max(1, Math.round((x.count * x.seconds) / 60))} min`,
  }));
  if (t?.video) {
    const mins = Math.round(t.video.seconds / 60);
    blocks.splice(t.video.after, 0, {
      name: "Video questions",
      count: t.video.count,
      seconds: t.video.seconds,
      text: `${t.video.count} question${t.video.count === 1 ? "" : "s"} · answer out loud, up to ${mins} min each`,
      video: true,
    });
  }
  return blocks;
}

export default function CandidateApp({ token, company }: { token: string; company: string }) {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState("");
  const [login, setLogin] = useState("");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [running, setRunning] = useState(false);
  const router = useRouter();

  const load = useCallback(async () => {
    const res = await fetch(api(token), { cache: "no-store" });
    const json = await res.json();
    if (res.status === 401 && json.login) {
      setState(null);
      setLogin(json.error);
    } else if (!res.ok) setError(json.error || "Something went wrong.");
    else {
      setLogin("");
      setState(json);
    }
  }, [token]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data load
    load();
  }, [load]);

  // Turn the camera off when the page is done with it.
  useEffect(() => () => stream?.getTracks().forEach((t) => t.stop()), [stream]);

  const finished = () => {
    setRunning(false);
    stream?.getTracks().forEach((t) => t.stop());
    setStream(null);
    load();
  };

  return (
    <div className={`${styles.page} ${running ? styles.testing : ""}`}>
      <header className={styles.bar}>
        <div className={styles.barInner}>
          <span className={styles.brand}>
            {/* eslint-disable-next-line @next/next/no-img-element -- small static logo */}
            <img src="/logo-256.png" alt="" width={32} height={32} />
            {company}
          </span>
          {state && (
            <span className={styles.who}>
              <span className={styles.whoText}>
                <b>{state.name}</b>
                <small>{state.role}</small>
              </span>
              <span className={styles.av} aria-hidden="true">{initials(state.name)}</span>
            </span>
          )}
        </div>
      </header>
      <main className={styles.wrap}>
        {error && <Done icon="alert" tone="bad" title="Link problem" text={error} />}
        {login && (
          <div className={`box ${styles.again} rise`}>
            <p className={styles.kicker}>Log in again</p>
            <h2>Continue your interview</h2>
            <CandidateLogin note={login} onDone={(t) => (t === token ? load() : router.push(`/t/${encodeURIComponent(t)}`))} />
          </div>
        )}
        {!error && !login && !state && (
          <div className={styles.loading} aria-label="Loading">
            <div className="skel" style={{ height: 220, borderRadius: 28 }} />
            <div className={styles.grid}>
              <div className="skel" style={{ height: 260, borderRadius: 22 }} />
              <div className="skel" style={{ height: 260, borderRadius: 22 }} />
            </div>
          </div>
        )}
        {state?.step === "welcome" && !running && (
          <Welcome s={state} stream={stream} onCamera={setStream} onStart={() => setRunning(true)} />
        )}
        {state?.step === "welcome" && running && stream && <Test token={token} stream={stream} onFinished={finished} />}
        {state?.step === "sent" && (
          <Done
            icon="check"
            tone="good"
            title="Test sent. Thank you!"
            text="Your answers and recording have reached the hiring team. They will review them and contact you by email. You can close this page."
          />
        )}
        {state?.step === "no_chances" && (
          <Done
            icon="hourglass"
            tone="bad"
            title="No chances left"
            text={`You have used all ${state.chances?.max ?? ""} chances without sending the test. Please contact the hiring team if you think this is a mistake.`}
          />
        )}
        {state?.step === "closed" && <Done icon="lock" title="Application closed" text="This interview link is no longer active. Thank you for your time." />}
      </main>
    </div>
  );
}

function Done({ icon, title, text, tone }: { icon: IconName; title: string; text: string; tone?: "good" | "bad" }) {
  return (
    <section className={`${styles.done} rise`}>
      {tone === "good" && <Aurora tone="light" />}
      <div className={styles.doneInner}>
        <span className={`${styles.doneIcon} ${tone === "good" ? styles.doneGood : tone === "bad" ? styles.doneBad : ""}`}>
          {tone === "good" ? (
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path className={styles.drawCheck} d="m5 12.5 4.5 4.5L19 7.5" />
            </svg>
          ) : (
            <Icon name={icon} size={34} />
          )}
        </span>
        <h1 className={styles.doneTitle}>{title}</h1>
        <p className={styles.doneText}>{text}</p>
      </div>
    </section>
  );
}

/* ---------------- Before the test: rules, camera check, consent ---------------- */

function Welcome({ s, stream, onCamera, onStart }: { s: State; stream: MediaStream | null; onCamera: (m: MediaStream) => void; onStart: () => void }) {
  const [agree, setAgree] = useState(false);
  const [camErr, setCamErr] = useState("");
  const [asking, setAsking] = useState(false);
  const [heard, setHeard] = useState(false);
  const preview = useRef<HTMLVideoElement>(null);
  const ch = s.chances!;
  const t = s.test;
  const blocks = planOf(t);

  useEffect(() => {
    if (preview.current && stream) preview.current.srcObject = stream;
  }, [stream]);

  const camera = async () => {
    setCamErr("");
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      return setCamErr("The camera cannot be used on this address. Please open the test from the link in your email (it starts with https://).");
    }
    setAsking(true);
    try {
      const m = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 20 }, facingMode: "user" },
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      onCamera(m);
    } catch {
      setCamErr("We could not turn on your camera and microphone. Please allow access in your browser (look for the camera icon in the address bar) and try again.");
    }
    setAsking(false);
  };

  const rules: { icon: IconName; title: string; text: string }[] = [
    {
      icon: "clock",
      title: "One clock for the whole test",
      text: `About ${t?.minutes ?? ""} minutes in total. Skip a question or a whole part and come back to it while time is left.`,
    },
    { icon: "fileCheck", title: "Check before you send", text: "At the end you see what you answered and what you skipped. When the time is up, the test is sent by itself." },
    { icon: "video", title: "Camera on for the whole test", text: "Keep your face clearly visible. Your video and voice are recorded only in the video part, which you do in one go." },
    { icon: "lock", title: "Stay on this page", text: `Closing, refreshing or switching away ends this chance. You have ${ch.left} chance${ch.left === 1 ? "" : "s"} left.` },
    { icon: "monitor", title: "One sitting, one device", text: "Use a laptop or computer, a stable connection and a quiet place. Press Send at the end." },
  ];

  return (
    <div className={styles.welcome}>
      <section className={`${styles.wHero} rise`}>
        <Aurora tone="light" />
        <div className={styles.wHeroInner}>
          <p className={styles.kicker}>{t?.title ?? "Online assessment"}</p>
          <h1 className={styles.wTitle}>Hi {s.name.replace(/\(.*?\)/g, "").trim().split(" ")[0]}, welcome.</h1>
          <p className={styles.wLead}>Take a minute to read how the test works, then check your camera and start when you are ready.</p>
          <div className={styles.chips}>
            <span className={styles.chip}><Icon name="clock" size={16} /> About {t?.minutes ?? 10} minutes</span>
            <span className={styles.chip}><Icon name="layers" size={16} /> {blocks.length || 1} part{blocks.length === 1 ? "" : "s"}</span>
            <span className={styles.chip}><Icon name="refresh" size={16} /> Chance {ch.used + 1} of {ch.max}</span>
          </div>
        </div>
      </section>

      {(s.justLeft || ch.lastLeft) && ch.used > 0 && (
        <div className={`${styles.notice} rise`} role="status">
          <Icon name="alert" size={20} />
          <div>
            <b>Your previous chance has ended</b>
            <p>You left the test before sending it, so that chance is used. This is chance {ch.used + 1} of {ch.max}, with new questions.</p>
          </div>
        </div>
      )}

      <div className={styles.grid}>
        {blocks.length > 0 && (
          <section className={`card ${styles.wCard} rise`} style={vars({ "--i": 1 })}>
            <div className={styles.cardHead}>
              <span className={styles.cardIcon}><Icon name="list" size={18} /></span>
              <h3>What is in the test</h3>
            </div>
            <ol className={styles.timeline}>
              {blocks.map((b, i) => (
                <li key={i} className={b.video ? styles.tlVideo : ""}>
                  <span className={styles.node}>{b.video ? <Icon name="video" size={16} /> : i + 1}</span>
                  <span className={styles.tlText}>
                    <b>{b.name}</b>
                    <span>{b.text}</span>
                  </span>
                </li>
              ))}
            </ol>
          </section>
        )}
        <section className={`card ${styles.wCard} rise`} style={vars({ "--i": 2 })}>
          <div className={styles.cardHead}>
            <span className={styles.cardIcon}><Icon name="info" size={18} /></span>
            <h3>Before you start</h3>
          </div>
          <ul className={styles.rules}>
            {rules.map((r) => (
              <li key={r.title}>
                <span className={styles.ruleIcon}><Icon name={r.icon} size={18} /></span>
                <span>
                  <b>{r.title}</b>
                  <span>{r.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className={`card ${styles.camCard} rise`} style={vars({ "--i": 3 })}>
        <div className={styles.camFrame}>
          {stream ? (
            <>
              <video ref={preview} autoPlay muted playsInline className={styles.mirror} />
              <span className={styles.liveTag}><i /> Live preview</span>
            </>
          ) : (
            <div className={styles.camOff}>
              <span className={styles.camOffIcon}><Icon name="video" size={26} /></span>
              <p>Your camera is off</p>
            </div>
          )}
        </div>
        <div className={styles.camSide}>
          <div className={styles.cardHead}>
            <span className={styles.cardIcon}><Icon name="eye" size={18} /></span>
            <h3>Camera and microphone check</h3>
          </div>
          <ul className={styles.checks}>
            <li className={stream ? styles.checkOk : ""}>
              <span className={styles.checkDot}><Icon name={stream ? "check" : "video"} size={14} stroke={2.4} /></span>
              {stream ? "Camera is on" : "Camera is off"}
            </li>
            <li className={heard ? styles.checkOk : ""}>
              <span className={styles.checkDot}><Icon name={heard ? "check" : "mic"} size={14} stroke={2.4} /></span>
              {!stream ? "Microphone is off" : heard ? "We can hear you" : "Say something to test your microphone"}
            </li>
          </ul>
          {stream && <MicMeter stream={stream} onHeard={() => setHeard(true)} />}
          {!stream && (
            <button className={`btn pri ${styles.mainBtn}`} onClick={camera} disabled={asking}>
              <Icon name="video" size={18} />
              {asking ? "Waiting for permission…" : "Turn on camera and microphone"}
            </button>
          )}
          {stream && <p className="tiny">Sit facing a light, with your whole face in the frame.</p>}
          {camErr && <p className="err" role="alert"><Icon name="alert" size={17} /> {camErr}</p>}
        </div>
      </section>

      <div className={`${styles.startBar} rise`} style={vars({ "--i": 4 })}>
        <label className={styles.consent}>
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span>
            I agree that my camera stays on during the whole test, that my video and voice are recorded during the video questions, that my answers are evaluated with the help of AI, and that my login details (time, device and IP address) are kept for the hiring team. The final decision is made by a person on the hiring team.
          </span>
        </label>
        <button className={`btn pri lg ${styles.mainBtn}`} disabled={!agree || !stream} onClick={onStart}>
          Start the test <Icon name="arrowRight" size={18} />
        </button>
      </div>
    </div>
  );
}

/** A live sound level from the microphone, so the candidate can see it works. */
function MicMeter({ stream, onHeard }: { stream: MediaStream; onHeard: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const heard = useRef(onHeard);
  useEffect(() => {
    heard.current = onHeard;
  }, [onHeard]);
  useEffect(() => {
    if (!stream.getAudioTracks().length) return;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const src = ctx.createMediaStreamSource(stream);
    const an = ctx.createAnalyser();
    an.fftSize = 512;
    src.connect(an);
    const data = new Uint8Array(an.fftSize);
    let raf = 0;
    let level = 0;
    let told = false;
    const tick = () => {
      an.getByteTimeDomainData(data);
      let sum = 0;
      for (const v of data) sum += ((v - 128) / 128) ** 2;
      const now = Math.min(1, Math.sqrt(sum / data.length) * 5);
      level = Math.max(now, level * 0.9);
      ref.current?.style.setProperty("--lvl", level.toFixed(3));
      if (!told && level > 0.18) {
        told = true;
        heard.current();
      }
      raf = requestAnimationFrame(tick);
    };
    ctx.resume().catch(() => {});
    tick();
    return () => {
      cancelAnimationFrame(raf);
      src.disconnect();
      ctx.close().catch(() => {});
    };
  }, [stream]);
  return (
    <div ref={ref} className={styles.mic} aria-hidden="true">
      <Icon name="mic" size={16} />
      <span className={styles.micBars}>
        {Array.from({ length: 28 }, (_, k) => <i key={k} style={vars({ "--k": k / 28 })} />)}
      </span>
    </div>
  );
}

/* ---------------- The test: one step at a time; the camera records only the video section ---------------- */

function pickMime(): string {
  const options = ["video/webm;codecs=vp8,opus", "video/webm;codecs=vp9,opus", "video/webm", "video/mp4;codecs=avc1,mp4a", "video/mp4"];
  return options.find((m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) ?? "";
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

type McqQ = { pos: number; q: string; options: string[] };
type Part =
  | { kind: "mcq"; name: string; seconds: number; questions: McqQ[] }
  | { kind: "video"; name: string; count: number; seconds: number; think: number };
type VideoQ = { pos: number; q: string; cover: string[]; seconds: number };
type VideoState = "none" | "open" | "done";
/** What is on screen: a question of an MCQ part, the screen before the video part, the video part, or the review. */
type View = { kind: "q"; part: number; i: number } | { kind: "vintro"; part: number } | { kind: "video"; part: number } | { kind: "review" };
type Reply = { ok: boolean; status: number; j: Record<string, unknown> & { error?: string } };
type Ask = { title: string; text: string; yes: string; no: string; onYes: () => void };

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

function Test({ token, stream, onFinished }: { token: string; stream: MediaStream; onFinished: () => void }) {
  const [phase, setPhase] = useState<"starting" | "test" | "sending">("starting");
  const [parts, setParts] = useState<Part[]>([]);
  const [picks, setPicks] = useState<Record<number, number>>({});
  const [seen, setSeen] = useState<Set<number>>(() => new Set());
  const [view, setView] = useState<View>({ kind: "review" });
  const [videoState, setVideoState] = useState<VideoState>("none");
  const [videos, setVideos] = useState<VideoQ[]>([]);
  const [vDone, setVDone] = useState<number[]>([]);
  const [think, setThink] = useState(20);
  const [left, setLeft] = useState(0);
  const [timeUp, setTimeUp] = useState(false);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [note, setNote] = useState("");
  const [fatal, setFatal] = useState("");
  const [sendErr, setSendErr] = useState("");
  const [pending, setPending] = useState(0); // recording pieces not uploaded yet
  const [elapsed, setElapsed] = useState(0);
  const [recState, setRecState] = useState<"off" | "on" | "done">("off");
  const pip = useRef<HTMLVideoElement>(null);

  const attemptId = useRef(0);
  const deadline = useRef(0);
  const rec = useRef<MediaRecorder | null>(null);
  const t0 = useRef(0); // performance.now() when the recording started
  const pieces = useRef<Blob[]>([]);
  const acked = useRef(0); // pieces the server already has
  const pumping = useRef(false);
  const stopped = useRef<Promise<void> | null>(null);
  const tabs = useRef(0);
  const started = useRef(false);
  const mime = useRef("");
  const sending = useRef(false);

  const recSec = useCallback(() => (t0.current ? (performance.now() - t0.current) / 1000 : 0), []);

  /** Uploads the recording pieces in order, retrying on network trouble. */
  const pump = useCallback(async () => {
    if (pumping.current) return;
    pumping.current = true;
    let delay = 500;
    while (acked.current < pieces.current.length) {
      const seq = acked.current;
      try {
        const res = await fetch(api(token, `/chunk?a=${attemptId.current}&seq=${seq}`), {
          method: "POST",
          headers: { "Content-Type": mime.current || "video/webm" },
          body: pieces.current[seq],
        });
        const j = await res.json().catch(() => ({}));
        if (res.ok) {
          acked.current = Math.max(acked.current, j.next ?? seq + 1);
          delay = 500;
        } else if (res.status === 409 && typeof j.next === "number") {
          acked.current = j.next;
        } else if (res.status === 409 || res.status === 401 || res.status === 404) {
          setFatal(j.error || "This chance has ended.");
          break;
        } else throw new Error(j.error || `Upload failed (${res.status})`);
      } catch {
        await wait(delay);
        delay = Math.min(delay * 2, 5000);
      }
      setPending(pieces.current.length - acked.current);
    }
    setPending(pieces.current.length - acked.current);
    pumping.current = false;
  }, [token]);

  const post = useCallback(
    async (path: string, body: object): Promise<Reply> => {
      for (let i = 0; i < 4; i++) {
        try {
          const res = await fetch(api(token, path), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
          const j = await res.json().catch(() => ({}));
          return { ok: res.ok, status: res.status, j };
        } catch {
          await wait(700 * (i + 1));
        }
      }
      return { ok: false, status: 0, j: { error: "No internet connection. Please check your connection." } };
    },
    [token],
  );
  const step = useCallback((body: object) => post("/step", { attemptId: attemptId.current, ...body }), [post]);

  /** Starts recording the camera: when the video part opens. */
  const startRecording = useCallback((): boolean => {
    if (rec.current) return true;
    const type = pickMime();
    let m: MediaRecorder;
    try {
      m = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 600_000, audioBitsPerSecond: 64_000 });
    } catch {
      setFatal("Your browser cannot record video. Please use the latest Chrome, Edge, Firefox or Safari.");
      return false;
    }
    mime.current = m.mimeType || type || "video/webm";
    m.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        pieces.current.push(e.data);
        setPending(pieces.current.length - acked.current);
        pump();
      }
    };
    rec.current = m;
    t0.current = performance.now();
    m.start(3000);
    setRecState("on");
    return true;
  }, [pump, stream]);

  /** Stops the recording when the video part closes; its last piece arrives on stop. */
  const stopRecording = useCallback(() => {
    const m = rec.current;
    if (!m || m.state === "inactive") return;
    stopped.current = new Promise((res) => m.addEventListener("stop", () => res(), { once: true }));
    m.stop();
    setRecState("done");
  }, []);

  // Start: open the chance on the server, then load every part.
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      const r = await post("/start", {});
      if (!r.ok) return setFatal(r.j.error || "Could not start the test.");
      attemptId.current = r.j.attemptId as number;
      const p = await step({ op: "paper" });
      if (!p.ok) return setFatal(p.j.error || "Could not load the test.");
      const ps = p.j.parts as Part[];
      deadline.current = Date.now() + (p.j.secondsLeft as number) * 1000;
      fullTime.current = p.j.secondsLeft as number;
      setLeft(p.j.secondsLeft as number);
      setParts(ps);
      setPicks((p.j.picks as Record<number, number>) ?? {});
      setVideoState(p.j.video as VideoState);
      setVDone((p.j.videos as number[]) ?? []);
      setView(ps[0]?.kind === "video" ? { kind: "vintro", part: 0 } : ps.length ? { kind: "q", part: 0, i: 0 } : { kind: "review" });
      setPhase("test");
    })();
  }, [post, step]);

  useEffect(() => {
    if (pip.current) pip.current.srcObject = stream;
  }, [stream, phase]);

  // Warn before leaving, count switching away, run the clocks.
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => e.preventDefault();
    const hide = () => {
      if (document.visibilityState === "hidden") tabs.current += 1;
    };
    addEventListener("beforeunload", before);
    document.addEventListener("visibilitychange", hide);
    const t = setInterval(() => {
      if (rec.current?.state === "recording") setElapsed(Math.floor(recSec()));
      if (deadline.current) setLeft(Math.max(0, (deadline.current - Date.now()) / 1000));
    }, 250);
    return () => {
      removeEventListener("beforeunload", before);
      document.removeEventListener("visibilitychange", hide);
      clearInterval(t);
    };
  }, [recSec]);

  // The camera must stay on for the whole test: if it stops (unplugged or permission removed) the chance cannot continue.
  useEffect(() => {
    const onEnd = () => setFatal("Your camera or microphone stopped, so the test cannot continue.");
    stream.getTracks().forEach((t) => t.addEventListener("ended", onEnd));
    return () => stream.getTracks().forEach((t) => t.removeEventListener("ended", onEnd));
  }, [stream]);

  // Remember which questions were shown, so ones left empty count as skipped.
  useEffect(() => {
    if (view.kind !== "q") return;
    const part = parts[view.part];
    const pos = part?.kind === "mcq" ? part.questions[view.i]?.pos : undefined;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- follows the question on screen
    if (pos !== undefined) setSeen((s) => (s.has(pos) ? s : new Set(s).add(pos)));
  }, [view, parts]);

  // A short note that hides itself.
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(""), 3500);
    return () => clearTimeout(t);
  }, [note]);

  // Warn once when 5 minutes are left (only in tests longer than 10 minutes).
  const warned = useRef(false);
  const fullTime = useRef(0);
  useEffect(() => {
    if (phase === "test" && left > 0 && left <= 300 && !warned.current && fullTime.current > 600) {
      warned.current = true;
      setNote("5 minutes left. Check the overview for questions you skipped.");
    }
    if (phase === "test" && deadline.current && left <= 0 && !timeUp) setTimeUp(true);
  }, [left, phase, timeUp]);

  /** Where to go after a part: the next part that can still be done, or the review. */
  const after = useCallback(
    (p: number, vs: VideoState = videoState): View => {
      for (let k = p + 1; k < parts.length; k++) {
        const x = parts[k];
        if (x.kind === "mcq") return { kind: "q", part: k, i: 0 };
        if (vs !== "done") return { kind: "vintro", part: k };
      }
      return { kind: "review" };
    },
    [parts, videoState],
  );

  const go = useCallback((v: View) => {
    setView(v);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const openPart = (k: number, i = 0) => {
    const x = parts[k];
    if (!x || videoState === "open") return;
    if (x.kind === "video") {
      if (videoState !== "done") go({ kind: "vintro", part: k });
      return;
    }
    go({ kind: "q", part: k, i });
  };

  const choose = async (pos: number, pick: number | null) => {
    const before = picks[pos];
    setPicks((p) => {
      const n = { ...p };
      if (pick === null) delete n[pos];
      else n[pos] = pick;
      return n;
    });
    const r = await step({ op: "pick", pos, pick });
    if (r.ok) return;
    setPicks((p) => {
      const n = { ...p };
      if (before === undefined) delete n[pos];
      else n[pos] = before;
      return n;
    });
    if (r.status === 409 && /time/i.test(r.j.error ?? "")) setTimeUp(true);
    else if (r.status === 409 || r.status === 401 || r.status === 404) setFatal(r.j.error || "This chance has ended.");
    else setNote("Your answer was not saved. Check your connection and pick it again.");
  };

  const startVideo = async (k: number) => {
    const r = await step({ op: "videoOpen" });
    if (!r.ok) {
      if (r.status === 409 && /already done/i.test(r.j.error ?? "")) {
        setVideoState("done");
        return go(after(k, "done"));
      }
      return setFatal(r.j.error || "Could not open the video part.");
    }
    if (!startRecording()) return;
    setVideos(r.j.videos as VideoQ[]);
    setThink(r.j.think as number);
    setVDone((r.j.answered as number[]) ?? []);
    setVideoState("open");
    go({ kind: "video", part: k });
  };

  const saveVideo = useCallback(
    async (pos: number, answer: { start: number; end: number }) => {
      const r = await step({ op: "video", pos, answer });
      if (r.ok) setVDone((d) => (d.includes(pos) ? d : [...d, pos]));
      else if (r.status === 409 && /time/i.test(r.j.error ?? "")) setTimeUp(true);
      else if (r.status !== 400) setFatal(r.j.error || "Could not save the video answer.");
      return r.ok;
    },
    [step],
  );

  const closeVideo = useCallback(
    async (k: number) => {
      stopRecording();
      await step({ op: "videoClose" });
      setVideoState("done");
      go(after(k, "done"));
    },
    [after, go, step, stopRecording],
  );

  const send = useCallback(async () => {
    if (sending.current) return;
    sending.current = true;
    setSendErr("");
    setAsk(null);
    setPhase("sending");
    setView({ kind: "review" });
    stopRecording();
    await stopped.current;
    // Wait until every recording piece has reached the server.
    for (let i = 0; i < 600 && acked.current < pieces.current.length; i++) {
      pump();
      await wait(500);
    }
    sending.current = false;
    if (acked.current < pieces.current.length) {
      setPhase("test");
      return setSendErr("The video answers are still uploading. Check your internet connection and press Send again.");
    }
    const r = await post("/send", { attemptId: attemptId.current, chunks: pieces.current.length, tabSwitches: tabs.current });
    if (r.ok) return onFinished();
    if (typeof r.j.next === "number") acked.current = r.j.next;
    setPhase("test");
    setSendErr(r.j.error || "Could not send. Please press Send again.");
  }, [onFinished, post, pump, stopRecording]);

  // Time is up: the video part (if open) finishes its answer and closes itself; then the test is sent.
  useEffect(() => {
    if (timeUp && videoState !== "open" && phase === "test" && !sendErr) send();
  }, [timeUp, videoState, phase, send, sendErr]);

  // Totals for the progress bar and the review.
  const mcqTotal = parts.reduce((n, x) => n + (x.kind === "mcq" ? x.questions.length : 0), 0);
  const videoTotal = parts.reduce((n, x) => n + (x.kind === "video" ? x.count : 0), 0);
  const answered = Object.keys(picks).length;
  const doneOf = (x: Part) => (x.kind === "mcq" ? x.questions.filter((q) => picks[q.pos] !== undefined).length : vDone.length);
  const totalOf = (x: Part) => (x.kind === "mcq" ? x.questions.length : x.count);

  const askSend = () => {
    const open = mcqTotal - answered;
    const vLeft = videoState === "done" ? videoTotal - vDone.length : videoTotal;
    if (open === 0 && vLeft === 0) return send();
    const bits = [
      open ? `${open} question${open === 1 ? "" : "s"} not answered` : "",
      vLeft ? (videoState === "done" ? `${vLeft} video question${vLeft === 1 ? "" : "s"} not answered` : "the video part not done") : "",
    ].filter(Boolean);
    setAsk({
      title: "Send with questions left?",
      text: `You have ${bits.join(" and ")}. Unanswered questions count as wrong. You cannot change anything after sending.`,
      yes: "Send anyway",
      no: "Go back",
      onYes: send,
    });
  };

  const askSkipPart = (k: number) => {
    const x = parts[k];
    if (!x) return;
    const d = doneOf(x);
    setAsk({
      title: `Skip ${x.name}?`,
      text: `You have answered ${d} of ${totalOf(x)}. You can come back to this part from the overview while time is left.`,
      yes: "Skip this part",
      no: "Stay here",
      onYes: () => {
        setAsk(null);
        go(after(k));
      },
    });
  };

  if (fatal) {
    return (
      <section className={`box ${styles.ended} rise`}>
        <span className={`${styles.doneIcon} ${styles.doneBad}`}><Icon name="alert" size={30} /></span>
        <h2>This chance has ended</h2>
        <p className="mut">{fatal}</p>
        <button className={`btn pri lg ${styles.mainBtn}`} onClick={() => location.reload()}>Continue <Icon name="arrowRight" size={18} /></button>
      </section>
    );
  }

  const cur = view.kind === "review" ? -1 : view.part;
  const low = left <= 60;
  const locked = videoState === "open" || phase !== "test";

  return (
    <div className={styles.test} onCopy={(e) => e.preventDefault()} onContextMenu={(e) => e.preventDefault()}>
      {phase !== "starting" && (
        <div className={styles.progress}>
          <div className={styles.progLabel}>
            <span>{cur >= 0 ? <>Part {cur + 1} of {parts.length} · <b>{parts[cur]?.name}</b></> : <b>Overview</b>}</span>
            <span className={styles.progRight}>
              <span className={`${styles.timer} ${low ? styles.timerLow : ""}`} aria-label="Time left for the whole test">
                <Icon name="clock" size={15} stroke={2} /> {mmss(left)}
              </span>
              {view.kind !== "review" && (
                <button className={styles.overBtn} onClick={() => go({ kind: "review" })} disabled={locked}>
                  <Icon name="list" size={15} /> Overview
                </button>
              )}
            </span>
          </div>
          <div className={styles.segs} aria-label="Parts of the test">
            {parts.map((x, k) => {
              const d = doneOf(x);
              const t = totalOf(x);
              const off = locked || (x.kind === "video" && videoState === "done");
              return (
                <button
                  key={k}
                  className={`${styles.seg} ${x.kind === "video" ? styles.segVideo : ""} ${k === cur ? styles.segOn : ""}`}
                  onClick={() => openPart(k)}
                  disabled={off || k === cur}
                  title={`${x.name}: ${d} of ${t} answered`}
                  aria-label={`${x.name}, ${d} of ${t} answered`}
                >
                  <i style={{ width: `${t ? (d / t) * 100 : 0}%` }} />
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className={`${styles.pip} ${recState === "on" ? styles.pipRec : ""}`}>
        <video ref={pip} autoPlay muted playsInline className={styles.mirror} />
        {recState === "on" && <span className={`${styles.camTag} ${styles.tagRec}`}><i className={styles.recPulse} /> REC {mmss(elapsed)}</span>}
        {recState === "done" && <span className={styles.camTag}><Icon name="check" size={12} stroke={2.6} /> Video recorded</span>}
        {recState === "off" && <span className={styles.camTag}><i className={styles.liveDot} /> Camera on</span>}
      </div>

      {phase === "starting" && <StepSkeleton />}

      {phase === "test" && view.kind === "q" && parts[view.part]?.kind === "mcq" && (
        <McqView
          key={view.part}
          part={parts[view.part] as Extract<Part, { kind: "mcq" }>}
          i={view.i}
          picks={picks}
          seen={seen}
          last={view.part === parts.length - 1}
          onGo={(i) => setView({ kind: "q", part: view.part, i })}
          onPick={choose}
          onNextPart={() => go(after(view.part))}
          onSkipPart={() => askSkipPart(view.part)}
        />
      )}

      {phase === "test" && view.kind === "vintro" && parts[view.part]?.kind === "video" && (
        <VideoIntro
          part={parts[view.part] as Extract<Part, { kind: "video" }>}
          onStart={() =>
            setAsk({
              title: "Start the video part now?",
              text: "Your camera and microphone record from now until you finish this part. Do it in one go: once you finish it, you cannot come back to it.",
              yes: "Start recording",
              no: "Not yet",
              onYes: () => {
                setAsk(null);
                startVideo(view.part);
              },
            })
          }
          onLater={() => askSkipPart(view.part)}
        />
      )}

      {phase === "test" && view.kind === "video" && videoState === "open" && (
        <VideoPart
          videos={videos}
          think={think}
          answered={vDone}
          now={recSec}
          timeUp={timeUp}
          onSave={saveVideo}
          onClose={() => closeVideo(view.part)}
          onAsk={setAsk}
        />
      )}

      {(phase === "sending" || (phase === "test" && view.kind === "review")) && (
        <Review
          parts={parts}
          picks={picks}
          seen={seen}
          videoState={videoState}
          vDone={vDone.length}
          timeUp={timeUp}
          sending={phase === "sending"}
          pending={pending}
          sendErr={sendErr}
          onOpen={openPart}
          onSend={askSend}
        />
      )}

      {note && <div className={styles.note} role="status"><Icon name="info" size={17} /> {note}</div>}
      {ask && <Confirm ask={ask} onNo={() => setAsk(null)} />}
    </div>
  );
}

/** One MCQ part: the question, the options, moving back and forward, and a map of the part's questions. */
function McqView({ part, i, picks, seen, last, onGo, onPick, onNextPart, onSkipPart }: {
  part: Extract<Part, { kind: "mcq" }>;
  i: number;
  picks: Record<number, number>;
  seen: Set<number>;
  last: boolean;
  onGo: (i: number) => void;
  onPick: (pos: number, pick: number | null) => void;
  onNextPart: () => void;
  onSkipPart: () => void;
}) {
  const q = part.questions[Math.min(i, part.questions.length - 1)];
  const n = part.questions.length;
  const pick = picks[q.pos];
  const isLast = i >= n - 1;
  const done = part.questions.filter((x) => picks[x.pos] !== undefined).length;
  const next = useCallback(() => (isLast ? onNextPart() : onGo(i + 1)), [i, isLast, onGo, onNextPart]);
  const auto = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (auto.current) clearTimeout(auto.current);
  }, [i]);

  const choose = useCallback(
    (k: number) => {
      const first = pick === undefined;
      if (pick === k) return;
      onPick(q.pos, k);
      // A first answer moves on by itself after a moment; changing an answer stays.
      if (first && !isLast) auto.current = setTimeout(() => onGo(i + 1), 450);
    },
    [i, isLast, onGo, onPick, pick, q.pos],
  );

  // Keys: A–F or 1–6 pick, arrows move.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement)?.closest?.("input, textarea, [role=dialog]")) return;
      const k = /^[a-f]$/i.test(e.key) ? e.key.toLowerCase().charCodeAt(0) - 97 : /^[1-6]$/.test(e.key) ? Number(e.key) - 1 : -1;
      if (k >= 0 && k < q.options.length) choose(k);
      else if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft" && i > 0) onGo(i - 1);
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [choose, i, next, onGo, q.options.length]);

  return (
    <section className={`box ${styles.step} ${styles.qStep}`}>
      <div className={styles.stepHead}>
        <span className={styles.crumb}><b>{part.name}</b> · Question {i + 1} of {n}</span>
        <button className={styles.skipPart} onClick={onSkipPart}>Skip this part <Icon name="arrowRight" size={14} /></button>
      </div>

      <div key={q.pos} className={styles.qBody}>
        <QText q={q.q} />
        <div className={styles.opts}>
          {q.options.map((o, k) => (
            <button key={k} className={`${styles.opt} ${pick === k ? styles.sel : ""}`} style={vars({ "--i": k })} onClick={() => choose(k)} aria-pressed={pick === k}>
              <span className={styles.optKey}>{pick === k ? <Icon name="check" size={16} stroke={2.6} /> : String.fromCharCode(65 + k)}</span>
              <span className={styles.optText}>{o}</span>
            </button>
          ))}
        </div>
        {pick !== undefined && <button className={styles.clear} onClick={() => onPick(q.pos, null)}>Clear my answer</button>}
      </div>

      <div className={styles.qNav}>
        <button className="btn ghost" onClick={() => onGo(i - 1)} disabled={i === 0}><Icon name="arrowLeft" size={17} /> Previous</button>
        <span className={styles.qCount}>{done} of {n} answered</span>
        {pick === undefined ? (
          <button className="btn" onClick={next}>{isLast ? (last ? "Skip to overview" : "Skip to next part") : "Skip"} <Icon name="arrowRight" size={17} /></button>
        ) : (
          <button className="btn pri" onClick={next}>{isLast ? (last ? "Go to overview" : "Next part") : "Next"} <Icon name="arrowRight" size={17} /></button>
        )}
      </div>

      <div className={styles.dots} aria-label="Questions in this part">
        {part.questions.map((x, k) => {
          const st = picks[x.pos] !== undefined ? styles.dotDone : seen.has(x.pos) && k !== i ? styles.dotSkip : "";
          return (
            <button key={x.pos} className={`${styles.dot} ${st} ${k === i ? styles.dotOn : ""}`} onClick={() => onGo(k)} aria-label={`Question ${k + 1}${picks[x.pos] !== undefined ? ", answered" : seen.has(x.pos) ? ", skipped" : ""}`}>
              {k + 1}
            </button>
          );
        })}
      </div>
      <p className={styles.legend}>
        <span><i className={styles.dotDone} /> Answered</span>
        <span><i className={styles.dotSkip} /> Skipped</span>
        <span><i /> Not seen yet</span>
      </p>
    </section>
  );
}

/** The screen before the video part: what happens, then start it now or later. */
function VideoIntro({ part, onStart, onLater }: { part: Extract<Part, { kind: "video" }>; onStart: () => void; onLater: () => void }) {
  const mins = Math.max(1, Math.round(part.seconds / 60));
  return (
    <section className={`box ${styles.step} ${styles.intro} ${styles.videoStep} rise`}>
      <span className={styles.introIcon}><Icon name="video" size={28} /></span>
      <h2 className={styles.introName}>Video questions</h2>
      <p className={styles.introText}>
        {part.count} question{part.count === 1 ? "" : "s"}. For each one you get {part.think} seconds to read it, then you answer out loud for up to {mins}{" "}
        minute{mins === 1 ? "" : "s"}.
      </p>
      <ul className={styles.introList}>
        <li><Icon name="mic" size={16} /> Recording runs from the start of this part until you finish it.</li>
        <li><Icon name="refresh" size={16} /> You can skip a question and answer it before you finish the part.</li>
        <li><Icon name="lock" size={16} /> Do it in one go: once finished, you cannot come back to it.</li>
      </ul>
      <div className={styles.introBtns}>
        <button className="btn ghost lg" onClick={onLater}>Do it later</button>
        <button className={`btn pri lg ${styles.mainBtn}`} onClick={onStart}><Icon name="video" size={18} /> Start the video part</button>
      </div>
    </section>
  );
}

/** The video part: each question is read, then answered on camera. Skipped ones can be answered before finishing. */
function VideoPart({ videos, think, answered, now, timeUp, onSave, onClose, onAsk }: {
  videos: VideoQ[];
  think: number;
  answered: number[];
  now: () => number;
  timeUp: boolean;
  onSave: (pos: number, a: { start: number; end: number }) => Promise<boolean>;
  onClose: () => void;
  onAsk: (a: Ask | null) => void;
}) {
  const open = videos.filter((v) => !answered.includes(v.pos));
  const [skipped, setSkipped] = useState<number[]>([]);
  const [cur, setCur] = useState<number | null>(() => open[0]?.pos ?? null);
  const [at, setAt] = useState<number | null>(null);
  const closing = useRef(false);

  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    onClose();
  }, [onClose]);

  /** The next question after `pos` that is not answered and not skipped in this round. */
  const nextAfter = (pos: number, skip: number[], done: number[]) => {
    const rest = videos.filter((v) => !done.includes(v.pos) && !skip.includes(v.pos));
    return rest.find((v) => v.pos > pos)?.pos ?? rest[0]?.pos ?? null;
  };

  const q = videos.find((v) => v.pos === cur) ?? null;

  // Time is up and no answer is running: close the part.
  useEffect(() => {
    if (timeUp && at === null) close();
  }, [at, close, timeUp]);

  const finish = async (a: { start: number; end: number }) => {
    if (!q) return;
    await onSave(q.pos, a);
    setAt(null);
    if (timeUp) return close();
    setCur(nextAfter(q.pos, skipped, [...answered, q.pos]));
  };

  if (q && at === null) {
    return (
      <VideoRead
        key={q.pos}
        item={q}
        n={videos.indexOf(q) + 1}
        of={videos.length}
        think={think}
        onStart={() => setAt(now())}
        onSkip={() => {
          const s = [...skipped, q.pos];
          setSkipped(s);
          setCur(nextAfter(q.pos, s, answered));
        }}
      />
    );
  }
  if (q && at !== null) {
    return <VideoTalk key={q.pos} item={q} n={videos.indexOf(q) + 1} of={videos.length} at={at} now={now} timeUp={timeUp} onAnswer={finish} />;
  }

  const left = videos.filter((v) => !answered.includes(v.pos));
  return (
    <section className={`box ${styles.step} ${styles.intro} ${styles.videoStep} rise`}>
      <span className={styles.introIcon}><Icon name={left.length ? "alert" : "checkCircle"} size={28} /></span>
      <h2 className={styles.introName}>{left.length ? `${left.length} video question${left.length === 1 ? "" : "s"} skipped` : "Video part done"}</h2>
      <p className={styles.introText}>
        {left.length
          ? "Answer them now, or finish the video part. Once you finish it, you cannot come back to it."
          : "All video questions are answered. Finish the part to stop recording."}
      </p>
      {left.length > 0 && (
        <div className={styles.vLeft}>
          {left.map((v) => (
            <button key={v.pos} className={styles.vLeftBtn} onClick={() => setCur(v.pos)}>
              <b>Question {videos.indexOf(v) + 1}</b>
              <span>{v.q.split("\n")[0]}</span>
              <Icon name="arrowRight" size={16} />
            </button>
          ))}
        </div>
      )}
      <button
        className={`btn ${left.length ? "" : "pri"} lg ${styles.mainBtn}`}
        onClick={() =>
          left.length
            ? onAsk({
                title: "Finish the video part?",
                text: `${left.length} video question${left.length === 1 ? " is" : "s are"} not answered. Recording stops and you cannot come back to this part.`,
                yes: "Finish video part",
                no: "Go back",
                onYes: () => {
                  onAsk(null);
                  close();
                },
              })
            : close()
        }
      >
        <Icon name="check" size={18} /> Finish video part
      </button>
    </section>
  );
}

/** Everything at a glance before sending: what is answered, what was skipped, and the way back to it. */
function Review({ parts, picks, seen, videoState, vDone, timeUp, sending, pending, sendErr, onOpen, onSend }: {
  parts: Part[];
  picks: Record<number, number>;
  seen: Set<number>;
  videoState: VideoState;
  vDone: number;
  timeUp: boolean;
  sending: boolean;
  pending: number;
  sendErr: string;
  onOpen: (k: number, i?: number) => void;
  onSend: () => void;
}) {
  const totalQ = parts.reduce((n, x) => n + (x.kind === "mcq" ? x.questions.length : x.count), 0);
  const doneQ = Object.keys(picks).length + vDone;
  const shut = sending || timeUp;
  return (
    <section className={`${styles.review} rise`}>
      <div className={`box ${styles.revHead}`}>
        <span className={styles.endIcon}><Icon name={timeUp ? "hourglass" : "fileCheck"} size={28} /></span>
        <div>
          <h2>{timeUp ? "Time is up" : "Check before you send"}</h2>
          <p className="mut">
            {timeUp
              ? "Your answers are being sent."
              : "Here is what you answered. Open a part to answer what you skipped, or send your test when you are ready."}
          </p>
        </div>
        <div className={styles.revStat}>
          <b>{doneQ}<small>/{totalQ}</small></b>
          <span>answered</span>
        </div>
      </div>

      <div className={styles.revParts}>
        {parts.map((x, k) => {
          if (x.kind === "video") {
            const state = videoState === "done" ? (vDone === x.count ? "good" : "warn") : "idle";
            return (
              <div key={k} className={`card ${styles.revPart} ${styles.revVideo}`} style={vars({ "--i": k })}>
                <div className={styles.revTop}>
                  <span className={styles.revIcon}><Icon name="video" size={17} /></span>
                  <b>{x.name}</b>
                  <span className={`${styles.badge} ${styles[`badge_${state}`]}`}>
                    {videoState === "done" ? (vDone === x.count ? "Done" : `Done · ${x.count - vDone} not answered`) : "Not started"}
                  </span>
                </div>
                <Bar d={videoState === "done" ? vDone : 0} t={x.count} />
                <p className="tiny">
                  {videoState === "done"
                    ? `${vDone} of ${x.count} answered on camera. This part is closed.`
                    : `${x.count} question${x.count === 1 ? "" : "s"}, answered out loud on camera, in one go.`}
                </p>
                {videoState !== "done" && (
                  <button className="btn pri" onClick={() => onOpen(k)} disabled={shut}><Icon name="video" size={16} /> Start the video part</button>
                )}
              </div>
            );
          }
          const d = x.questions.filter((q) => picks[q.pos] !== undefined).length;
          const missing = x.questions.map((q, i) => ({ q, i })).filter(({ q }) => picks[q.pos] === undefined);
          const state = d === x.questions.length ? "good" : d === 0 && !x.questions.some((q) => seen.has(q.pos)) ? "idle" : "warn";
          return (
            <div key={k} className={`card ${styles.revPart}`} style={vars({ "--i": k })}>
              <div className={styles.revTop}>
                <span className={styles.revIcon}>{k + 1}</span>
                <b>{x.name}</b>
                <span className={`${styles.badge} ${styles[`badge_${state}`]}`}>
                  {state === "good" ? "All answered" : state === "idle" ? "Not started" : `${missing.length} not answered`}
                </span>
              </div>
              <Bar d={d} t={x.questions.length} />
              {missing.length > 0 && missing.length < x.questions.length && (
                <div className={styles.revMissing}>
                  <span className="tiny">Not answered:</span>
                  {missing.slice(0, 24).map(({ q, i }) => (
                    <button key={q.pos} className={styles.missBtn} onClick={() => onOpen(k, i)} disabled={shut}>{i + 1}</button>
                  ))}
                  {missing.length > 24 && <span className="tiny">+{missing.length - 24} more</span>}
                </div>
              )}
              <button className="btn" onClick={() => onOpen(k, missing[0]?.i ?? 0)} disabled={shut}>
                {state === "idle" ? "Start this part" : missing.length ? "Answer the rest" : "Review answers"} <Icon name="arrowRight" size={16} />
              </button>
            </div>
          );
        })}
      </div>

      <div className={`box ${styles.sendBar}`}>
        <p className="mut">Unanswered questions count as wrong. After sending, nothing can be changed.</p>
        <button className={`btn pri lg ${styles.sendBtn}`} onClick={onSend} disabled={shut}>
          {sending ? (
            <><span className={styles.spinner} aria-hidden="true" />{pending > 0 ? `Sending… (${pending} left)` : "Sending…"}</>
          ) : (
            <>Send my test <Icon name="send" size={18} /></>
          )}
        </button>
        {sendErr && (
          <p className="err" role="alert">
            <Icon name="alert" size={17} /> {sendErr}{" "}
            {timeUp && <button className="btn" onClick={onSend}>Send again</button>}
          </p>
        )}
      </div>
    </section>
  );
}

function Bar({ d, t }: { d: number; t: number }) {
  return (
    <div className={styles.revBar} role="progressbar" aria-valuemin={0} aria-valuemax={t} aria-valuenow={d}>
      <i style={{ width: `${t ? (d / t) * 100 : 0}%` }} />
      <span>{d} of {t}</span>
    </div>
  );
}

/** A yes/no question in a small window over the page. */
function Confirm({ ask, onNo }: { ask: Ask; onNo: () => void }) {
  const yes = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    yes.current?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onNo();
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [onNo]);
  return (
    <div className={styles.scrim} onClick={onNo}>
      <div className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="ask-title" onClick={(e) => e.stopPropagation()}>
        <h3 id="ask-title">{ask.title}</h3>
        <p className="mut">{ask.text}</p>
        <div className={styles.dialogBtns}>
          <button className="btn ghost" onClick={onNo}>{ask.no}</button>
          <button ref={yes} className="btn pri" onClick={ask.onYes}>{ask.yes}</button>
        </div>
      </div>
    </div>
  );
}

/** Seconds left for a step, updated 10 times a second. Calls onTimeUp once. */
function useCountdown(seconds: number, onTimeUp: () => void) {
  const [left, setLeft] = useState(seconds);
  const cb = useRef(onTimeUp);
  useEffect(() => {
    cb.current = onTimeUp;
  }, [onTimeUp]);
  useEffect(() => {
    const end = Date.now() + seconds * 1000;
    let fired = false;
    const t = setInterval(() => {
      const l = Math.max(0, (end - Date.now()) / 1000);
      setLeft(l);
      if (l === 0 && !fired) {
        fired = true;
        cb.current();
      }
    }, 100);
    return () => clearInterval(t);
  }, [seconds]);
  return left;
}

function StepSkeleton() {
  return (
    <div className={`box ${styles.step}`} aria-label="Loading">
      <div className="skel" style={{ height: 16, width: "40%" }} />
      <div className="skel" style={{ height: 34, width: "85%" }} />
      <div className="skel" style={{ height: 58 }} />
      <div className="skel" style={{ height: 58 }} />
      <div className="skel" style={{ height: 58 }} />
    </div>
  );
}

/** The time left for a video step: a thin bar that runs down. */
function Clock({ left, total }: { left: number; total: number }) {
  const low = left <= Math.min(5, total / 3);
  return (
    <div className={styles.clock}>
      <div className={styles.clockBar}>
        <i style={{ width: `${total ? (left / total) * 100 : 0}%` }} className={low ? styles.clockLow : ""} />
      </div>
    </div>
  );
}

function Timer({ left, total }: { left: number; total: number }) {
  const low = left <= Math.min(5, total / 3);
  const sec = Math.ceil(left);
  return (
    <span className={`${styles.timer} ${low ? styles.timerLow : ""}`} aria-live="off">
      <Icon name="clock" size={15} stroke={2} />
      {sec >= 60 ? mmss(sec) : `${sec}s`}
    </span>
  );
}

/** Question text; lines after the first (code, a small table) are shown as they are. */
function QText({ q }: { q: string }) {
  const [first, ...rest] = q.split("\n");
  return (
    <>
      <h2 className={styles.q}>{first}</h2>
      {rest.length > 0 && <pre className={styles.code}>{rest.join("\n")}</pre>}
    </>
  );
}

function VideoQuestion({ item }: { item: VideoQ }) {
  return (
    <>
      <QText q={item.q} />
      {item.cover.length > 0 && (
        <div className={styles.coverBox}>
          <p className={styles.coverHead}>Try to cover</p>
          <ul className={styles.cover}>{item.cover.map((c, i) => <li key={i}>{c}</li>)}</ul>
        </div>
      )}
    </>
  );
}

function VideoRead({ item, n, of, think, onStart, onSkip }: { item: VideoQ; n: number; of: number; think: number; onStart: () => void; onSkip: () => void }) {
  const [gone, setGone] = useState(false);
  const go = useCallback(() => {
    if (gone) return;
    setGone(true);
    onStart();
  }, [gone, onStart]);
  const left = useCountdown(think, go);
  return (
    <section className={`box ${styles.step} ${styles.videoStep} rise`}>
      <div className={styles.stepHead}>
        <span className={styles.vTag}><Icon name="eye" size={15} /> Read the question · {n} of {of}</span>
        <Timer left={left} total={think} />
      </div>
      <Clock left={left} total={think} />
      <VideoQuestion item={item} />
      <p className="tiny">Answering starts by itself when the reading time is up.</p>
      <div className={styles.introBtns}>
        <button className="btn ghost lg" onClick={() => { setGone(true); onSkip(); }} disabled={gone}>Skip for now</button>
        <button className={`btn pri lg ${styles.mainBtn}`} onClick={go} disabled={gone}><Icon name="mic" size={18} /> Start answering now</button>
      </div>
    </section>
  );
}

function VideoTalk({ item, n, of, at, now, timeUp, onAnswer }: {
  item: VideoQ; n: number; of: number; at: number; now: () => number; timeUp: boolean; onAnswer: (v: { start: number; end: number }) => void;
}) {
  const [done, setDone] = useState(false);
  const finish = useCallback(() => {
    if (done) return;
    setDone(true);
    onAnswer({ start: Math.max(0, at), end: Math.max(at, now()) });
  }, [at, done, now, onAnswer]);
  const left = useCountdown(item.seconds, finish);
  // When the whole test's time is up, the answer being recorded ends now.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the test clock ran out
    if (timeUp) finish();
  }, [finish, timeUp]);
  const canFinish = item.seconds - left >= 5;
  return (
    <section className={`box ${styles.step} ${styles.videoStep} ${styles.talking} rise`}>
      <div className={styles.stepHead}>
        <span className={`${styles.vTag} ${styles.vLive}`}><i className={styles.recPulse} /> Answer out loud now · {n} of {of}</span>
        <Timer left={left} total={item.seconds} />
      </div>
      <Clock left={left} total={item.seconds} />
      <VideoQuestion item={item} />
      <button className={`btn ${styles.mainBtn}`} onClick={finish} disabled={!canFinish || done}><Icon name="check" size={18} /> I have finished answering</button>
    </section>
  );
}
