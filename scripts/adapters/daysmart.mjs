// DaySmart ("Dash") booking calendars expose a public JSON:API feed of published events.
// Rinks using it have URLs like apps.daysmartrecreation.com/dash/x/#/online/<company>/...
//
// source config:
//   { "adapter": "daysmart", "company": "skatequest",
//     "typeMap": { "8": "skate", "17": "pickup" },   // optional: DaySmart event_type id → our type
//     "resources": ["1"] }                            // optional: only these rink sheets
//
// Without a typeMap each event is classified from its name. Run
//   node scripts/daysmart-types.mjs <company>
// to list a rink's event types and build a typeMap.
import { classify } from "../lib/classify.mjs";
import { wallFromIso, addDays } from "../lib/time.mjs";
import { politeFetch } from "../lib/net.mjs";

const BASE = "https://apps.daysmartrecreation.com/dash/jsonapi/api/v1/events";

export async function fetchDaySmartEvents(company, from, to, { fetchImpl, maxPages = 20 } = {}) {
  const out = [];
  for (let page = 1; page <= maxPages; page++) {
    const q = new URLSearchParams({
      company,
      "filter[start__gte]": from,
      "filter[start__lte]": to,
      "page[size]": "100",
      "page[number]": String(page),
    });
    const res = await politeFetch(`${BASE}?${q}`, { fetchImpl, headers: { accept: "application/vnd.api+json" }, checkRobots: false });
    const body = await res.json();
    const data = Array.isArray(body.data) ? body.data : [];
    out.push(...data);
    const last = Number(body?.meta?.page?.["last-page"] ?? body?.meta?.page?.lastPage ?? page);
    if (!data.length || page >= last) break;
  }
  return out;
}

/** Pulls the fields we need out of one JSON:API event, tolerating naming differences. */
export function readEvent(item) {
  const a = item?.attributes || {};
  const rel = item?.relationships || {};
  const pick = (...keys) => keys.map((k) => a[k]).find((v) => v != null && v !== "");
  return {
    id: String(item?.id ?? ""),
    start: pick("start", "start_date", "starts_at", "start_time"),
    end: pick("end", "end_date", "ends_at", "end_time"),
    name: pick("desc", "name", "title", "description", "event_name") || "",
    publish: a.publish ?? a.published ?? a.is_published ?? true,
    typeId: String(pick("event_type_id", "eventType_id", "type_id") ?? rel.eventType?.data?.id ?? rel.event_type?.data?.id ?? ""),
    resourceId: String(pick("resource_id", "resourceId") ?? rel.resource?.data?.id ?? ""),
  };
}

export async function run({ source, rink, today, days = 14, fetchImpl }) {
  if (!source.company) throw new Error("daysmart source needs a company slug");
  const raw = await fetchDaySmartEvents(source.company, today, addDays(today, days), { fetchImpl });
  const typeMap = source.typeMap || {};
  const resources = source.resources ? source.resources.map(String) : null;
  const sessions = [];
  for (const item of raw) {
    const e = readEvent(item);
    if (e.publish === false || e.publish === 0 || e.publish === "0") continue;
    if (resources && e.resourceId && !resources.includes(e.resourceId)) continue;
    const type = typeMap[e.typeId] || (Object.keys(typeMap).length && source.strictTypes ? null : classify(e.name));
    if (!type) continue;
    const s = wallFromIso(e.start, rink.tz), f = wallFromIso(e.end, rink.tz);
    if (!s || !f) continue;
    sessions.push({
      date: s.date, start: s.time, end: f.time, type,
      title: cleanName(e.name),
      url: source.url || `https://apps.daysmartrecreation.com/dash/x/#/online/${source.company}/calendar`,
    });
  }
  return { sessions, fetched: raw.length };
}

// DaySmart names often carry the date/time ("Public Skate 10/27/26 9:45am-12:00pm"); keep the label.
const cleanName = (n) => String(n).replace(/\s*\d{1,2}\/\d{1,2}(\/\d{2,4})?.*$/, "").trim() || undefined;
