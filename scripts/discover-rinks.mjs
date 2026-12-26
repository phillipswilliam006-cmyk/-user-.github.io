#!/usr/bin/env node
// Builds site/data/rinks.json: every named ice rink in OpenStreetMap for the chosen countries,
// merged with hand-maintained entries in config/rinks.manual.json (which win on conflicts and
// keep their ids, so schedule sources never break).
//
//   node scripts/discover-rinks.mjs                 (United States)
//   node scripts/discover-rinks.mjs --countries US,CA
//
// Rink data © OpenStreetMap contributors (ODbL). The site credits this in its footer.
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { STATE_TZ, tzFromLng } from "./lib/time.mjs";
import { USER_AGENT } from "./lib/net.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OVERPASS = process.env.RR_OVERPASS || "https://overpass-api.de/api/interpreter";

export function overpassQuery(country) {
  return `[out:json][timeout:300];
area["ISO3166-1"="${country}"][admin_level=2]->.c;
nwr["leisure"="ice_rink"]["name"](area.c);
out center tags;`;
}

const STATE_NAMES = { alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO", connecticut: "CT", delaware: "DE", "district of columbia": "DC", florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA", kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS", missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND", ohio: "OH", oklahoma: "OK", oregon: "OR", pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC", "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT", virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY" };

const slug = (s) => String(s).toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-").slice(0, 60);

/** One Overpass element → a rink record, or null if it isn't something people can skate at. */
export function toRink(el) {
  const t = el.tags || {};
  const lat = el.lat ?? el.center?.lat, lng = el.lon ?? el.center?.lon;
  if (lat == null || lng == null || !t.name) return null;
  if (["private", "no"].includes(t.access)) return null;
  if (/\b(curling|bandy)\b/i.test(t.sport || "") && !/hockey|skating/i.test(t.sport || "")) return null;
  let st = (t["addr:state"] || "").trim();
  if (st.length > 2) st = STATE_NAMES[st.toLowerCase()] || "";
  st = st.toUpperCase();
  const indoor = t.indoor === "yes" || t.covered === "yes" || (t.building && t.building !== "no") || el.type !== "node" && t.building != null;
  const website = t.website || t["contact:website"] || t.url || undefined;
  return {
    id: `${slug(t.name)}-${el.type[0]}${el.id}`,
    osm: `${el.type}/${el.id}`,
    name: t.name.trim(),
    lat: Number(lat.toFixed(5)), lng: Number(lng.toFixed(5)),
    addr: [t["addr:housenumber"], t["addr:street"]].filter(Boolean).join(" ") || undefined,
    city: t["addr:city"] || undefined,
    st: st || undefined,
    website: website && /^https?:\/\//.test(website) ? website.replace(/^http:/, "https:") : undefined,
    indoor: indoor || undefined,
    outdoor: !indoor && (t.indoor === "no" || t.covered === "no" || el.type === "node" && !t.building) ? true : undefined,
    seasonal: t.seasonal && t.seasonal !== "no" ? true : undefined,
    tz: STATE_TZ[st] || tzFromLng(lng, lat),
  };
}

const miles = (a, b) => {
  const R = 3958.8, r = (x) => (x * Math.PI) / 180;
  const dl = r(b.lat - a.lat), dg = r(b.lng - a.lng);
  const x = Math.sin(dl / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dg / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};
const words = (s) => new Set(String(s).toLowerCase().replace(/\b(the|ice|rink|arena|center|centre|of|and)\b/g, " ").split(/\W+/).filter((w) => w.length > 2));
const similar = (a, b) => { const A = words(a), B = words(b); let n = 0; for (const w of A) if (B.has(w)) n++; return n >= 1 && n / Math.min(A.size || 1, B.size || 1) >= 0.5; };

/** Merges OSM rinks with manual ones. A manual rink absorbs the OSM duplicate within ~0.5 mi with a similar name. */
export function mergeRinks(osmRinks, manual) {
  const out = new Map();
  const taken = new Set();
  for (const m of manual) {
    const dup = osmRinks.find((o) => !taken.has(o.id) && miles(o, m) < 0.5 && similar(o.name, m.name));
    if (dup) taken.add(dup.id);
    out.set(m.id, { ...(dup || {}), ...m, osm: dup?.osm || m.osm, tz: m.tz || dup?.tz || STATE_TZ[m.st] || tzFromLng(m.lng, m.lat) });
  }
  // drop OSM duplicates of each other (same name within 0.3 mi, e.g. building + rink area)
  const kept = [];
  for (const o of osmRinks) {
    if (taken.has(o.id)) continue;
    if (kept.some((k) => miles(k, o) < 0.3 && similar(k.name, o.name))) continue;
    kept.push(o);
  }
  for (const o of kept) if (!out.has(o.id)) out.set(o.id, o);
  return [...out.values()].map((r) => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined))).sort((a, b) => a.id.localeCompare(b.id));
}

async function main() {
  const i = process.argv.indexOf("--countries");
  const countries = (i > 0 ? process.argv[i + 1] : "US").split(",");
  const all = [];
  for (const c of countries) {
    console.log(`Querying OpenStreetMap for ice rinks in ${c}…`);
    const res = await fetch(OVERPASS, { method: "POST", headers: { "user-agent": USER_AGENT, "content-type": "application/x-www-form-urlencoded" }, body: "data=" + encodeURIComponent(overpassQuery(c)) });
    if (!res.ok) throw new Error(`Overpass ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const els = (await res.json()).elements || [];
    const rinks = els.map(toRink).filter(Boolean);
    console.log(`  ${els.length} elements → ${rinks.length} rinks`);
    all.push(...rinks);
  }
  const manual = JSON.parse(await readFile(path.join(ROOT, "config/rinks.manual.json"), "utf8"));
  const merged = mergeRinks(all, manual);
  await writeFile(path.join(ROOT, "site/data/rinks.json"), JSON.stringify(merged));
  console.log(`Wrote ${merged.length} rinks to site/data/rinks.json`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main().catch((e) => { console.error(e); process.exit(1); });
