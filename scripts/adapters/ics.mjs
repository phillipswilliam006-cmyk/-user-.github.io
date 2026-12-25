// iCalendar feeds (.ics), including public Google Calendars that many rinks embed.
// source config: { "adapter": "ics", "url": "https://calendar.google.com/calendar/ical/<id>/public/basic.ics" }
import { classify } from "../lib/classify.mjs";
import { wallTime, addDays, weekday } from "../lib/time.mjs";
import { politeFetch } from "../lib/net.mjs";

export async function run({ source, rink, today, days = 14, fetchImpl }) {
  const res = await politeFetch(source.url, { fetchImpl, checkRobots: false });
  const events = parseIcs(await res.text());
  const end = addDays(today, days);
  const sessions = [];
  for (const ev of events) {
    const type = (source.typeMap && source.typeMap[ev.summary]) || classify(`${ev.summary} ${source.classifyDescription ? ev.description : ""}`);
    if (!type) continue;
    for (const occ of expand(ev, rink.tz, today, end)) {
      sessions.push({ date: occ.date, start: occ.start, end: occ.end, type, title: ev.summary.slice(0, 80), url: source.link || undefined });
    }
  }
  return { sessions, fetched: events.length };
}

/** Minimal RFC 5545 parser: VEVENTs with DTSTART/DTEND/SUMMARY/RRULE/EXDATE/STATUS. */
export function parseIcs(text) {
  const lines = String(text).replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "").split(/\r?\n/);
  const events = [];
  let cur = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") { cur = { exdates: [] }; continue; }
    if (line === "END:VEVENT") { if (cur && cur.dtstart) events.push(cur); cur = null; continue; }
    if (!cur) continue;
    const i = line.indexOf(":");
    if (i < 0) continue;
    const [name, ...params] = line.slice(0, i).split(";");
    const value = line.slice(i + 1);
    const p = Object.fromEntries(params.map((x) => x.split("=")));
    switch (name.toUpperCase()) {
      case "DTSTART": cur.dtstart = { value, tzid: p.TZID }; break;
      case "DTEND": cur.dtend = { value, tzid: p.TZID }; break;
      case "DURATION": cur.duration = value; break;
      case "SUMMARY": cur.summary = unescape(value); break;
      case "DESCRIPTION": cur.description = unescape(value); break;
      case "LOCATION": cur.location = unescape(value); break;
      case "STATUS": cur.status = value.toUpperCase(); break;
      case "RRULE": cur.rrule = Object.fromEntries(value.split(";").map((x) => x.split("="))); break;
      case "EXDATE": cur.exdates.push(...value.split(",").map((v) => ({ value: v, tzid: p.TZID }))); break;
      case "RECURRENCE-ID": cur.recurrenceId = { value, tzid: p.TZID }; break;
    }
  }
  return events.filter((e) => e.status !== "CANCELLED").map((e) => ({ ...e, summary: e.summary || "" }));
}

const unescape = (s) => s.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim();

/** Wall-clock {date,time} for an iCal date-time in the rink's zone. */
export function icsWall(dt, tz) {
  const v = dt.value;
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return null;
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  if (!m[4]) return { date, time: null };
  if (m[7]) return wallTime(new Date(`${date}T${m[4]}:${m[5]}:00Z`), tz);
  if (dt.tzid && dt.tzid !== tz) {
    // Convert wall time in tzid → instant → wall time in rink tz (rare; same zone almost always).
    const guess = new Date(`${date}T${m[4]}:${m[5]}:00Z`);
    const off = (w) => (new Date(`${w.date}T${w.time}:00Z`) - guess) / 60000;
    const inst = new Date(guess.getTime() - off(wallTime(guess, dt.tzid)) * 60000);
    return wallTime(inst, tz);
  }
  return { date, time: `${m[4]}:${m[5]}` };
}

const DAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

function durationMinutes(ev, tz) {
  const s = icsWall(ev.dtstart, tz);
  if (ev.dtend) {
    const e = icsWall(ev.dtend, tz);
    if (s?.time && e?.time) {
      const dayDiff = (new Date(e.date) - new Date(s.date)) / 86400000;
      const [sh, sm] = s.time.split(":").map(Number), [eh, em] = e.time.split(":").map(Number);
      return dayDiff * 1440 + eh * 60 + em - (sh * 60 + sm);
    }
  }
  const d = ev.duration && ev.duration.match(/PT(?:(\d+)H)?(?:(\d+)M)?/);
  return d ? Number(d[1] || 0) * 60 + Number(d[2] || 0) : 60;
}

/** Occurrences of an event between `from` and `to` (inclusive), honoring weekly/daily RRULEs. */
export function expand(ev, tz, from, to) {
  const s = icsWall(ev.dtstart, tz);
  if (!s || !s.time) return [];
  const dur = durationMinutes(ev, tz);
  const endTime = (start) => {
    const [h, m] = start.split(":").map(Number);
    const t = (h * 60 + m + dur) % 1440;
    return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
  };
  const ex = new Set(ev.exdates.map((x) => icsWall(x, tz)?.date).filter(Boolean));
  const out = [];
  if (!ev.rrule) {
    if (s.date >= from && s.date <= to) out.push({ date: s.date, start: s.time, end: endTime(s.time) });
    return out;
  }
  const r = ev.rrule;
  const freq = (r.FREQ || "").toUpperCase();
  const interval = Number(r.INTERVAL || 1);
  const until = r.UNTIL ? icsWall({ value: r.UNTIL }, tz)?.date : null;
  let count = r.COUNT ? Number(r.COUNT) : Infinity;
  const byday = r.BYDAY ? r.BYDAY.split(",").map((d) => DAYS.indexOf(d.slice(-2))) : [weekday(s.date)];
  if (freq !== "WEEKLY" && freq !== "DAILY") return s.date >= from && s.date <= to ? [{ date: s.date, start: s.time, end: endTime(s.time) }] : [];
  for (let d = s.date, i = 0; i < 800; i++, d = addDays(d, 1)) {
    if (until && d > until) break;
    if (d > to || count <= 0) break;
    const daysSince = Math.round((new Date(d) - new Date(s.date)) / 86400000);
    let hit;
    if (freq === "DAILY") hit = daysSince % interval === 0;
    else {
      const weeks = Math.floor((daysSince + weekday(s.date)) / 7);
      hit = byday.includes(weekday(d)) && weeks % interval === 0;
    }
    if (!hit) continue;
    count--;
    if (d >= from && !ex.has(d)) out.push({ date: d, start: s.time, end: endTime(s.time) });
  }
  return out;
}
