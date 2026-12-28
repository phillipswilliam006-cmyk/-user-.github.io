#!/usr/bin/env node
// Shows what the page reader sees for one or more page sources and what Claude answers,
// including sessions dropped for missing evidence.  node scripts/debug-page.mjs wharf-ice-rink,canal-park
import { readFile } from "node:fs/promises";
import { loadPage, buildPrompt, askClaude, evidenceFound, findLinks, timeMatchesEvidence } from "./adapters/page.mjs";
import { todayIn } from "./lib/time.mjs";
const ids = (process.argv[2] || "").split(",").filter(Boolean);
const sources = JSON.parse(await readFile(new URL("../config/sources.json", import.meta.url)));
const rinks = JSON.parse(await readFile(new URL("../site/data/rinks.json", import.meta.url)));
for (const m of JSON.parse(await readFile(new URL("../config/rinks.manual.json", import.meta.url)))) { const i = rinks.findIndex((r) => r.id === m.id); if (i >= 0) rinks[i] = { ...rinks[i], ...m }; else rinks.push(m); }
for (const id of ids) {
  const source = sources.find((s) => s.rinkId === id); const rink = rinks.find((r) => r.id === id);
  console.log(`\n================ ${id}`);
  if (!source || !rink) { console.log("no source or rink"); continue; }
  const today = todayIn(rink.tz || "America/New_York");
  let urls = source.urls || [source.url];
  if (source.follow) { const f = []; for (const u of urls) { try { f.push(...await findLinks(u, source.follow, { render: source.render, max: source.followMax || 3 })); } catch (e) { console.log("follow error " + e.message); } } console.log("followed:", f); if (f.length) urls = f; }
  for (const url of urls) {
    try {
      const page = await loadPage(url, { render: source.render && !/\.pdf(\?|$)/i.test(url) });
      console.log(`--- ${url} (${page.kind}${page.text ? ", " + page.text.length + " chars" : ""})`);
      if (page.text) console.log(page.text.replace(/\n{2,}/g, "\n").slice(0, 2500));
      const out = await askClaude({ page, prompt: buildPrompt({ rink, today, days: 14, hint: source.hint }), apiKey: process.env.ANTHROPIC_API_KEY, model: source.model || process.env.RR_MODEL });
      console.log(`>>> page_status=${out.page_status} sessions=${(out.sessions || []).length}`);
      for (const s of (out.sessions || []).slice(0, 6)) console.log(`   ${s.date} ${s.start}-${s.end} ${s.type} | evidence ok=${page.kind !== "text" || evidenceFound(s.evidence, page.text)} time ok=${timeMatchesEvidence(s.start, s.evidence)} | "${s.evidence}"`);
    } catch (e) { console.log(`ERROR ${url}: ${e.message}`); }
  }
}
