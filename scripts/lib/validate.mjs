// Every session from every adapter goes through here before it can reach the site.
// Anything malformed, out of range or implausible is dropped rather than guessed at.
import { TYPES } from "./classify.mjs";
import { addDays, toMin } from "./time.mjs";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const clip = (s, n) => (s == null ? undefined : String(s).replace(/\s+/g, " ").trim().slice(0, n) || undefined);
const httpsOnly = (u) => (typeof u === "string" && /^https:\/\/\S+$/.test(u) ? u.slice(0, 500) : undefined);

/**
 * @param raw  {date,start,end,type,title?,price?,notes?,url?}
 * @param opts {today: "YYYY-MM-DD", days: window length}
 */
export function normalizeSession(raw, { today, days = 14, maxMinutes = 360 } = {}) {
  if (!raw || typeof raw !== "object") return null;
  let { date, start, end, type } = raw;
  start = fixTime(start);
  end = fixTime(end);
  if (!DATE.test(date || "") || !start || !end) return null;
  if (!TYPES.includes(type)) return null;
  if (today && (date < today || date > addDays(today, days))) return null;
  let dur = toMin(end) - toMin(start);
  if (dur <= 0) dur += 1440; // overnight (e.g. 23:00–00:30)
  if (dur < 15 || dur > maxMinutes) return null;
  return {
    date, start, end, type,
    title: clip(raw.title, 80),
    price: clip(raw.price, 60),
    notes: clip(raw.notes, 200),
    url: httpsOnly(raw.url),
  };
}

function fixTime(t) {
  if (t == null) return null;
  let s = String(t).trim().toLowerCase();
  const m = s.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const mm = m[2] || "00";
  if (m[3]) {
    const pm = m[3].startsWith("p");
    if (h === 12) h = pm ? 12 : 0;
    else if (pm) h += 12;
  }
  const out = `${String(h).padStart(2, "0")}:${mm}`;
  return TIME.test(out) ? out : null;
}

/** Drops exact duplicates and sorts by date, then start time. */
export function dedupe(sessions) {
  const seen = new Set();
  const out = [];
  for (const s of sessions) {
    const k = `${s.date}|${s.start}|${s.end}|${s.type}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)));
  }
  return out.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
}
