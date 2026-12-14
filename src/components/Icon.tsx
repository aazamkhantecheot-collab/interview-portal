/**
 * One small icon set for the whole portal (candidate and HR side): 24×24, rounded 1.8px strokes,
 * drawn in the current text colour. Replaces emoji and text symbols, which look different on every device.
 */
const P = {
  video: (<><rect x="2.5" y="6" width="13" height="12" rx="3" /><path d="m15.5 10.2 4.6-2.7a.6.6 0 0 1 .9.5v8a.6.6 0 0 1-.9.5l-4.6-2.7" /></>),
  mic: (<><rect x="9" y="3" width="6" height="11.5" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" /></>),
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  checkCircle: (<><circle cx="12" cy="12" r="9" /><path d="m8 12.3 2.8 2.8L16.2 9.6" /></>),
  alert: (<><path d="M10.3 4.2 2.9 17.4A2 2 0 0 0 4.6 20.4h14.8a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z" /><path d="M12 9.5v4M12 16.8h.01" /></>),
  info: (<><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5M12 7.8h.01" /></>),
  sparkle: (<><path d="M11 3.5c.55 3.9 2.6 5.95 6.5 6.5-3.9.55-5.95 2.6-6.5 6.5-.55-3.9-2.6-5.95-6.5-6.5 3.9-.55 5.95-2.6 6.5-6.5Z" /><path d="M18.5 15.5c.22 1.5.93 2.28 2.5 2.5-1.57.22-2.28.93-2.5 2.5-.22-1.57-.93-2.28-2.5-2.5 1.57-.22 2.28-1 2.5-2.5Z" /></>),
  clock: (<><circle cx="12" cy="12" r="9" /><path d="M12 7.5V12l3 2" /></>),
  arrowLeft: <path d="M19 12H5m6-6-6 6 6 6" />,
  arrowRight: <path d="M5 12h14m-6-6 6 6-6 6" />,
  arrowUp: <path d="M12 19V5m-6 6 6-6 6 6" />,
  arrowDown: <path d="M12 5v14m6-6-6 6-6-6" />,
  chevronRight: <path d="m9.5 6 6 6-6 6" />,
  x: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  plus: <path d="M12 5v14M5 12h14" />,
  search: (<><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></>),
  refresh: (<><path d="M20 12a8 8 0 1 1-2.35-5.65" /><path d="M20 4.5V9h-4.5" /></>),
  users: (<><circle cx="9" cy="8.5" r="3.5" /><path d="M2.8 20c.6-3.5 3.1-5.5 6.2-5.5s5.6 2 6.2 5.5" /><path d="M15.5 5.2a3.5 3.5 0 0 1 0 6.6M17.6 14.8c1.9.7 3.1 2.4 3.5 5.2" /></>),
  send: (<><path d="M20.5 3.5 10.6 13.4" /><path d="M20.5 3.5 14.4 20.6a.5.5 0 0 1-.93.04L10.6 13.4 3.36 10.53a.5.5 0 0 1 .04-.93Z" /></>),
  mail: (<><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m4.5 7.5 7.5 5.5 7.5-5.5" /></>),
  star: <path d="m12 3.8 2.5 5.1 5.6.8-4.05 3.95.95 5.6L12 16.6l-5 2.65.95-5.6L3.9 9.7l5.6-.8Z" />,
  xCircle: (<><circle cx="12" cy="12" r="9" /><path d="m9 9 6 6M15 9l-6 6" /></>),
  hourglass: <path d="M7 3.5h10M7 20.5h10M8 3.5c0 4.6 8 5.4 8 8.5s-8 3.9-8 8.5M16 3.5c0 4.6-8 5.4-8 8.5s8 3.9 8 8.5" />,
  wave: <path d="M3 12h1.5M7 8.5v7M10.5 5.5v13M14 9v6M17.5 7v10M21 12h-.5" />,
  fileCheck: (<><path d="M14 3H7.5A2.5 2.5 0 0 0 5 5.5v13A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V8Z" /><path d="M14 3v5h5M9 14.2l2 2 4-4.2" /></>),
  file: (<><path d="M14 3H7.5A2.5 2.5 0 0 0 5 5.5v13A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V8Z" /><path d="M14 3v5h5M9 13h6M9 17h4" /></>),
  layers: (<><path d="m12 3.5 8.5 4.3L12 12 3.5 7.8Z" /><path d="m3.5 12 8.5 4.3 8.5-4.3M3.5 16.2 12 20.5l8.5-4.3" /></>),
  chart: <path d="M4 20V11M9.5 20V5M15 20v-6M20.5 20V8" />,
  logout: (<><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" /><path d="m10 16-4-4 4-4M6 12h10" /></>),
  upload: (<><path d="M12 15V4.5m-4.5 4.5L12 4.5 16.5 9" /><path d="M4 15v3a2.5 2.5 0 0 0 2.5 2.5h11A2.5 2.5 0 0 0 20 18v-3" /></>),
  trash: (<><path d="M4 7h16M10 11v6M14 11v6" /><path d="m6 7 .9 12.1a2 2 0 0 0 2 1.9h6.2a2 2 0 0 0 2-1.9L18 7M9 7V4.5h6V7" /></>),
  edit: (<><path d="M4 20h4L19 9a2.83 2.83 0 0 0-4-4L4 16Z" /><path d="m13.5 6.5 4 4" /></>),
  lock: (<><rect x="4.5" y="10.5" width="15" height="10" rx="2.5" /><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /></>),
  monitor: (<><rect x="3" y="4" width="18" height="12.5" rx="2.5" /><path d="M8.5 20.5h7M12 16.5v4" /></>),
  list: <path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  eye: (<><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="3" /></>),
  shield: (<><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.1 7.5 9.5 4.3-1.4 7.5-4.9 7.5-9.5V6Z" /><path d="m9 12 2.2 2.2L15.2 10" /></>),
  play: <path d="M7.5 5.5v13a.7.7 0 0 0 1.05.6l10.4-6.5a.7.7 0 0 0 0-1.2L8.55 4.9a.7.7 0 0 0-1.05.6Z" />,
  copy: (<><rect x="8.5" y="8.5" width="12" height="12" rx="2.5" /><path d="M15.5 8.5V6A2.5 2.5 0 0 0 13 3.5H6A2.5 2.5 0 0 0 3.5 6v7A2.5 2.5 0 0 0 6 15.5h2.5" /></>),
} satisfies Record<string, React.ReactNode>;

export type IconName = keyof typeof P;

export default function Icon({ name, size = 18, stroke = 1.8, className, label }: {
  name: IconName; size?: number; stroke?: number; className?: string; label?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden={label ? undefined : true}
      role={label ? "img" : undefined}
      aria-label={label}
      focusable="false"
      style={{ flex: "none" }}
    >
      {P[name]}
    </svg>
  );
}
