// For rinks that publish schedules as ordinary web pages or PDFs. The page is downloaded,
// and Claude (via the Anthropic API) pulls out only the sessions the page actually lists,
// with a short quote from the page as evidence. Sessions whose evidence can't be found in
// the page text are thrown away, so a misread page can't invent ice time.
//
// source config:
//   { "adapter": "page", "urls": ["https://rink.example/public-skating", "https://rink.example/schedule.pdf"],
//     "render": false,      // true = load in a headless browser first (for JavaScript-built pages)
//     "hint": "Rink 2 is the outdoor sheet" }   // optional extra context for this rink
//
// Needs ANTHROPIC_API_KEY. Model defaults to claude-haiku-5-5 (cheap); set RR_MODEL to change.
import { politeFetch, htmlToText } from "../lib/net.mjs";
import { addDays, weekday, WEEKDAYS } from "../lib/time.mjs";

const MAX_CHARS = 60000;

export async function loadPage(url, { fetchImpl, render } = {}) {
  if (render) {
    let pw;
    try { pw = await import("playwright"); } catch { throw new Error("render:true needs playwright installed (see README)"); }
    const browser = await pw.chromium.launch();
    try {
      const page = await browser.newPage({ userAgent: (await import("../lib/net.mjs")).USER_AGENT });
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
      // booking widgets keep the network busy forever, so wait a fixed time for them to draw
      await page.waitForTimeout(8000);
      return { kind: "text", text: (await page.innerText("body")).slice(0, MAX_CHARS), url };
    } finally { await browser.close(); }
  }
  const res = await politeFetch(url, { fetchImpl });
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("pdf") || /\.pdf(\?|$)/i.test(url)) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 20e6) throw new Error("PDF over 20 MB");
    return { kind: "pdf", data: buf.toString("base64"), url };
  }
  return { kind: "text", text: htmlToText(await res.text()).slice(0, MAX_CHARS), url };
}

const TOOL = {
  name: "report_sessions",
  description: "Report the public drop-in ice sessions this rink's schedule lists for the requested dates.",
  input_schema: {
    type: "object",
    properties: {
      page_status: { type: "string", enum: ["ok", "no_schedule_found", "needs_javascript", "rink_closed"], description: "ok if the page shows a usable schedule." },
      sessions: {
        type: "array",
        items: {
          type: "object",
          properties: {
            date: { type: "string", description: "YYYY-MM-DD" },
            start: { type: "string", description: "24-hour HH:MM, rink local time" },
            end: { type: "string", description: "24-hour HH:MM, rink local time" },
            type: { type: "string", enum: ["skate", "snp", "pickup", "freestyle"] },
            title: { type: "string", description: "Session name as the rink writes it" },
            price: { type: "string" },
            notes: { type: "string", description: "Age limits, gear rules, registration needed. Short." },
            evidence: { type: "string", description: "Exact short quote (under 100 characters) copied from the page that shows this session's time." },
          },
          required: ["date", "start", "end", "type", "evidence"],
        },
      },
    },
    required: ["page_status", "sessions"],
  },
};

export function buildPrompt({ rink, today, days, hint }) {
  const end = addDays(today, days);
  const cal = [];
  for (let i = 0; i <= days; i++) { const d = addDays(today, i); cal.push(`${d} ${WEEKDAYS[weekday(d)]}`); }
  return `You are reading the published schedule of ${rink.name} (${[rink.city, rink.st].filter(Boolean).join(", ")}), an ice rink.
Today is ${today} (${WEEKDAYS[weekday(today)]}) in the rink's time zone. List the public drop-in sessions it shows for ${today} through ${end}.

Session types:
- skate: public / open / family / adult / teen / themed skating anyone can buy into
- snp: stick & puck, stick time, stick & shoot
- pickup: pickup, drop-in, open or "public" hockey, rat hockey, shinny
- freestyle: freestyle or figure skating practice ice

Rules:
- Only report sessions the page actually lists. Never guess or fill gaps. If unsure, leave it out.
- Leave out lessons, classes, camps, clinics, leagues, tryouts, games, private rentals and anything marked closed or cancelled.
- If the page gives a weekly or nightly pattern ("Saturdays 1-3pm", "Nightly 5-10 p.m."), expand it onto EVERY matching date in the window where it clearly applies: one session per date. Respect season start/end dates and listed holiday changes or closures.
- Times in 24-hour HH:MM local time, converted exactly from the page (5 p.m. = 17:00, 9:30 PM = 21:30, noon = 12:00). Never shift or round a time. Dates as YYYY-MM-DD from this calendar: ${cal.join(", ")}.
- evidence must be copied word for word from the page, under 100 characters.
- If the page has no schedule (or it is clearly loaded by JavaScript and missing), say so with page_status and return no sessions.${rink.outdoor ? `
- This is a seasonal outdoor rink.${rink.season ? ` Its season runs ${rink.season.from || "?"} to ${rink.season.until || "?"}.` : ""} If the page lists separate skating sessions, report each one. If it only gives daily public skating hours, report each open day's hours as one "skate" session. Leave out days the page says are closed.` : ""}${hint ? `\nNote about this rink: ${hint}` : ""}`;
}

export async function askClaude({ page, prompt, apiKey, model, fetchImpl = globalThis.fetch }) {
  const content = page.kind === "pdf"
    ? [{ type: "document", source: { type: "base64", media_type: "application/pdf", data: page.data } }, { type: "text", text: prompt }]
    : [{ type: "text", text: `<page url="${page.url}">\n${page.text}\n</page>` }, { type: "text", text: prompt }];
  const call = async (forced) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 180000);
    try {
      return await fetchImpl("https://api.anthropic.com/v1/messages", {
        method: "POST",
        signal: ctrl.signal,
        headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({
          model: model || "claude-haiku-5-5",
          max_tokens: 16000,
          tools: [TOOL],
          // some models only allow automatic tool choice; then the prompt asks for the tool instead
          tool_choice: forced ? { type: "tool", name: TOOL.name } : { type: "auto" },
          messages: [{ role: "user", content: forced ? content : [...content, { type: "text", text: `Answer only by calling the ${TOOL.name} tool.` }] }],
        }),
      });
    } finally { clearTimeout(timer); }
  };
  let res = await call(true);
  if (res.status === 400) {
    const t = await res.text();
    if (!/tool_choice/.test(t)) throw new Error(`Anthropic API 400: ${t.slice(0, 300)}`);
    res = await call(false);
  }
  if (!res.ok) throw new Error(`Anthropic API ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const body = await res.json();
  const use = (body.content || []).find((c) => c.type === "tool_use");
  if (!use) throw new Error("model returned no structured result");
  return use.input;
}

const norm = (s) => String(s).toLowerCase().replace(/[\u2013\u2014]/g, "-").replace(/[^a-z0-9:&\-\s]/g, " ").replace(/\s+/g, " ").trim();

/** True when most of the quoted words appear, in order-insensitive form, in the page text. */
export function evidenceFound(evidence, text) {
  const ev = norm(evidence);
  if (!ev) return false;
  const page = norm(text);
  if (page.includes(ev)) return true;
  const words = ev.split(" ").filter((w) => w.length > 1);
  if (!words.length) return false;
  const hits = words.filter((w) => page.includes(w)).length;
  return hits / words.length >= 0.75;
}

/** True when the session's start hour appears in its evidence quote (catches mis-converted times). */
export function timeMatchesEvidence(start, evidence) {
  const h = Number(String(start).split(":")[0]);
  if (!Number.isFinite(h)) return false;
  const ev = String(evidence || "").toLowerCase();
  if (h === 12 && /noon/.test(ev)) return true;
  if (h === 0 && /midnight/.test(ev)) return true;
  const nums = (ev.match(/\d{1,2}(?=\s*(?::|\.|h|am|pm|a\.m|p\.m|-|–|—|to|\s|$))/g) || []).map(Number);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return nums.includes(h12) || (h > 12 && new RegExp(`\\b${h}[:h.]\\d\\d`).test(ev));
}

/** Links on a page whose text (or the text around them) matches `pattern`: monthly PDFs, program pages. */
export async function findLinks(url, pattern, { render, fetchImpl, max = 3 } = {}) {
  const re = new RegExp(pattern, "i");
  let links = [];
  if (render) {
    const pw = await import("playwright");
    const browser = await pw.chromium.launch();
    try {
      const page = await browser.newPage({ userAgent: (await import("../lib/net.mjs")).USER_AGENT });
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
      await page.waitForTimeout(8000);
      links = await page.$$eval("a[href]", (as) => as.map((a) => {
        let ctx = a.innerText || ""; let el = a.parentElement;
        for (let i = 0; i < 3 && el && ctx.length < 120; i++, el = el.parentElement) ctx = el.innerText || ctx;
        return { href: a.href, text: (a.innerText || "").trim(), ctx: ctx.slice(0, 300) };
      }));
    } finally { await browser.close(); }
  } else {
    const res = await politeFetch(url, { fetchImpl });
    const html = await res.text();
    for (const m of html.matchAll(/<a\b[^>]*href=["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
      const text = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      try { links.push({ href: new URL(m[1].replace(/&amp;/g, "&"), url).href, text, ctx: text }); } catch {}
    }
  }
  const seen = new Set();
  return links.filter((l) => /^https?:/.test(l.href) && (re.test(l.text) || re.test(l.ctx) || re.test(l.href)) && !seen.has(l.href) && seen.add(l.href)).slice(0, max).map((l) => l.href);
}

export async function run({ source, rink, today, days = 14, fetchImpl, env = process.env }) {
  const apiKey = env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set");
  let urls = source.urls || (source.url ? [source.url] : []);
  if (!urls.length) throw new Error("page source needs urls");
  if (source.follow) {
    // e.g. "calendar of activities": read the linked monthly PDFs/pages instead of the index page
    const found = [];
    for (const u of urls) { try { found.push(...await findLinks(u, source.follow, { render: source.render, fetchImpl, max: source.followMax || 3 })); } catch {} }
    if (found.length) urls = [...new Set(found)];
  }
  const prompt = buildPrompt({ rink, today, days, hint: source.hint });
  const sessions = [];
  const statuses = [];
  let dropped = 0;
  for (const url of urls) {
    const page = await loadPage(url, { fetchImpl, render: source.render && !/\.pdf(\?|$)/i.test(url) && !(source.follow && source.followRender === false) });
    if (page.kind === "text" && page.text.length < 200) { statuses.push("needs_javascript"); continue; }
    const out = await askClaude({ page, prompt, apiKey, model: source.model || env.RR_MODEL, fetchImpl });
    statuses.push(out.page_status);
    for (const s of out.sessions || []) {
      if (page.kind === "text" && !evidenceFound(s.evidence, page.text)) { dropped++; continue; }
      if (!timeMatchesEvidence(s.start, s.evidence)) { dropped++; continue; }
      const { evidence, ...rest } = s;
      sessions.push({ ...rest, url });
    }
  }
  const note = statuses.includes("ok") ? undefined : statuses.join(", ");
  return { sessions, note, dropped };
}
