#!/usr/bin/env node
// Lists every distinct event name a DaySmart rink publishes in the next 14 days, grouped by type.
//   node scripts/daysmart-names.mjs capitals
import { fetchDaySmartEvents, readEvent } from "./adapters/daysmart.mjs";
import { addDays, todayIn } from "./lib/time.mjs";
const company = process.argv[2];
const today = todayIn("America/New_York");
const { events, included } = await fetchDaySmartEvents(company, today, addDays(today, 14));
const inc = Object.fromEntries(included.map((r) => [`${r.type}:${r.id}`, r]));
const by = {};
for (const it of events) {
  const e = readEvent(it, inc);
  const k = `${e.typeId} ${e.typeName || ""} publish=${e.publish}`;
  const n = (e.name || "").replace(/\s+/g, " ").trim();
  (by[k] ??= new Map()).set(n, (by[k].get(n) || 0) + 1);
}
const blank = events.find((it) => !readEvent(it, inc).name);
if (blank) console.log("blank-name event relationships:", JSON.stringify(blank.relationships || {}).slice(0, 800));
console.log("included record types:", [...new Set(included.map((r) => r.type))].join(", "));
for (const [k, m] of Object.entries(by)) {
  console.log(`\n== ${k}`);
  for (const [n, c] of [...m].sort((a, b) => b[1] - a[1])) console.log(`  ${c}x ${n}`);
}
