#!/usr/bin/env node
// Lists the event types and sample names a DaySmart rink publishes over the next 14 days,
// so you can write an exact "typeMap" for config/sources.json.
//   node scripts/daysmart-types.mjs skatequest
import { fetchDaySmartEvents, readEvent } from "./adapters/daysmart.mjs";
import { classify } from "./lib/classify.mjs";
import { addDays, todayIn } from "./lib/time.mjs";

const company = process.argv[2];
if (!company) { console.error("usage: node scripts/daysmart-types.mjs <company>"); process.exit(1); }
const today = todayIn("America/New_York");
const { events: items, included } = await fetchDaySmartEvents(company, today, addDays(today, 14));
const inc = Object.fromEntries(included.map((r) => [`${r.type}:${r.id}`, r]));
const byType = {};
for (const it of items) {
  const e = readEvent(it, inc);
  if (e.publish === false) continue;
  const k = e.typeId || "(none)";
  (byType[k] ??= { count: 0, names: new Set(), resources: new Set() });
  byType[k].count++;
  byType[k].names.add((e.name || e.typeName).replace(/\s*\d{1,2}\/\d{1,2}.*$/, ""));
  byType[k].typeName = e.typeName;
  byType[k].resources.add(e.resourceId);
}
console.log(`${items.length} events for "${company}" between ${today} and ${addDays(today, 14)}\n`);
for (const [k, v] of Object.entries(byType)) {
  const names = [...v.names].slice(0, 5);
  console.log(`type ${k} (${v.typeName || "no type name"}): ${v.count} events, sheets ${[...v.resources].join(",")}, guess=${classify(names[0]) || classify(v.typeName) || "-"}\n   e.g. ${names.join(" | ")}`);
}
if (items[0]) console.log("\nFirst raw event attributes (to check field names):\n", JSON.stringify(items[0].attributes, null, 1).slice(0, 1500));
