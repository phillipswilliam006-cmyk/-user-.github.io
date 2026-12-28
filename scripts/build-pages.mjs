#!/usr/bin/env node
// Builds the parts of the site that search engines and calendar apps read, from the data the
// updater just saved. Runs after every schedule update (see .github/workflows/update.yml).
//
//   site/rinks/<id>.html            one page per tracked rink, with real times written in
//   site/rinks/index.html           directory of every tracked rink
//   site/near/<region>/<type>.html  e.g. "Stick & puck near the DC area this week"
//   site/feeds/<id>.ics             calendar feed per rink (subscribe once, updates itself)
//   site/feeds/<region>-<type>.ics  calendar feed per area + session type
//   site/sitemap.xml, site/robots.txt
//
//   RR_SITE_URL=https://you.github.io/rink-radar/ node scripts/build-pages.mjs
import { readFile, writeFile, mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { todayIn, addDays, weekday } from "./lib/time.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = path.join(ROOT, "site");
const readJson = async (p, d) => { try { return JSON.parse(await readFile(p, "utf8")); } catch { return d; } };

export const TYPES = [
  { id: "skate", slug: "public-skate", name: "Public Skate", plural: "Public skating", color: "#3d8bff" },
  { id: "snp", slug: "stick-and-puck", name: "Stick & Puck", plural: "Stick & puck", color: "#e0475b" },
  { id: "pickup", slug: "pickup-hockey", name: "Pickup Hockey", plural: "Pickup hockey", color: "#22a874" },
  { id: "freestyle", slug: "freestyle", name: "Freestyle", plural: "Freestyle ice", color: "#8a6cf0" },
];
const TYPE = Object.fromEntries(TYPES.map((t) => [t.id, t]));
const DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const okUrl = (u) => (typeof u === "string" && /^https:\/\/[^\s<>"]+$/.test(u) ? u : "");
const toMin = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const fmt = (t) => { const m = toMin(t), h = Math.floor(m / 60) % 24, mm = m % 60; return `${h % 12 || 12}${mm ? ":" + String(mm).padStart(2, "0") : ""} ${h < 12 ? "AM" : "PM"}`; };
const dayLabel = (d) => { const [y, m, dd] = d.split("-").map(Number); return `${DOW[weekday(d)]}, ${MON[m - 1]} ${dd}`; };
const miles = (a, b) => { const R = 3958.8, r = (x) => (x * Math.PI) / 180, dl = r(b.lat - a.lat), dg = r(b.lng - a.lng); const x = Math.sin(dl / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dg / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
const where = (r) => [r.city, r.st].filter(Boolean).join(", ");

/* ---------- HTML shell shared by every generated page ---------- */
export function shell({ title, description, canonical, up, body, jsonld, siteUrl = "" }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${canonical ? `<link rel="canonical" href="${esc(canonical)}">\n<meta property="og:url" content="${esc(canonical)}">` : ""}
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="${esc(siteUrl ? siteUrl + "og.png" : up + "og.png")}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#16171a">
<link rel="icon" href="${up}icon-192.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@300;400;600;700;800&family=Barlow:wght@400;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="${up}style.css">
${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, "\\u003c")}</script>` : ""}
</head>
<body class="static">
<div class="arena" aria-hidden="true"></div>
<header class="top"><div class="wrap topin">
  <a class="brand" href="${up}index.html"><span class="word">RINK<b>RADAR</b></span></a>
  <nav class="topnav" aria-label="Main"><a href="${up}index.html">Home</a><a href="${up}rinks/index.html">Rinks</a></nav>
</div></header>
<main class="wrap staticmain">
${body}
</main>
<footer><div class="wrap">
  <p><b>Rink Radar</b> collects public ice times from each rink's own published schedule and re-checks them every few hours. Times can change for holidays, tournaments and rentals, so confirm with the rink before you go.</p>
  <p>Rink locations © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors.</p>
</div></footer>
<script src="${up}config.js"></script><script src="${up}analytics.js"></script>
</body>
</html>
`;
}

function sessionCard(s, rink, { showRink = true, up = "../" } = {}) {
  const t = TYPE[s.type];
  const title = s.title && s.title.toLowerCase() !== t.name.toLowerCase() ? s.title : "";
  const link = okUrl(s.url);
  return `<article class="card" style="--c:${t.color}">
  <div class="clock"><b>${esc(fmt(s.start).replace(/ (AM|PM)/, ""))}<small>${fmt(s.start).slice(-2)}</small></b><span>to ${esc(fmt(s.end))}</span></div>
  <div class="body">
    <div class="row1"><span class="badge"><span>${t.name}</span></span>${rink.outdoor ? `<span class="out"><span>Outdoor</span></span>` : ""}${title ? `<span class="sub">${esc(title)}</span>` : ""}${s.price ? `<span class="price">${esc(s.price)}</span>` : ""}</div>
    ${showRink ? `<h3><a class="plain" href="${up}rinks/${esc(rink.id)}.html">${esc(rink.name)}</a></h3>` : ""}
    <p class="meta">${showRink && where(rink) ? `<span>${esc(where(rink))}</span>` : ""}${s.notes ? `<span>${esc(s.notes)}</span>` : ""}</p>
    ${link ? `<div class="acts"><a class="btn primary" href="${esc(link)}" rel="noopener" data-out><span>Rink schedule ↗</span></a></div>` : ""}
  </div></article>`;
}

function groupByDay(items, render) {
  let out = "", last = "";
  for (const it of items) {
    if (it.s.date !== last) { out += `<h2 class="dayhead">${esc(dayLabel(it.s.date))}</h2>`; last = it.s.date; }
    out += render(it);
  }
  return out;
}

function icsEscape(s) { return String(s ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n"); }
function icsFold(line) { const out = []; let s = line; while (s.length > 74) { out.push(s.slice(0, 74)); s = " " + s.slice(74); } out.push(s); return out.join("\r\n"); }

/** iCalendar feed. Times are the rink's own wall clock with its time zone named. */
export function buildIcs({ name, items, siteUrl }) {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Rink Radar//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsEscape(name)}`, "X-WR-TIMEZONE:America/New_York", "REFRESH-INTERVAL;VALUE=DURATION:PT6H", "X-PUBLISHED-TTL:PT6H"];
  for (const { s, rink } of items) {
    const tz = rink.tz || "America/New_York";
    const d = s.date.replace(/-/g, "");
    let endDate = s.date;
    if (toMin(s.end) <= toMin(s.start)) endDate = addDays(s.date, 1);
    const t = TYPE[s.type];
    lines.push("BEGIN:VEVENT",
      `UID:${rink.id}-${d}-${s.start.replace(":", "")}-${s.type}@rinkradar`,
      `DTSTAMP:${stamp}`,
      `DTSTART;TZID=${tz}:${d}T${s.start.replace(":", "")}00`,
      `DTEND;TZID=${tz}:${endDate.replace(/-/g, "")}T${s.end.replace(":", "")}00`,
      `SUMMARY:${icsEscape(`${t.name} · ${rink.name}`)}`,
      `LOCATION:${icsEscape([rink.name, rink.addr, where(rink)].filter(Boolean).join(", "))}`,
      `DESCRIPTION:${icsEscape(`${s.title || t.name}${s.price ? " · " + s.price : ""}. Confirm with the rink before you go.${okUrl(s.url) ? " " + s.url : ""}${siteUrl ? " Found on Rink Radar: " + siteUrl : ""}`)}`,
      ...(okUrl(s.url) ? [`URL:${s.url}`] : []),
      "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(icsFold).join("\r\n") + "\r\n";
}

function subscribeLinks(feedPath, href, siteUrl) {
  const abs = siteUrl ? new URL(feedPath, siteUrl).href : "";
  const webcal = abs ? abs.replace(/^https?:/, "webcal:") : "";
  return `<div class="subscribe"><b>Get these in your calendar.</b> Subscribe once and new times appear automatically.
  <div class="acts">${abs ? `<a class="btn primary" href="https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}" rel="noopener"><span>Google Calendar</span></a><a class="btn" href="${esc(webcal)}"><span>Apple / Outlook</span></a>` : ""}<a class="btn" href="${esc(href)}" data-feed><span>.ics link</span></a></div></div>`;
}

export async function build({ siteUrl = process.env.RR_SITE_URL || "", now = new Date(), site = SITE, root = ROOT } = {}) {
  const SITE = site, ROOT = root;
  if (siteUrl && !siteUrl.endsWith("/")) siteUrl += "/";
  const rinks = await readJson(path.join(SITE, "data/rinks.json"), []);
  const byId = Object.fromEntries(rinks.map((r) => [r.id, r]));
  const regions = await readJson(path.join(ROOT, "config/regions.json"), []);
  const sessDir = path.join(SITE, "data/sessions");
  const files = {};
  try { for (const f of await readdir(sessDir)) if (f.endsWith(".json")) { const j = await readJson(path.join(sessDir, f), null); if (j && byId[j.rinkId]) files[j.rinkId] = j; } } catch {}
  const today = todayIn("America/New_York", now);
  const weekEnd = addDays(today, 7);

  for (const dir of ["rinks", "near", "feeds"]) { await rm(path.join(SITE, dir), { recursive: true, force: true }); await mkdir(path.join(SITE, dir), { recursive: true }); }
  const urls = [""];
  const pageRinks = rinks.filter((r) => files[r.id] || r.outdoor || r.season).sort((a, b) => a.name.localeCompare(b.name));

  /* rink pages + rink feeds */
  for (const r of pageRinks) {
    const f = files[r.id];
    const items = (f?.sessions || []).filter((s) => s.date >= today).map((s) => ({ s, rink: r }));
    await writeFile(path.join(SITE, "feeds", `${r.id}.ics`), buildIcs({ name: `${r.name} · Rink Radar`, items, siteUrl }));
    const typesHere = TYPES.filter((t) => items.some((i) => i.s.type === t.id)).map((t) => t.plural.toLowerCase());
    const title = `${r.name} public skate & stick and puck schedule | Rink Radar`;
    const description = `${r.name}${where(r) ? " in " + where(r) : ""}: ${typesHere.length ? typesHere.join(", ") : "public ice"} times for the next two weeks, pulled from the rink's own schedule and updated every few hours.`;
    const canonical = siteUrl ? `${siteUrl}rinks/${r.id}.html` : "";
    const checked = f?.updatedAt ? new Date(f.updatedAt) : null;
    const body = `
<p class="crumbs"><a href="index.html">All rinks</a> / ${esc(where(r) || "Rink")}</p>
<h1 class="pagetitle">${esc(r.name)}</h1>
<p class="lead">${[r.addr, where(r)].filter(Boolean).map(esc).join(", ")}${r.outdoor ? " · Outdoor rink" : ""}${r.season?.until ? ` · Season through ${esc(dayLabel(r.season.until).replace(/^\w+, /, ""))}` : ""}</p>
<div class="acts top-acts">${okUrl(r.website) ? `<a class="btn" href="${esc(r.website)}" rel="noopener" data-out><span>Rink website ↗</span></a>` : ""}<a class="btn" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([r.name, r.addr, where(r)].filter(Boolean).join(", "))}" rel="noopener"><span>Directions ↗</span></a><a class="btn" href="../index.html?ll=${r.lat.toFixed(3)},${r.lng.toFixed(3)}&r=15"><span>Rinks near here</span></a></div>
${r.outdoor ? `<p class="note wx">Outdoor rink: rain, snow or warm weather can close it. Check with the rink before you go.</p>` : ""}
${items.length ? `<p class="sub">${items.length} upcoming session${items.length === 1 ? "" : "s"}${checked ? ` · checked ${esc(checked.toISOString().slice(0, 16).replace("T", " "))} UTC` : ""}</p>${groupByDay(items, (i) => sessionCard(i.s, r, { showRink: false }))}`
  : `<div class="empty"><h3>No times listed right now</h3><p>${f ? "The rink's schedule doesn't show public sessions for the next two weeks." : "We don't read this rink's schedule automatically yet."} Check the rink's own website.</p></div>`}
${f ? subscribeLinks(`feeds/${r.id}.ics`, `../feeds/${r.id}.ics`, siteUrl) : ""}`;
    const jsonld = { "@context": "https://schema.org", "@type": "IceRink", name: r.name, url: canonical || undefined,
      address: r.addr || r.city ? { "@type": "PostalAddress", streetAddress: r.addr, addressLocality: r.city, addressRegion: r.st, addressCountry: "US" } : undefined,
      geo: { "@type": "GeoCoordinates", latitude: r.lat, longitude: r.lng }, sameAs: okUrl(r.website) || undefined };
    await writeFile(path.join(SITE, "rinks", `${r.id}.html`), shell({ title, description, canonical, up: "../", body, jsonld, siteUrl }));
    urls.push(`rinks/${r.id}.html`);
  }

  /* rink directory */
  const byState = {};
  for (const r of pageRinks) (byState[r.st || "Other"] ??= []).push(r);
  const dirBody = `<h1 class="pagetitle">Rinks on Rink Radar</h1>
<p class="lead">${pageRinks.length} rinks with public ice times collected from their own schedules.</p>
${Object.keys(byState).sort().map((st) => `<h2 class="dayhead">${esc(st)}</h2><ul class="rinklinks">${byState[st].map((r) => `<li><a href="${esc(r.id)}.html">${esc(r.name)}</a><span>${esc(r.city || "")}${r.outdoor ? " · outdoor" : ""}</span></li>`).join("")}</ul>`).join("")}`;
  await writeFile(path.join(SITE, "rinks", "index.html"), shell({ title: "Ice rinks with public skating and stick & puck times | Rink Radar", description: `Public skate, stick & puck, pickup hockey and freestyle times at ${pageRinks.length} ice rinks, updated automatically.`, canonical: siteUrl ? `${siteUrl}rinks/index.html` : "", up: "../", body: dirBody, siteUrl }));
  urls.push("rinks/index.html");

  /* area pages + feeds: one per region × type, plus outdoor and "all" */
  for (const g of regions) {
    await mkdir(path.join(SITE, "near", g.id), { recursive: true });
    const near = rinks.filter((r) => files[r.id] && miles(g, r) <= g.radius);
    const all = near.flatMap((r) => files[r.id].sessions.filter((s) => s.date >= today && s.date <= weekEnd).map((s) => ({ s, rink: r, dist: miles(g, r) })))
      .sort((a, b) => (a.s.date + a.s.start).localeCompare(b.s.date + b.s.start) || a.dist - b.dist);
    const variants = [
      ...TYPES.map((t) => ({ slug: t.slug, label: t.plural, items: all.filter((i) => i.s.type === t.id), feedName: `${t.plural} · ${g.name}` })),
      { slug: "outdoor-rinks", label: "Outdoor skating", items: all.filter((i) => i.rink.outdoor), feedName: `Outdoor rinks · ${g.name}` },
      { slug: "index", label: "Public ice times", items: all, feedName: `All public ice · ${g.name}` },
    ];
    if (!all.length) continue; // don't publish empty area pages
    const navLinks = variants.map((v) => `<a href="${v.slug}.html">${esc(v.label)}</a>`).join("");
    for (const v of variants) {
      const feedFile = `${g.id}-${v.slug === "index" ? "all" : v.slug}.ics`;
      await writeFile(path.join(SITE, "feeds", feedFile), buildIcs({ name: `${v.feedName} · Rink Radar`, items: v.items, siteUrl }));
      const title = `${v.label} near ${g.short} this week | Rink Radar`;
      const description = `${v.label} times at ${new Set(v.items.map((i) => i.rink.id)).size} rinks near ${g.short} for the next 7 days, pulled from each rink's schedule and updated every few hours.`;
      const body = `<p class="crumbs">${esc(g.name)}</p>
<h1 class="pagetitle">${esc(v.label)} near ${esc(g.short)}</h1>
<p class="lead">The next 7 days at every rink we track within ${g.radius} miles, soonest first.</p>
<nav class="areanav">${navLinks}</nav>
${v.items.length ? groupByDay(v.items, (i) => sessionCard(i.s, i.rink, { up: "../../" })) : `<div class="empty"><h3>Nothing listed this week</h3><p>Try another session type.</p></div>`}
${subscribeLinks(`feeds/${feedFile}`, `../../feeds/${feedFile}`, siteUrl)}`;
      await writeFile(path.join(SITE, "near", g.id, `${v.slug}.html`), shell({ title, description, canonical: siteUrl ? `${siteUrl}near/${g.id}/${v.slug}.html` : "", up: "../../", body, siteUrl }));
      urls.push(`near/${g.id}/${v.slug}.html`);
    }
  }

  /* sitemap + robots */
  if (siteUrl) {
    const lastmod = now.toISOString().slice(0, 10);
    await writeFile(path.join(SITE, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${esc(siteUrl + u)}</loc><lastmod>${lastmod}</lastmod></url>`).join("\n")}\n</urlset>\n`);
  }
  // Give the homepage's share preview the site's full address (social networks require it).
  if (siteUrl) {
    const ip = path.join(SITE, "index.html");
    try {
      const h = await readFile(ip, "utf8");
      let h2 = h.replace(/<meta property="og:image" content="[^"]*">/, `<meta property="og:image" content="${siteUrl}og.png">`);
      if (!/property="og:url"/.test(h2)) h2 = h2.replace('<meta property="og:type"', `<meta property="og:url" content="${siteUrl}">\n<link rel="canonical" href="${siteUrl}">\n<meta property="og:type"`);
      if (h2 !== h) await writeFile(ip, h2);
    } catch {}
  }
  await writeFile(path.join(SITE, "robots.txt"), `User-agent: *\nAllow: /\nDisallow: /status.html\n${siteUrl ? `Sitemap: ${siteUrl}sitemap.xml\n` : ""}`);
  return { rinkPages: pageRinks.length, pages: urls.length };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  build().then((r) => console.log(`Built ${r.rinkPages} rink pages, ${r.pages} pages in the sitemap`)).catch((e) => { console.error(e); process.exit(1); });
}
