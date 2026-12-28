// DaySmart ("Dash") booking calendars expose a public JSON:API feed of published events.
// Rinks using it have URLs like apps.daysmartrecreation.com/dash/x/#/online/<company>/...
//
// source config:
//   { "adapter": "daysmart", "company": "skatequest",
//     "typeMap": { "8": "skate", "17": "pickup" },   // optional: DaySmart event_type id → our type
//     "resources": ["1"] }                            // optional: only these rink sheets
//
// Without a typeMap each event is classified from its own name, and failing that from the name
// of its DaySmart event type (many rinks leave the event name blank). Run
//   node scripts/daysmart-types.mjs <company>
// to list a rink's event types and build an exact typeMap.
import { classify } from "../lib/classify.mjs";
import { wallFromIso, addDays } from "../lib/time.mjs";
import { politeFetch } from "../lib/net.mjs";

const BASE = "https://apps.daysmartrecreation.com/dash/jsonapi/api/v1/events";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getPage(params, fetchImpl) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await politeFetch(`${BASE}?${new URLSearchParams(params)}`, { fetchImpl, headers: { accept: "application/vnd.api+json" }, checkRobots: false });
      return await res.json();
    } catch (e) {
      if (e.status === 400 && params.include) { // include not supported: try a shorter list, then none
        const parts = params.include.split(",");
        if (parts.length > 1) params = { ...params, include: parts.slice(0, -1).join(",") };
        else { const { include, ...rest } = params; params = rest; }
        attempt--; continue;
      }
      if ((e.status === 429 || e.status >= 500) && attempt < 2) { await sleep(5000 * (attempt + 1)); continue; }
      throw e;
    }
  }
}

/** All published events in the date range, plus the "included" records (event types etc.). */
export async function fetchDaySmartEvents(company, from, to, { fetchImpl, maxPages = 40 } = {}) {
  const events = [];
  const included = [];
  for (let page = 1; page <= maxPages; page++) {
    const body = await getPage({
      company,
      "filter[start__gte]": from,
      "filter[start__lte]": to,
      include: "eventType,homeTeam",
      "page[size]": "100",
      "page[number]": String(page),
    }, fetchImpl);
    const data = Array.isArray(body?.data) ? body.data : [];
    events.push(...data);
    if (Array.isArray(body?.included)) included.push(...body.included);
    const last = Number(body?.meta?.page?.["last-page"] ?? body?.meta?.page?.lastPage ?? page);
    if (!data.length || page >= last) break;
  }
  return { events, included };
}

const relId = (rel) => rel?.data && !Array.isArray(rel.data) ? `${rel.data.type}:${rel.data.id}` : null;

/** Pulls the fields we need out of one JSON:API event, tolerating naming differences. */
export function readEvent(item, includedMap = {}) {
  const a = item?.attributes || {};
  const rel = item?.relationships || {};
  const pick = (...keys) => keys.map((k) => a[k]).find((v) => v != null && v !== "");
  const typeRel = rel.eventType || rel.event_type || rel.type;
  const typeRec = includedMap[relId(typeRel)];
  const teamRec = includedMap[relId(rel.homeTeam || rel.hteam || rel.team)];
  return {
    id: String(item?.id ?? ""),
    start: pick("start", "start_date", "starts_at", "start_time"),
    end: pick("end", "end_date", "ends_at", "end_time"),
    // many rinks leave the event name blank and put the program name ("Stick & Puck") on the home "team"
    name: String(pick("desc", "name", "title", "event_name", "public_name", "summary", "description") || teamRec?.attributes?.name || ""),
    typeName: String(typeRec?.attributes?.name || typeRec?.attributes?.desc || pick("event_type_name", "type_name") || ""),
    publish: a.publish ?? a.published ?? a.is_published ?? true,
    typeId: String(pick("event_type_id", "eventType_id", "type_id") ?? typeRel?.data?.id ?? ""),
    resourceId: String(pick("resource_id", "resourceId") ?? rel.resource?.data?.id ?? ""),
  };
}

export async function run({ source, rink, today, days = 14, fetchImpl }) {
  if (!source.company) throw new Error("daysmart source needs a company slug");
  const { events, included } = await fetchDaySmartEvents(source.company, today, addDays(today, days), { fetchImpl });
  const includedMap = Object.fromEntries(included.map((r) => [`${r.type}:${r.id}`, r]));
  const typeMap = source.typeMap || {};
  const resources = source.resources ? source.resources.map(String) : null;
  const sessions = [];
  for (const item of events) {
    const e = readEvent(item, includedMap);
    if (e.publish === false || e.publish === 0 || e.publish === "0") continue;
    if (resources && e.resourceId && !resources.includes(e.resourceId)) continue;
    let type = typeMap[e.typeId];
    if (!type && !(Object.keys(typeMap).length && source.strictTypes)) type = classify(e.name) || classify(e.typeName);
    if (!type) continue;
    const s = wallFromIso(e.start, rink.tz), f = wallFromIso(e.end, rink.tz);
    if (!s || !f) continue;
    sessions.push({
      date: s.date, start: s.time, end: f.time, type,
      title: cleanName(e.name) || cleanName(e.typeName),
      url: source.url || `https://apps.daysmartrecreation.com/dash/x/#/online/${source.company}/calendar`,
    });
  }
  return { sessions, fetched: events.length };
}

// DaySmart names often carry the date/time ("Public Skate 10/27/26 9:45am-12:00pm"); keep the label.
const cleanName = (n) => String(n || "").replace(/\s*\d{1,2}\/\d{1,2}(\/\d{2,4})?.*$/, "").trim() || undefined;
