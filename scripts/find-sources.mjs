#!/usr/bin/env node
// The scaling engine: visits rink websites that don't have a schedule source yet and works out
// how to read them.
//   - DaySmart booking links         → daysmart source (added automatically)
//   - public Google Calendars / .ics → ics source (added automatically)
//   - schedule-looking pages or PDFs → page source (added with --auto-pages, since each costs
//                                      a little Anthropic API usage per day)
// Everything it finds or can't figure out is listed in config/sources.suggested.json.
//
//   node scripts/find-sources.mjs --limit 150 [--auto] [--auto-pages] [--state MD,VA,DC]
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { politeFetch } from "./lib/net.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = async (p, d) => { try { return JSON.parse(await readFile(p, "utf8")); } catch { return d; } };

const SCHEDULE_WORDS = /(public[\s-]*skat|open[\s-]*skat|stick[\s-]*(and|&|n|-)?[\s-]*puck|stick[\s-]*time|pick[\s-]*up|drop[\s-]*in|open[\s-]*hockey|freestyle|schedule|calendar|sessions?)/i;

/** Inspects one page's HTML and returns what it can tell about the rink's schedule system. */
export function detect(html, baseUrl) {
  const found = { daysmart: null, ics: [], pages: [] };
  const ds = html.match(/daysmartrecreation\.com\/dash\/x\/#\/online\/([a-z0-9_-]+)/i) || html.match(/dash\.daysmartrecreation\.com\/#\/online\/([a-z0-9_-]+)/i);
  if (ds) found.daysmart = ds[1].toLowerCase();
  for (const m of html.matchAll(/calendar\.google\.com\/calendar\/(?:u\/\d\/)?embed\?[^"'\s>]*?src=([^&"'\s>]+)/gi)) {
    let id = decodeURIComponent(m[1]);
    // some embeds carry the calendar id base64-encoded
    if (!id.includes("@")) { try { const d = Buffer.from(id, "base64").toString("utf8"); if (/^[\w.%+-]+@[\w.-]+$/.test(d)) id = d; } catch {} }
    found.ics.push(`https://calendar.google.com/calendar/ical/${encodeURIComponent(id)}/public/basic.ics`);
  }
  for (const m of html.matchAll(/href=["']([^"']+\.ics(?:\?[^"']*)?)["']/gi)) found.ics.push(abs(m[1], baseUrl));
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = m[1], text = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (/^(mailto|tel|javascript):/i.test(href)) continue;
    if (SCHEDULE_WORDS.test(text) || SCHEDULE_WORDS.test(href)) {
      const u = abs(href, baseUrl);
      if (u && /^https:/.test(u) && !/facebook|instagram|twitter|x\.com|youtube|tiktok/i.test(u)) found.pages.push(u);
    }
  }
  found.ics = [...new Set(found.ics.filter(Boolean))];
  found.pages = [...new Set(found.pages)].sort((a, b) => score(b) - score(a)).slice(0, 3);
  return found;
}

const abs = (href, base) => { try { return new URL(href, base).href.replace(/^http:/, "https:"); } catch { return null; } };
const score = (u) => (/public|stick|puck|hockey|freestyle/i.test(u) ? 3 : 0) + (/\.pdf/i.test(u) ? 1 : 0) + (/schedule|calendar/i.test(u) ? 1 : 0);

async function main() {
  const args = process.argv.slice(2);
  const get = (k) => { const i = args.indexOf(k); const v = i >= 0 ? args[i + 1] : null; return v && !v.startsWith("--") ? v : null; };
  const limit = Number(get("--limit") || 100);
  const states = (get("--state") || "").toUpperCase().split(",").map((x) => x.trim()).filter((x) => x && x !== "ALL");
  const auto = args.includes("--auto"), autoPages = args.includes("--auto-pages");
  const rinks = await readJson(path.join(ROOT, "site/data/rinks.json"), []);
  const sourcesPath = path.join(ROOT, "config/sources.json");
  const sources = await readJson(sourcesPath, []);
  const suggPath = path.join(ROOT, "config/sources.suggested.json");
  const suggested = await readJson(suggPath, {});
  const have = new Set(sources.map((s) => s.rinkId));
  const todo = rinks.filter((r) => r.website && !have.has(r.id) && !suggested[r.id]?.checked && (!states.length || states.includes(r.st))).slice(0, limit);
  console.log(`Checking ${todo.length} rink websites…`);
  let added = 0;
  for (const r of todo) {
    const entry = { name: r.name, website: r.website, checked: new Date().toISOString().slice(0, 10) };
    try {
      const res = await politeFetch(r.website, { minGapMs: 2000 });
      let found = detect(await res.text(), res.url || r.website);
      // one hop: if the homepage only links to a schedule page, look there for DaySmart/iCal too
      if (!found.daysmart && !found.ics.length && found.pages[0] && !/\.pdf/i.test(found.pages[0])) {
        try { const r2 = await politeFetch(found.pages[0], { minGapMs: 2000 }); const f2 = detect(await r2.text(), found.pages[0]); found = { daysmart: f2.daysmart, ics: f2.ics, pages: found.pages }; } catch {}
      }
      let source = null;
      if (found.daysmart) source = { rinkId: r.id, adapter: "daysmart", company: found.daysmart, auto: true };
      else if (found.ics.length) source = { rinkId: r.id, adapter: "ics", url: found.ics[0], auto: true };
      else if (found.pages.length) source = { rinkId: r.id, adapter: "page", urls: found.pages.slice(0, 2), auto: true };
      entry.found = found;
      entry.proposed = source;
      if (source && (auto && source.adapter !== "page" || autoPages && source.adapter === "page")) { sources.push(source); added++; entry.added = true; }
      console.log(`  ${source ? source.adapter.padEnd(8) : "none    "} ${r.id}`);
    } catch (e) {
      entry.error = String(e.message || e).slice(0, 200);
      console.log(`  error    ${r.id} — ${entry.error}`);
    }
    suggested[r.id] = entry;
  }
  await writeFile(suggPath, JSON.stringify(suggested, null, 1));
  if (added) await writeFile(sourcesPath, JSON.stringify(sources, null, 1));
  console.log(`Done. ${added} sources added to config/sources.json; details in config/sources.suggested.json`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main().catch((e) => { console.error(e); process.exit(1); });
