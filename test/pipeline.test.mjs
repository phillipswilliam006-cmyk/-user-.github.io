import { test } from "node:test";
import assert from "node:assert/strict";
import { classify } from "../scripts/lib/classify.mjs";
import { normalizeSession, dedupe } from "../scripts/lib/validate.mjs";
import { wallFromIso, addDays, todayIn } from "../scripts/lib/time.mjs";
import { parseRobots, htmlToText } from "../scripts/lib/net.mjs";
import { parseIcs, expand } from "../scripts/adapters/ics.mjs";
import * as daysmart from "../scripts/adapters/daysmart.mjs";
import * as page from "../scripts/adapters/page.mjs";
import { updateOne } from "../scripts/update-schedules.mjs";
import { toRink, mergeRinks } from "../scripts/discover-rinks.mjs";
import { parseGazetteer } from "../scripts/build-zips.mjs";
import { detect } from "../scripts/find-sources.mjs";

const RINK = { id: "test-rink", name: "Test Ice Arena", city: "Rockville", st: "MD", tz: "America/New_York" };
const TODAY = "2027-01-04"; // a Monday

/* fake fetch: routes by URL substring; robots.txt is always empty */
function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    calls.push({ url: String(url), opts });
    if (String(url).endsWith("/robots.txt")) return new Response("", { status: 404 });
    for (const [k, v] of Object.entries(routes)) if (String(url).includes(k)) return typeof v === "function" ? v(url, opts) : v.clone();
    return new Response("not found", { status: 404 });
  };
  fn.calls = calls;
  return fn;
}

test("classify recognizes the four session types and rejects programs", () => {
  assert.equal(classify("Adult Stick & Puck"), "snp");
  assert.equal(classify("Stick N Puck (18+)"), "snp");
  assert.equal(classify("Stick Time - Rink 2"), "snp");
  assert.equal(classify("Stick n Shoot-Afternoon"), "snp");
  assert.equal(classify("Public shared with Camp"), "skate");
  assert.equal(classify("Winter FUN Camp (Monday 12/28)"), null);
  assert.equal(classify("Adult Pick-Up Hockey"), "pickup");
  assert.equal(classify("Open Hockey 18+"), "pickup");
  assert.equal(classify("Rat Hockey"), "pickup");
  assert.equal(classify("Freestyle - Senior"), "freestyle");
  assert.equal(classify("Public Skate"), "skate");
  assert.equal(classify("Family Skate"), "skate");
  assert.equal(classify("Cosmic Skate"), "skate");
  assert.equal(classify("Public Session"), "skate");
  assert.equal(classify("Learn to Skate Level 2"), null);
  assert.equal(classify("Youth Hockey League"), null);
  assert.equal(classify("Private Rental"), null);
  assert.equal(classify("Public Skate - CANCELLED"), null);
  assert.equal(classify("Zamboni"), null);
});

test("normalizeSession validates and fixes times", () => {
  assert.deepEqual(normalizeSession({ date: "2027-01-05", start: "1pm", end: "2:30 PM", type: "skate" }, { today: TODAY }), { date: "2027-01-05", start: "13:00", end: "14:30", type: "skate", title: undefined, price: undefined, notes: undefined, url: undefined });
  assert.equal(normalizeSession({ date: "2027-01-05", start: "12:00", end: "12:05", type: "skate" }, { today: TODAY }), null, "too short");
  assert.equal(normalizeSession({ date: "2026-12-01", start: "12:00", end: "13:00", type: "skate" }, { today: TODAY }), null, "in the past");
  assert.equal(normalizeSession({ date: "2027-03-01", start: "12:00", end: "13:00", type: "skate" }, { today: TODAY }), null, "beyond window");
  assert.equal(normalizeSession({ date: "2027-01-05", start: "12:00", end: "13:00", type: "lesson" }, { today: TODAY }), null, "bad type");
  assert.equal(normalizeSession({ date: "2027-01-05", start: "23:00", end: "00:20", type: "pickup" }, { today: TODAY }).end, "00:20", "overnight ok");
  assert.equal(normalizeSession({ date: "2027-01-05", start: "12:00", end: "13:00", type: "skate", url: "javascript:alert(1)" }, { today: TODAY }).url, undefined);
  const d = dedupe([{ date: "2027-01-05", start: "13:00", end: "14:00", type: "skate" }, { date: "2027-01-05", start: "09:00", end: "10:00", type: "snp" }, { date: "2027-01-05", start: "13:00", end: "14:00", type: "skate" }]);
  assert.equal(d.length, 2);
  assert.equal(d[0].start, "09:00");
});

test("time helpers", () => {
  assert.deepEqual(wallFromIso("2027-01-05T13:00:00-05:00", "America/New_York"), { date: "2027-01-05", time: "13:00" });
  assert.deepEqual(wallFromIso("2027-01-05T18:00:00Z", "America/New_York"), { date: "2027-01-05", time: "13:00" });
  assert.deepEqual(wallFromIso("2027-07-05T18:00:00Z", "America/Chicago"), { date: "2027-07-05", time: "13:00" });
  assert.equal(addDays("2026-12-30", 3), "2027-01-02");
  assert.equal(todayIn("America/New_York", new Date("2027-01-05T03:00:00Z")), "2027-01-04");
});

test("robots.txt and HTML text extraction", () => {
  const rules = parseRobots("User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nDisallow: /private\nAllow: /private/schedule\n");
  assert.deepEqual(rules, [{ path: "/private", allow: false }, { path: "/private/schedule", allow: true }]);
  const t = htmlToText("<html><head><title>x</title></head><body><script>bad()</script><table><tr><td>Sat</td><td>1:00&nbsp;-&nbsp;3:00 PM</td></tr></table><p>Stick &amp; Puck</p></body></html>");
  assert.match(t, /Sat \| 1:00 - 3:00 PM/);
  assert.match(t, /Stick & Puck/);
  assert.doesNotMatch(t, /bad\(\)/);
});

const ICS = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
DTSTART;TZID=America/New_York:20261205T130000
DTEND;TZID=America/New_York:20261205T150000
RRULE:FREQ=WEEKLY;BYDAY=SA,SU;UNTIL=20270331T000000Z
EXDATE;TZID=America/New_York:20270109T130000
SUMMARY:Public Skate
END:VEVENT
BEGIN:VEVENT
DTSTART:20270106T170000Z
DTEND:20270106T182000Z
SUMMARY:Adult Stick & Puck
END:VEVENT
BEGIN:VEVENT
DTSTART:20270107T170000Z
DTEND:20270107T182000Z
SUMMARY:Stick & Puck
STATUS:CANCELLED
END:VEVENT
BEGIN:VEVENT
DTSTART:20270108T230000Z
DTEND:20270109T000000Z
SUMMARY:Learn to Skate
END:VEVENT
END:VCALENDAR`;

test("ics: parses, expands weekly rules, honors EXDATE, converts UTC, drops cancelled", async () => {
  const evs = parseIcs(ICS);
  assert.equal(evs.length, 3);
  const occ = expand(evs[0], "America/New_York", TODAY, addDays(TODAY, 14));
  assert.deepEqual(occ.map((o) => o.date), ["2027-01-10", "2027-01-16", "2027-01-17"], "Jan 9 excluded");
  assert.equal(occ[0].end, "15:00");
  const f = fakeFetch({ "cal.ics": new Response(ICS) });
  const out = await (await import("../scripts/adapters/ics.mjs")).run({ source: { url: "https://x.test/cal.ics" }, rink: RINK, today: TODAY, days: 14, fetchImpl: f });
  const snp = out.sessions.filter((s) => s.type === "snp");
  assert.equal(snp.length, 1);
  assert.deepEqual([snp[0].date, snp[0].start, snp[0].end], ["2027-01-06", "12:00", "13:20"]);
  assert.ok(!out.sessions.some((s) => /Learn/.test(s.title)));
});

test("daysmart: pages through JSON:API, skips unpublished, maps types", async () => {
  const page1 = { data: [
    { id: "1", attributes: { start: "2027-01-05T12:00:00-05:00", end: "2027-01-05T13:20:00-05:00", desc: "Stick & Puck 1/5/27 12:00pm", publish: true, event_type_id: 17 } },
    { id: "2", attributes: { start: "2027-01-05T15:00:00-05:00", end: "2027-01-05T16:00:00-05:00", desc: "Private Ice", publish: false, event_type_id: 3 } },
  ], meta: { page: { "last-page": 2 } } };
  const page2 = { data: [
    { id: "3", attributes: { start: "2027-01-06T19:00:00-05:00", end: "2027-01-06T20:30:00-05:00", desc: "Public Session", publish: true, event_type_id: 8 } },
    { id: "4", attributes: { start: "2027-01-06T21:00:00-05:00", end: "2027-01-06T22:00:00-05:00", desc: "Mite Practice", publish: true, event_type_id: 2 } },
  ], meta: { page: { "last-page": 2 } } };
  const f = fakeFetch({ "page%5Bnumber%5D=1": new Response(JSON.stringify(page1)), "page%5Bnumber%5D=2": new Response(JSON.stringify(page2)) });
  const out = await daysmart.run({ source: { company: "testrink", typeMap: { 8: "skate" } }, rink: RINK, today: TODAY, days: 14, fetchImpl: f });
  assert.equal(out.fetched, 4);
  assert.deepEqual(out.sessions.map((s) => [s.date, s.start, s.end, s.type, s.title]), [
    ["2027-01-05", "12:00", "13:20", "snp", "Stick & Puck"],
    ["2027-01-06", "19:00", "20:30", "skate", "Public Session"],
  ]);
  assert.match(f.calls[0].url, /company=testrink/);
  assert.match(f.calls[0].url, /filter%5Bstart__gte%5D=2027-01-04/);
});

test("page adapter: sends page to Claude, keeps only sessions backed by evidence", async () => {
  const html = `<nav>Home | Programs | Hockey | Figure Skating | Birthday Parties | Contact Us</nav><h1>Public Skating</h1><p>Skate rentals are available at the front desk. Helmets are recommended for young skaters. Schedules are subject to change for holidays and events.</p><p>Saturday January 9: 1:00 - 3:00 PM Public Skate $12</p><p>Stick & Puck Tuesdays 12:00-1:20pm</p>`;
  let sentBody;
  const f = fakeFetch({
    "rink.test/schedule": new Response(html, { headers: { "content-type": "text/html" } }),
    "api.anthropic.com": (url, opts) => {
      sentBody = JSON.parse(opts.body);
      return new Response(JSON.stringify({ content: [{ type: "tool_use", name: "report_sessions", input: { page_status: "ok", sessions: [
        { date: "2027-01-09", start: "13:00", end: "15:00", type: "skate", price: "$12", evidence: "Saturday January 9: 1:00 - 3:00 PM Public Skate" },
        { date: "2027-01-05", start: "12:00", end: "13:20", type: "snp", evidence: "Stick & Puck Tuesdays 12:00-1:20pm" },
        { date: "2027-01-07", start: "18:00", end: "19:00", type: "pickup", evidence: "Thursday Night Drop-In Hockey 6pm" },
      ] } }] }));
    },
  });
  const out = await page.run({ source: { urls: ["https://rink.test/schedule"] }, rink: RINK, today: TODAY, days: 14, fetchImpl: f, env: { ANTHROPIC_API_KEY: "test" } });
  assert.equal(out.sessions.length, 2, "invented pickup session dropped");
  assert.equal(out.dropped, 1);
  assert.equal(sentBody.tool_choice.name, "report_sessions");
  assert.match(sentBody.messages[0].content[0].text, /Stick & Puck Tuesdays/);
  assert.match(sentBody.messages[0].content[1].text, /Today is 2027-01-04 \(Monday\)/);
  const call = f.calls.find((c) => c.url.includes("anthropic"));
  assert.equal(call.opts.headers["x-api-key"], "test");
});

test("page adapter refuses without an API key", async () => {
  await assert.rejects(page.run({ source: { urls: ["https://rink.test/x"] }, rink: RINK, today: TODAY, env: {} }), /ANTHROPIC_API_KEY/);
});

test("evidence matching tolerates small formatting differences", () => {
  assert.ok(page.evidenceFound("Public Skate 1:00–3:00 PM", "Saturday | Public Skate | 1:00-3:00 PM"));
  assert.ok(!page.evidenceFound("Drop-in hockey Thursday 9pm", "Public skate Saturday 1pm"));
});

test("updater: validates, flags suspicious drops, keeps last good data on failure, marks stale", async () => {
  const now = new Date("2027-01-04T15:00:00Z");
  const many = Array.from({ length: 10 }, (_, i) => ({ date: addDays(TODAY, i % 7), start: "13:00", end: "14:00", type: "skate", title: "S" + i }));
  const okAdapter = { run: async () => ({ sessions: [...many.slice(0, 8), { date: TODAY, start: "bad", end: "x", type: "skate" }] }) };
  const r1 = await updateOne({ source: { adapter: "page" }, rink: RINK, prev: null, prevStatus: null, now, adapters: { page: okAdapter } });
  assert.equal(r1.status.state, "ok");
  assert.equal(r1.data.sessions.length, 7, "dedupe + invalid dropped");

  const prev = { rinkId: RINK.id, updatedAt: "2027-01-03T15:00:00Z", sessions: many.map((s, i) => ({ ...s, start: `${10 + (i % 8)}:00`, end: `${11 + (i % 8)}:00` })) };
  const fewAdapter = { run: async () => ({ sessions: [many[0]] }) };
  const r2 = await updateOne({ source: { adapter: "page" }, rink: RINK, prev, prevStatus: { state: "ok", lastSuccess: "2027-01-03T15:00:00Z" }, now, adapters: { page: fewAdapter } });
  assert.equal(r2.status.state, "suspect");
  assert.equal(r2.data, prev, "previous data kept");
  const r3 = await updateOne({ source: { adapter: "page" }, rink: RINK, prev, prevStatus: r2.status, now, adapters: { page: fewAdapter } });
  assert.equal(r3.status.state, "ok", "accepted when it repeats");

  const boom = { run: async () => { throw new Error("HTTP 500"); } };
  const r4 = await updateOne({ source: { adapter: "daysmart" }, rink: RINK, prev, prevStatus: { state: "ok", lastSuccess: "2027-01-04T10:00:00Z" }, now, adapters: { daysmart: boom } });
  assert.equal(r4.status.state, "error");
  assert.equal(r4.data, prev);
  const r5 = await updateOne({ source: { adapter: "daysmart" }, rink: RINK, prev, prevStatus: { state: "ok", lastSuccess: "2027-01-02T00:00:00Z" }, now, adapters: { daysmart: boom } });
  assert.equal(r5.status.state, "stale");

  const r6 = await updateOne({ source: { adapter: "page" }, rink: RINK, prev, prevStatus: { state: "ok", lastSuccess: "2027-01-04T10:00:00Z" }, now, adapters: { page: okAdapter } });
  assert.ok(r6.skipped, "page sources run at most once a day");
});

test("discovery: OSM elements become rinks; manual entries absorb duplicates", () => {
  const els = [
    { type: "way", id: 111, center: { lat: 39.0334, lon: -77.1502 }, tags: { leisure: "ice_rink", name: "Cabin John Regional Park Ice Rink", building: "yes", "addr:state": "Maryland" } },
    { type: "node", id: 222, lat: 39.5, lon: -76.6, tags: { leisure: "ice_rink", name: "Backyard Pond", access: "private" } },
    { type: "way", id: 333, center: { lat: 44.95, lon: -93.1 }, tags: { leisure: "ice_rink", name: "Highland Arena", sport: "ice_hockey", website: "http://highland.test" } },
    { type: "way", id: 334, center: { lat: 44.9501, lon: -93.1001 }, tags: { leisure: "ice_rink", name: "Highland Arena", building: "yes" } },
  ];
  const osm = els.map(toRink).filter(Boolean);
  assert.equal(osm.length, 3, "private dropped");
  assert.equal(osm[0].st, "MD");
  assert.equal(osm[1].tz, "America/Chicago", "tz from longitude when no state");
  assert.equal(osm[1].website, "https://highland.test");
  const merged = mergeRinks(osm, [{ id: "cabin-john", name: "Cabin John Ice Rink", lat: 39.0333, lng: -77.1503, st: "MD" }]);
  assert.equal(merged.length, 2, "Cabin John merged, Highland duplicates collapsed");
  assert.ok(merged.find((r) => r.id === "cabin-john").osm === "way/111");
});

test("zip gazetteer parsing", () => {
  const g = parseGazetteer("GEOID\tALAND\tAWATER\tALAND_SQMI\tAWATER_SQMI\tINTPTLAT\tINTPTLONG\n20852\t1\t1\t1\t1\t39.051234\t-77.121234\n00601\t1\t1\t1\t1\t18.18\t-66.75\n");
  assert.deepEqual(g["208"]["20852"], [39.051, -77.121]);
  assert.ok(g["006"]["00601"]);
});

test("source detection finds DaySmart, Google Calendar and schedule links", () => {
  const html = `<a href="https://apps.daysmartrecreation.com/dash/x/#/online/chaparralice/calendar">Book</a>
    <iframe src="https://calendar.google.com/calendar/embed?src=abc123%40group.calendar.google.com&ctz=America/New_York"></iframe>
    <a href="/public-skating">Public Skating</a><a href="/files/stick-puck-jan.pdf">Stick & Puck (PDF)</a><a href="https://facebook.com/x">Schedule on Facebook</a><a href="/about">About</a>`;
  const d = detect(html, "https://rink.test/");
  assert.equal(d.daysmart, "chaparralice");
  assert.equal(d.ics[0], "https://calendar.google.com/calendar/ical/abc123%40group.calendar.google.com/public/basic.ics");
  assert.ok(d.pages.includes("https://rink.test/public-skating"));
  assert.ok(d.pages.includes("https://rink.test/files/stick-puck-jan.pdf"));
  assert.ok(!d.pages.some((u) => /facebook|about/.test(u)));
});

test("daysmart: falls back to the included event-type name when the event name is blank", async () => {
  const body = { data: [
    { id: "9", type: "events", attributes: { start: "2027-01-05T13:00:00-05:00", end: "2027-01-05T14:50:00-05:00", desc: "", publish: true }, relationships: { eventType: { data: { type: "event-types", id: "8" } } } },
    { id: "10", type: "events", attributes: { start: "2027-01-05T15:00:00-05:00", end: "2027-01-05T16:00:00-05:00", desc: "", publish: true }, relationships: { eventType: { data: { type: "event-types", id: "3" } } } },
  ], included: [
    { type: "event-types", id: "8", attributes: { name: "Public Skate" } },
    { type: "event-types", id: "3", attributes: { name: "Private Rental" } },
  ], meta: { page: { "last-page": 1 } } };
  const f = fakeFetch({ "events?": new Response(JSON.stringify(body)) });
  const out = await daysmart.run({ source: { company: "caps" }, rink: RINK, today: TODAY, days: 14, fetchImpl: f });
  assert.deepEqual(out.sessions.map((s) => [s.type, s.title]), [["skate", "Public Skate"]]);
  assert.match(f.calls[0].url, /include=eventType/);
});

test("outdoor rinks: long open-hours sessions allowed, out-of-season skipped, sessions outside season dropped", async () => {
  const now = new Date("2027-01-04T15:00:00Z");
  const outdoor = { ...RINK, id: "out", outdoor: true, season: { from: "2026-11-23", until: "2027-01-08" } };
  const adapter = { run: async () => ({ sessions: [
    { date: "2027-01-05", start: "11:00", end: "21:00", type: "skate" },
    { date: "2027-01-10", start: "11:00", end: "21:00", type: "skate" },
  ] }) };
  const r = await updateOne({ source: { adapter: "page" }, rink: outdoor, prev: null, prevStatus: null, now, adapters: { page: adapter } });
  assert.equal(r.status.state, "ok");
  assert.deepEqual(r.data.sessions.map((s) => s.date), ["2027-01-05"], "10-hour block kept, post-season date dropped");
  const indoor = await updateOne({ source: { adapter: "page" }, rink: RINK, prev: null, prevStatus: null, now, adapters: { page: adapter } });
  assert.equal(indoor.data.sessions.length, 0, "indoor rinks still reject 10-hour sessions");
  let called = false;
  const ended = await updateOne({ source: { adapter: "page" }, rink: { ...outdoor, season: { until: "2026-12-31" } }, prev: null, prevStatus: null, now, adapters: { page: { run: async () => { called = true; return { sessions: [] }; } } } });
  assert.equal(ended.status.state, "off-season");
  assert.equal(called, false, "no request made out of season");
});

test("page builder: rink pages, area pages, calendar feeds, sitemap", async () => {
  const { mkdtemp, mkdir, writeFile, readFile, readdir } = await import("node:fs/promises");
  const os = await import("node:os"); const path = await import("node:path");
  const { build, buildIcs } = await import("../scripts/build-pages.mjs");
  const root = await mkdtemp(path.join(os.tmpdir(), "rr-"));
  const site = path.join(root, "site");
  await mkdir(path.join(site, "data/sessions"), { recursive: true });
  await mkdir(path.join(root, "config"), { recursive: true });
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const rinks = [
    { id: "test-arena", name: "Test <Arena>", city: "Rockville", st: "MD", lat: 39.08, lng: -77.15, tz: "America/New_York", website: "https://rink.test/" },
    { id: "pond", name: "City Pond", city: "Washington", st: "DC", lat: 38.9, lng: -77.03, outdoor: true, season: { until: "2099-03-01" } },
  ];
  await writeFile(path.join(site, "data/rinks.json"), JSON.stringify(rinks));
  await writeFile(path.join(site, "data/sessions/test-arena.json"), JSON.stringify({ rinkId: "test-arena", updatedAt: new Date().toISOString(), sessions: [
    { date: today, start: "13:00", end: "15:00", type: "skate", price: "$10", url: "https://rink.test/s" },
    { date: today, start: "23:30", end: "00:45", type: "pickup" },
  ] }));
  await writeFile(path.join(site, "index.html"), '<head><meta property="og:type" content="website">\n<meta property="og:image" content="og.png"></head>');
  await writeFile(path.join(root, "config/regions.json"), JSON.stringify([{ id: "dc", name: "DC area", short: "DC", lat: 38.9, lng: -77.03, radius: 40 }]));
  const r = await build({ site, root, siteUrl: "https://me.github.io/rink-radar" });
  assert.equal(r.rinkPages, 2, "tracked rink + outdoor rink get pages");
  const page = await readFile(path.join(site, "rinks/test-arena.html"), "utf8");
  assert.match(page, /Test &lt;Arena&gt;/, "names are escaped");
  assert.match(page, /"@type":"IceRink"/);
  assert.match(page, /1 PM|1<small>PM/);
  assert.match(page, /calendar\.google\.com\/calendar\/r\?cid=webcal/);
  const area = await readFile(path.join(site, "near/dc/stick-and-puck.html"), "utf8");
  assert.match(area, /Stick &amp; puck near DC/);
  assert.ok((await readdir(path.join(site, "near/dc"))).includes("outdoor-rinks.html"));
  const ics = await readFile(path.join(site, "feeds/test-arena.ics"), "utf8");
  assert.match(ics, /DTSTART;TZID=America\/New_York:\d{8}T130000/);
  assert.match(ics, /DTEND;TZID=America\/New_York:\d{8}T004500/, "overnight end rolls to next day");
  const [d1] = ics.match(/DTSTART;TZID=America\/New_York:(\d{8})T233000/).slice(1);
  const [d2] = ics.match(/DTEND;TZID=America\/New_York:(\d{8})T004500/).slice(1);
  assert.equal(Number(d2) > Number(d1) || d2.slice(4) < d1.slice(4), true);
  assert.ok(ics.split("\r\n").every((l) => l.length <= 75), "lines folded");
  const sitemap = await readFile(path.join(site, "sitemap.xml"), "utf8");
  assert.match(sitemap, /https:\/\/me\.github\.io\/rink-radar\/rinks\/test-arena\.html/);
  const index = await readFile(path.join(site, "index.html"), "utf8");
  assert.match(index, /og:image" content="https:\/\/me\.github\.io\/rink-radar\/og\.png"/);
  assert.match(index, /og:url" content="https:\/\/me\.github\.io\/rink-radar\/"/);
  assert.match(buildIcs({ name: "x", items: [] }), /^BEGIN:VCALENDAR\r\n/);
});

test("page adapter rejects sessions whose start time isn't in the evidence", async () => {
  const { timeMatchesEvidence } = await import("../scripts/adapters/page.mjs");
  assert.equal(timeMatchesEvidence("17:00", "December 18-January 3: Nightly 5-10 p.m."), true);
  assert.equal(timeMatchesEvidence("18:00", "December 18-January 3: Nightly 5-10 p.m."), false);
  assert.equal(timeMatchesEvidence("12:00", "Noon - 2pm"), true);
  assert.equal(timeMatchesEvidence("18:00", "Public Skate 18:00-19:30"), true);
});
