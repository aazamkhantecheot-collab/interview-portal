/**
 * Readable device details from a browser's user-agent text, for HR (no outside service).
 * Browsers never share the device's own name (like "Rahul's iPhone"); this is the most they tell:
 * phone / tablet / computer, operating system, browser, and on some Android phones the model.
 */
export type Device = { type: "Phone" | "Tablet" | "Computer"; os: string; browser: string; model: string | null; label: string };

export function parseDevice(ua: string | null | undefined): Device {
  const u = ua || "";
  let os = "Unknown system";
  let model: string | null = null;
  let type: Device["type"] = "Computer";

  const android = u.match(/Android\s([\d.]+)?/);
  if (/iPhone/.test(u)) {
    type = "Phone";
    os = `iPhone (iOS ${(u.match(/OS (\d+)[_\d]*/)?.[1] ?? "").trim()})`.replace(" ()", "").replace("(iOS )", "");
  } else if (/iPad/.test(u)) {
    type = "Tablet";
    os = `iPad (iPadOS ${u.match(/OS (\d+)/)?.[1] ?? ""})`.replace(" )", ")");
  } else if (android) {
    type = /Mobile/.test(u) ? "Phone" : "Tablet";
    os = `Android ${android[1]?.split(".")[0] ?? ""}`.trim();
    // "Linux; Android 14; SM-A525F Build/..." -> "SM-A525F" (Chrome now often sends just "K").
    const m = u.match(/Android [\d.]+; ([^;)]+?)(?: Build\/[^;)]*)?\)/)?.[1]?.trim();
    if (m && m !== "K" && !/^wv$/i.test(m)) model = m;
  } else if (/Windows NT 10/.test(u)) os = "Windows 10/11";
  else if (/Windows NT/.test(u)) os = "Windows";
  else if (/Mac OS X/.test(u)) os = "macOS";
  else if (/CrOS/.test(u)) os = "ChromeOS";
  else if (/Linux/.test(u)) os = "Linux";

  const browser =
    pick(u, /Edg(?:A|iOS)?\/(\d+)/, "Edge") ??
    pick(u, /OPR\/(\d+)/, "Opera") ??
    pick(u, /SamsungBrowser\/(\d+)/, "Samsung Internet") ??
    pick(u, /Firefox\/(\d+)/, "Firefox") ??
    pick(u, /FxiOS\/(\d+)/, "Firefox") ??
    pick(u, /CriOS\/(\d+)/, "Chrome") ??
    pick(u, /Chrome\/(\d+)/, "Chrome") ??
    pick(u, /Version\/(\d+)[\d.]* .*Safari/, "Safari") ??
    (u ? "Unknown browser" : "Unknown");

  const label = `${model ? `${model} · ` : ""}${type} · ${os} · ${browser}`;
  return { type, os, browser, model, label };
}

function pick(u: string, re: RegExp, name: string) {
  const m = u.match(re);
  return m ? `${name} ${m[1]}` : null;
}

/** The visitor's address as seen through Cloudflare or a proxy, or null on this computer. */
export function clientIp(req: Request): string | null {
  const h = req.headers;
  const ip = h.get("cf-connecting-ip") || h.get("x-forwarded-for")?.split(",")[0] || h.get("x-real-ip");
  return ip?.trim().slice(0, 64) || null;
}

/** Two-letter country from Cloudflare, if it sent one. */
export function clientCountry(req: Request): string | null {
  const c = req.headers.get("cf-ipcountry");
  return c && /^[A-Z]{2}$/.test(c) && c !== "XX" ? c : null;
}
