// Date and time helpers. Every session is stored in the rink's own wall-clock time
// ("2026-12-27", "13:00") so the site never has to guess time zones.

const pad = (n) => String(n).padStart(2, "0");

/** Today's date (YYYY-MM-DD) in a given IANA time zone. */
export function todayIn(tz, now = new Date()) {
  return wallTime(now, tz).date;
}

/** Wall-clock date and time of an instant in a time zone. */
export function wallTime(instant, tz) {
  const d = instant instanceof Date ? instant : new Date(instant);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz || "America/New_York",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(d).map((p) => [p.type, p.value])
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

/**
 * Wall time from an ISO-8601 string. A string with an explicit offset
 * ("2026-12-27T13:00:00-05:00") is already the rink's local time, so the clock
 * digits are kept as written. "Z" or no offset is converted into the rink's zone.
 */
export function wallFromIso(iso, tz) {
  const s = String(iso);
  const m = s.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})/);
  if (!m) return null;
  if (/[+-]\d{2}:?\d{2}$/.test(s)) return { date: m[1], time: `${m[2]}:${m[3]}` };
  if (/Z$/i.test(s)) return wallTime(new Date(s), tz);
  return { date: m[1], time: `${m[2]}:${m[3]}` };
}

export function addDays(ymd, n) {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

export function weekday(ymd) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export const toMin = (hhmm) => {
  const [h, m] = String(hhmm).split(":").map(Number);
  return h * 60 + m;
};

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Rough state → time zone map (dominant zone for states that span two). */
export const STATE_TZ = {
  AL: "America/Chicago", AK: "America/Anchorage", AZ: "America/Phoenix", AR: "America/Chicago",
  CA: "America/Los_Angeles", CO: "America/Denver", CT: "America/New_York", DC: "America/New_York",
  DE: "America/New_York", FL: "America/New_York", GA: "America/New_York", HI: "Pacific/Honolulu",
  ID: "America/Boise", IL: "America/Chicago", IN: "America/Indiana/Indianapolis", IA: "America/Chicago",
  KS: "America/Chicago", KY: "America/New_York", LA: "America/Chicago", ME: "America/New_York",
  MD: "America/New_York", MA: "America/New_York", MI: "America/Detroit", MN: "America/Chicago",
  MS: "America/Chicago", MO: "America/Chicago", MT: "America/Denver", NE: "America/Chicago",
  NV: "America/Los_Angeles", NH: "America/New_York", NJ: "America/New_York", NM: "America/Denver",
  NY: "America/New_York", NC: "America/New_York", ND: "America/Chicago", OH: "America/New_York",
  OK: "America/Chicago", OR: "America/Los_Angeles", PA: "America/New_York", RI: "America/New_York",
  SC: "America/New_York", SD: "America/Chicago", TN: "America/Chicago", TX: "America/Chicago",
  UT: "America/Denver", VT: "America/New_York", VA: "America/New_York", WA: "America/Los_Angeles",
  WV: "America/New_York", WI: "America/Chicago", WY: "America/Denver",
};

/** Time zone from coordinates when the state is unknown: coarse longitude bands for the US. */
export function tzFromLng(lng, lat) {
  if (lat > 51 && lng < -130) return "America/Anchorage";
  if (lat < 23 && lng < -150) return "Pacific/Honolulu";
  if (lng < -114.5) return "America/Los_Angeles";
  if (lng < -102) return "America/Denver";
  if (lng < -87.5) return "America/Chicago";
  return "America/New_York";
}
