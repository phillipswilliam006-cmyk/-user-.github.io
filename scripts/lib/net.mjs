// Polite fetching: an identifying User-Agent, timeouts, robots.txt, and per-host pacing.

export const USER_AGENT = `RinkRadarBot/1.0 (+${process.env.RR_SITE_URL || "https://github.com/"}; public ice-time finder)`;

const lastHit = new Map();
const robotsCache = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function politeFetch(url, { timeoutMs = 30000, minGapMs = 3000, headers = {}, fetchImpl = globalThis.fetch, checkRobots = true } = {}) {
  const u = new URL(url);
  if (checkRobots && !(await robotsAllowed(u, fetchImpl))) {
    const e = new Error(`robots.txt disallows ${u.pathname}`);
    e.code = "robots";
    throw e;
  }
  const wait = (lastHit.get(u.host) || 0) + minGapMs - Date.now();
  if (wait > 0) await sleep(wait);
  lastHit.set(u.host, Date.now());
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { headers: { "user-agent": USER_AGENT, ...headers }, signal: ctrl.signal, redirect: "follow" });
    if (!res.ok) {
      const e = new Error(`HTTP ${res.status} from ${u.host}`);
      e.status = res.status;
      throw e;
    }
    return res;
  } finally {
    clearTimeout(t);
  }
}

async function robotsAllowed(u, fetchImpl) {
  const key = u.origin;
  if (!robotsCache.has(key)) {
    let rules = [];
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 10000);
      const r = await fetchImpl(`${u.origin}/robots.txt`, { headers: { "user-agent": USER_AGENT }, signal: ctrl.signal });
      clearTimeout(t);
      if (r.ok) rules = parseRobots(await r.text());
    } catch {}
    robotsCache.set(key, rules);
  }
  const path = u.pathname + u.search;
  let best = null;
  for (const r of robotsCache.get(key)) {
    if (r.path && path.startsWith(r.path) && (!best || r.path.length > best.path.length)) best = r;
  }
  return !best || best.allow;
}

/** Rules for "*" and for our bot name, as [{path, allow}]. */
export function parseRobots(txt) {
  const rules = [];
  let applies = false;
  let sawRule = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === "user-agent") {
      if (sawRule) { applies = false; sawRule = false; }
      if (v === "*" || /rinkradar/i.test(v)) applies = true;
    } else if (k === "disallow" || k === "allow") {
      sawRule = true;
      if (applies && v) rules.push({ path: v.replace(/\*.*$/, ""), allow: k === "allow" });
    }
  }
  return rules.filter((r) => r.path);
}

export function htmlToText(html) {
  return String(html)
    .replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|section|article|table|ul|ol)>/gi, "\n")
    .replace(/<\/(td|th)>/gi, " | ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;|&rsquo;|&lsquo;/g, "'").replace(/&ndash;|&mdash;/g, "-")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}
