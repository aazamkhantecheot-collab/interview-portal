"use client";

import { useRouter } from "next/navigation";
import Aurora from "@/components/Aurora";
import CandidateLogin from "@/components/CandidateLogin";
import Icon, { type IconName } from "@/components/Icon";
import styles from "./t/[token]/candidate.module.css";

const STEPS: { icon: IconName; title: string; text: string }[] = [
  { icon: "mail", title: "Log in", text: "We email a one-time code to the address on your invite." },
  { icon: "list", title: "Take the test", text: "Short timed sections, and a few questions you answer on camera." },
  { icon: "send", title: "Send", text: "The hiring team reviews it and replies by email." },
];

export default function Portal({ company, testMode }: { company: string; testMode: boolean }) {
  const router = useRouter();
  return (
    <main className={styles.portal}>
      <section className={styles.hero}>
        <Aurora tone="dark" />
        <div className={styles.heroInner}>
          <div className={`${styles.heroBrand} rise`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- small static logo */}
            <img src="/logo-256.png" alt="" width={40} height={40} />
            <span>{company}</span>
          </div>
          <div className={styles.heroCopy}>
            <p className={`${styles.heroKicker} rise`} style={{ "--i": 1 } as React.CSSProperties}>Online interview</p>
            <h1 className={`${styles.heroTitle} rise`} style={{ "--i": 2 } as React.CSSProperties}>Your interview starts here.</h1>
            <p className={`${styles.heroLead} rise`} style={{ "--i": 3 } as React.CSSProperties}>
              One sitting, from a quiet place, at a time that suits you. Keep your camera and microphone ready.
            </p>
          </div>
          <ol className={styles.heroSteps}>
            {STEPS.map((s, i) => (
              <li key={s.title} className="rise" style={{ "--i": 4 + i } as React.CSSProperties}>
                <span className={styles.heroStepIcon}><Icon name={s.icon} size={18} /></span>
                <b>{s.title}</b>
                <span>{s.text}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className={styles.panel}>
        <div className={styles.panelInner}>
          <p className={`${styles.kicker} rise`}>Candidate login</p>
          <h2 className={`${styles.panelTitle} rise`} style={{ "--i": 1 } as React.CSSProperties}>Log in to begin</h2>
          <p className={`mut ${styles.panelLead} rise`} style={{ "--i": 2 } as React.CSSProperties}>
            {testMode
              ? "Open the personal link from your invite email, or log in here with the email address your invite was sent to."
              : "Use the email address your invite was sent to. We will send you a 6-digit login code."}
          </p>
          <div className="rise" style={{ "--i": 3 } as React.CSSProperties}>
            <CandidateLogin testMode={testMode} onDone={(token) => router.push(`/t/${encodeURIComponent(token)}`)} />
          </div>
          <p className={styles.panelFoot}>
            <Icon name="shield" size={16} /> Secure login. Your answers go only to the {company} hiring team.
          </p>
        </div>
      </section>
    </main>
  );
}
