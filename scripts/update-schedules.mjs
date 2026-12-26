#!/usr/bin/env node
// Pulls fresh schedules for every rink in config/sources.json and writes
// site/data/sessions/<rinkId>.json plus site/data/status.json.
//
//   node scripts/update-schedules.mjs            normal run (page sources at most once a day)
//   node scripts/update-schedules.mjs --force    re-read everything now
//   node scripts/update-schedules.mjs --only skatequest,cabin-john
//
// Safeguards so the site never shows wrong data with confidence:
//  - every session is validated (dates in range, sane times and durations)
//  - when an update fails, the last good data stays but the rink is marked "stale" after 36 hours
//  - when a page-read suddenly returns far fewer sessions than last time, the new result is held
//    back as "suspect" and the previous data kept, until it repeats on the next run
import { readFile, writeFile, mkdir, readdir, unlink } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeSession, dedupe } from "./lib/validate.mjs";
import { todayIn, addDays, STATE_TZ } from "./lib/time.mjs";
import * as daysmart from "./adapters/daysmart.mjs";
import * as ics from "./adapters/ics.mjs";
import * as page from "./adapters/page.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ADAPTERS = { daysmart, ics, page };
const WINDOW_DAYS = 14;
const PAGE_EVERY_HOURS = 20;
const STALE_HOURS = 36;

const readJson = async (p, d) => { try { return JSON.parse(await readFile(p, "utf8")); } catch { return d; } };
const hoursSince = (iso, now) => (iso ? (now - new Date(iso)) / 3600000 : Infinity);

export async function updateOne({ source, rink, prev, prevStatus, now = new Date(), force = false, adapters = ADAPTERS, fetchImpl, env = process.env }) {
  const adapter = adapters[source.adapter];
  const status = { ...(prevStatus || {}), adapter: source.adapter, lastAttempt: now.toISOString() };
  if (!adapter) return { status: { ...status, state: "error", error: `unknown adapter ${source.adapter}` }, data: prev };
  if (source.disabled) return { status: { ...status, state: "disabled" }, data: prev, skipped: true };
  if (!force && source.adapter === "page" && hoursSince(prevStatus?.lastSuccess, now) < PAGE_EVERY_HOURS) {
    return { status: prevStatus, data: prev, skipped: true };
  }
  const today = todayIn(rink.tz, now);
  // Seasonal (outdoor) rinks: don't spend requests outside their season.
  if (rink.season && !force) {
    if (rink.season.until && today > rink.season.until) {
      return { status: { ...status, state: "off-season", count: 0, error: undefined, note: `season ended ${rink.season.until}` }, data: { rinkId: rink.id, updatedAt: now.toISOString(), adapter: source.adapter, sourceUrl: sourceLink(source), sessions: [] } };
    }
    if (rink.season.from && addDays(today, WINDOW_DAYS) < rink.season.from) {
      return { status: { ...status, state: "off-season", count: 0, error: undefined, note: `season starts ${rink.season.from}` }, data: { rinkId: rink.id, updatedAt: now.toISOString(), adapter: source.adapter, sourceUrl: sourceLink(source), sessions: [] } };
    }
  }
  try {
    let timer;
    const limit = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("timed out after 5 minutes")), 300000); });
    const out = await Promise.race([adapter.run({ source, rink, today, days: WINDOW_DAYS, fetchImpl, env }), limit]).finally(() => clearTimeout(timer));
    const maxMinutes = source.maxMinutes || (rink.outdoor ? 900 : 360);
    const inSeason = (s) => !rink.season || ((!rink.season.from || s.date >= rink.season.from) && (!rink.season.until || s.date <= rink.season.until));
    const sessions = dedupe((out.sessions || []).map((s) => normalizeSession(s, { today, days: WINDOW_DAYS, maxMinutes })).filter((s) => s && inSeason(s)));
    const prevFuture = (prev?.sessions || []).filter((s) => s.date >= today);
    const suspicious = source.adapter === "page" && prevFuture.length >= 6 && sessions.length < prevFuture.length * 0.25 && prevStatus?.state !== "suspect";
    if (suspicious) {
      return { status: { ...status, state: "suspect", error: `got ${sessions.length} sessions, had ${prevFuture.length}; holding previous data until confirmed` }, data: prev };
    }
    const data = { rinkId: rink.id, updatedAt: now.toISOString(), adapter: source.adapter, sourceUrl: sourceLink(source), sessions };
    const state = sessions.length ? "ok" : out.note ? "empty" : "ok";
    return { status: { ...status, state, lastSuccess: now.toISOString(), count: sessions.length, fetched: out.fetched, note: out.note, dropped: out.dropped || undefined, error: undefined }, data };
  } catch (err) {
    const stale = !!prevStatus?.lastSuccess && hoursSince(prevStatus.lastSuccess, now) > STALE_HOURS;
    return { status: { ...status, state: stale ? "stale" : "error", error: String(err.message || err).slice(0, 300) }, data: prev };
  }
}

function sourceLink(s) {
  if (s.link) return s.link;
  if (s.adapter === "daysmart") return s.url || `https://apps.daysmartrecreation.com/dash/x/#/online/${s.company}/calendar`;
  return s.url || (s.urls && s.urls[0]) || undefined;
}

async function pool(items, n, fn) {
  const out = [];
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const force = args.includes("--force");
  const only = (args.find((a) => a.startsWith("--only")) ? args[args.indexOf("--only") + 1] || "" : "").split(",").filter(Boolean);
  const sources = await readJson(path.join(ROOT, "config/sources.json"), []);
  const rinksPath = path.join(ROOT, "site/data/rinks.json");
  const rinks = await readJson(rinksPath, []);
  // Hand-entered rinks (config/rinks.manual.json) always win and appear right away,
  // without waiting for the weekly discovery run.
  const manual = await readJson(path.join(ROOT, "config/rinks.manual.json"), []);
  let rinksChanged = false;
  for (const m of manual) {
    const i = rinks.findIndex((r) => r.id === m.id);
    const merged = i >= 0 ? { ...rinks[i], ...m } : { ...m };
    if (i < 0 || JSON.stringify(rinks[i]) !== JSON.stringify(merged)) { rinksChanged = true; if (i >= 0) rinks[i] = merged; else rinks.push(merged); }
  }
  if (rinksChanged) { rinks.sort((a, b) => a.id.localeCompare(b.id)); await writeFile(rinksPath, JSON.stringify(rinks)); }
  const byId = Object.fromEntries(rinks.map((r) => [r.id, r]));
  const sessDir = path.join(ROOT, "site/data/sessions");
  await mkdir(sessDir, { recursive: true });
  const statusPath = path.join(ROOT, "site/data/status.json");
  const statusFile = await readJson(statusPath, { rinks: {} });
  const now = new Date();
  const todo = sources.filter((s) => !only.length || only.includes(s.rinkId));
  console.log(`Updating ${todo.length} rink sources…`);
  const results = await pool(todo, 4, async (source) => {
    const rink = byId[source.rinkId];
    if (!rink) return { id: source.rinkId, status: { state: "error", error: "rink not in rinks.json" } };
    rink.tz = rink.tz || STATE_TZ[rink.st] || "America/New_York";
    const file = path.join(sessDir, `${rink.id}.json`);
    const prev = await readJson(file, null);
    const r = await updateOne({ source, rink, prev, prevStatus: statusFile.rinks[rink.id], now, force });
    if (r.data && r.data !== prev) await writeFile(file, JSON.stringify(r.data));
    const tag = r.skipped ? "skip" : r.status.state;
    console.log(`  ${tag.padEnd(8)} ${rink.id}${r.status.count != null && !r.skipped ? ` (${r.status.count})` : ""}${r.status.error ? ` — ${r.status.error}` : ""}`);
    return { id: rink.id, status: r.status };
  });
  for (const r of results) statusFile.rinks[r.id] = r.status;
  // forget rinks that no longer have a source
  const live = new Set(sources.map((s) => s.rinkId));
  for (const id of Object.keys(statusFile.rinks)) if (!live.has(id)) delete statusFile.rinks[id];
  for (const f of await readdir(sessDir)) if (f.endsWith(".json") && !live.has(f.slice(0, -5))) await unlink(path.join(sessDir, f));
  statusFile.generatedAt = now.toISOString();
  await writeFile(statusPath, JSON.stringify(statusFile, null, 1));
  const counts = {};
  for (const r of results) counts[r.status.state] = (counts[r.status.state] || 0) + 1;
  const summary = `Rink Radar update: ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(", ")}`;
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY && existsSync(path.dirname(process.env.GITHUB_STEP_SUMMARY))) {
    const rows = results.filter((r) => r.status.state !== "ok").map((r) => `| ${r.id} | ${r.status.state} | ${r.status.error || r.status.note || ""} |`);
    await writeFile(process.env.GITHUB_STEP_SUMMARY, `### ${summary}\n\n${rows.length ? "| Rink | State | Detail |\n|---|---|---|\n" + rows.join("\n") : "All sources OK."}\n`, { flag: "a" });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
