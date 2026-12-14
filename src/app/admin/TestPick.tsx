"use client";

import s from "./admin.module.css";

export type TestInfo = { id: string; title: string; role: string };

/** Which test the candidate gets: each role has its own questions. */
export default function TestPick({ tests, value, onChange }: { tests: TestInfo[]; value: string; onChange: (id: string) => void }) {
  return (
    <label className={s.field}>
      <span>Test</span>
      <select className={s.input} required value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="" disabled>Choose the test for this role</option>
        {tests.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
      </select>
    </label>
  );
}

