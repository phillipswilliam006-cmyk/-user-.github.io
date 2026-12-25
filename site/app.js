{
const CFG = window.RR_CONFIG || {};
const TYPES = [
  { id: "skate", name: "Public Skate", color: "#1546c8" },
  { id: "snp", name: "Stick & Puck", color: "#d7263d" },
  { id: "pickup", name: "Pickup Hockey", color: "#0f7b5c" },
  { id: "freestyle", name: "Freestyle", color: "#7a3fc4" },
];
const TYPE = Object.fromEntries(TYPES.map((t) => [t.id, t]));
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MAX_RINKS = 80;

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const okUrl = (u) => (typeof u === "string" && /^https:\/\/[^\s<>"]+$/.test(u) ? u : "");
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromYmd = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const toMin = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const fmt = (m) => { const h = Math.floor(m / 60) % 24, mm = m % 60; return `${h % 12 || 12}${mm ? ":" + pad(mm) : ""}`; };
const ampm = (m) => (Math.floor(m / 60) % 24 < 12 ? "AM" : "PM");
const miles = (a, b, c, d) => { const R = 3958.8, r = (x) => (x * Math.PI) / 180, dl = r(c - a), dg = r(d - b), x = Math.sin(dl / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(dg / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
const ago = (iso) => { const h = (Date.now() - new Date(iso)) / 3600000; if (!isFinite(h)) return ""; if (h < 1) return "under an hour ago"; if (h < 48) return `${Math.round(h)} h ago`; return `${Math.round(h / 24)} days ago`; };
const store = { get(k, d) { try { const v = localStorage.getItem("rr:" + k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem("rr:" + k, JSON.stringify(v)); } catch {} } };
const getJson = async (url) => { const r = await fetch(url, { cache: "no-cache" }); if (!r.ok) throw new Error(r.status); return r.json(); };

const S = {
  origin: null, radius: CFG.defaultRadius || 25, day: ymd(new Date()),
  types: new Set(store.get("types", TYPES.map((t) => t.id))),
  indoor: store.get("indoor", false), focus: null,
  rinks: [], status: { rinks: {} }, near: [], sessions: {}, tab: "S",
};
let allRinks = null, map = null, layer = null;

/* ---------- location ---------- */
async function zipToLatLng(zip) {
  try {
    const group = await getJson(`data/zips/${zip.slice(0, 3)}.json`);
    if (group[zip]) return { lat: group[zip][0], lng: group[zip][1], label: zip };
  } catch {}
  // Fallback before the ZIP table is built: OpenStreetMap's geocoder (light use only).
  const r = await fetch(`https://nominatim.openstreetmap.org/search?postalcode=${zip}&country=us&format=json&limit=1`, { headers: { accept: "application/json" } });
  const j = r.ok ? await r.json() : [];
  if (j[0]) return { lat: Number(j[0].lat), lng: Number(j[0].lon), label: zip };
  throw new Error("zip");
}

/* ---------- data ---------- */
async function load() {
  if (!allRinks) {
    [allRinks, S.status] = await Promise.all([getJson("data/rinks.json"), getJson("data/status.json").catch(() => ({ rinks: {} }))]);
  }
  const o = S.origin;
  S.near = allRinks
    .map((r) => ({ ...r, dist: miles(o.lat, o.lng, r.lat, r.lng) }))
    .filter((r) => r.dist <= S.radius)
    .sort((a, b) => a.dist - b.dist)
    .slice(0, MAX_RINKS);
  const tracked = S.near.filter((r) => S.status.rinks[r.id] && !S.sessions[r.id]);
  await Promise.all(tracked.map(async (r) => { try { S.sessions[r.id] = await getJson(`data/sessions/${r.id}.json`); } catch { S.sessions[r.id] = null; } }));
}

function visibleRinks() { return S.near.filter((r) => !S.indoor || r.indoor); }

function occ(day, { ignoreFocus = false } = {}) {
  const out = [];
  for (const r of visibleRinks()) {
    if (!ignoreFocus && S.focus && S.focus !== r.id) continue;
    const f = S.sessions[r.id];
    if (!f) continue;
    for (const s of f.sessions) {
      if (s.date !== day || !S.types.has(s.type)) continue;
      const a = toMin(s.start); let b = toMin(s.end); if (b <= a) b += 1440;
      out.push({ s, r, a, b, file: f });
    }
  }
  return out.sort((x, y) => x.a - y.a || x.r.dist - y.r.dist);
}

/* ---------- render ---------- */
function renderDays() {
  const t = new Date(), out = [];
  for (let i = 0; i < 14; i++) {
    const d = new Date(t.getFullYear(), t.getMonth(), t.getDate() + i), k = ymd(d), n = occ(k).length;
    out.push(`<button data-day="${k}" aria-pressed="${k === S.day}"><span>${i ? DOW[d.getDay()] : "Today"}</span><b>${d.getDate()}</b><i>${n ? n + " on ice" : ""}</i></button>`);
  }
  $("days").innerHTML = out.join("");
}
function renderTypes() {
  $("types").innerHTML = TYPES.map((t) => `<button class="chip" data-type="${t.id}" aria-pressed="${S.types.has(t.id)}"><span class="dot" style="background:${t.color}"></span>${t.name}</button>`).join("");
  $("indoor").checked = S.indoor;
}
function stateOf(r) { return S.status.rinks[r.id]?.state; }
function isStale(r) { const f = S.sessions[r.id]; const st = stateOf(r); return st === "stale" || (f && (Date.now() - new Date(f.updatedAt)) / 3600000 > 36); }

function renderList() {
  const d = fromYmd(S.day), today = S.day === ymd(new Date());
  $("dayTitle").textContent = `${today ? "Today, " : ""}${DOW[d.getDay()]} ${MON[d.getMonth()]} ${d.getDate()}`;
  const list = occ(S.day);
  const trackedCount = visibleRinks().filter((r) => S.sessions[r.id]).length;
  $("dayCount").textContent = `${list.length} session${list.length === 1 ? "" : "s"} · ${trackedCount} of ${visibleRinks().length} nearby rinks have live schedules`;
  const now = new Date(), nowM = now.getHours() * 60 + now.getMinutes();
  if (!list.length) {
    $("list").innerHTML = `<div class="empty"><h3>Nothing on ice${S.focus ? " at this rink" : ""}</h3><p>${trackedCount ? "Try another day, more session types, or a bigger radius." : "None of the rinks in range have a live schedule yet. Check the Rinks tab for their own websites, or request a rink."}</p></div>`;
    return;
  }
  $("list").innerHTML = list.map((o) => {
    const t = TYPE[o.s.type], past = today && o.b < nowM;
    const link = okUrl(o.s.url) || okUrl(o.file.sourceUrl) || okUrl(o.r.website);
    const stale = isStale(o.r);
    return `<article class="slot${past ? " past" : ""}">
      <div class="when"><b>${fmt(o.a)}–${fmt(o.b)}</b><span>${ampm(o.a) === ampm(o.b) ? ampm(o.a) : ampm(o.a) + "–" + ampm(o.b)} · ${o.b - o.a} min</span></div>
      <div class="what"><h3>${esc(o.r.name)} <span class="pill" style="background:${t.color}">${esc(o.s.title && o.s.title.length < 34 ? o.s.title : t.name)}</span></h3>
        <p class="meta">${o.r.city ? esc(o.r.city) + " · " : ""}<b>${o.r.dist < 1 ? "<1" : Math.round(o.r.dist)} mi</b>${o.s.price ? " · " + esc(o.s.price) : ""} · ${stale ? `<span class="warn">May be out of date (checked ${ago(o.file.updatedAt)})</span>` : `Checked ${ago(o.file.updatedAt)}`}${o.s.notes ? "<br>" + esc(o.s.notes) : ""}</p>
        <div class="acts">${link ? `<a href="${esc(link)}" target="_blank" rel="noopener">Rink's schedule ↗</a>` : ""}<a href="${esc(gcal(o))}" target="_blank" rel="noopener">Add to calendar ↗</a><a href="${esc(issue(`Wrong time at ${o.r.name}`, `Session: ${o.s.date} ${o.s.start}-${o.s.end} ${t.name}\nRink: ${o.r.name} (${o.r.id})\nWhat's wrong:`))}" target="_blank" rel="noopener">Report a problem</a></div>
      </div></article>`;
  }).join("");
}

function renderRinks() {
  const rs = visibleRinks();
  const live = rs.filter((r) => S.sessions[r.id]).length;
  $("rinkCount").textContent = `(${rs.length})`;
  $("rinkSummary").textContent = `${rs.length} rinks within ${S.radius} mi · ${live} with live schedules on Rink Radar`;
  $("rinkList").innerHTML = rs.map((r) => {
    const f = S.sessions[r.id];
    const week = f ? f.sessions.filter((s) => S.types.has(s.type)).length : 0;
    const tag = r.closed ? `<span class="tag not">${esc(r.closed)}</span>` : f ? (isStale(r) ? `<span class="tag stale">Live · may be out of date</span>` : `<span class="tag live">Live schedule</span>`) : `<span class="tag not">Not tracked yet</span>`;
    const q = encodeURIComponent([r.name, r.addr, r.city, r.st].filter(Boolean).join(", "));
    return `<div class="rink"><div><h3>${esc(r.name)}</h3>
      <p class="meta">${[r.addr, r.city, r.st].filter(Boolean).map(esc).join(", ")}${r.addr || r.city ? " · " : ""}<b>${Math.round(r.dist)} mi</b>${f ? ` · ${week} sessions in the next 2 weeks` : ""}</p>
      <div class="acts">${okUrl(r.website) ? `<a href="${esc(r.website)}" target="_blank" rel="noopener">Rink website ↗</a>` : ""}<a href="https://www.google.com/maps/search/?api=1&query=${q}" target="_blank" rel="noopener">Directions ↗</a>${f ? `<a href="#" data-focus="${esc(r.id)}">See sessions</a>` : r.closed ? "" : `<a href="${esc(issue(`Add ${r.name}`, `Please track ${r.name} (${r.id}).\nSchedule page (if you know it):`))}" target="_blank" rel="noopener">Request this rink</a>`}</div></div>${tag}</div>`;
  }).join("") || `<div class="empty"><h3>No rinks in range</h3><p>Try a bigger radius.</p></div>`;
}

function renderMap() {
  if (!window.L) { $("map").textContent = "The map couldn't load. The list still works."; return; }
  if (!map) {
    map = L.map("map", { scrollWheelZoom: false });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
    layer = L.layerGroup().addTo(map);
  }
  layer.clearLayers();
  const o = S.origin;
  const circle = L.circle([o.lat, o.lng], { radius: S.radius * 1609.34, color: "#d7263d", weight: 2, fillOpacity: 0.04 }).addTo(layer);
  L.marker([o.lat, o.lng], { icon: L.divIcon({ className: "", html: '<div class="you"></div>', iconSize: [18, 18] }), interactive: false }).addTo(layer);
  const counts = {};
  for (const x of occ(S.day, { ignoreFocus: true })) (counts[x.r.id] ??= []).push(x.s.type);
  for (const r of visibleRinks()) {
    const c = counts[r.id] || [], n = c.length, sz = n ? 26 + Math.min(n, 8) * 2 : 18;
    const col = n ? TYPE[c[0]].color : "#8b95a8";
    const html = `<div class="pin${n ? "" : " off"}${S.focus === r.id ? " focus" : ""}" style="width:${sz}px;height:${sz}px;background:${col}">${n || ""}</div>`;
    L.marker([r.lat, r.lng], { icon: L.divIcon({ className: "", html, iconSize: [sz, sz] }), title: r.name, keyboard: true })
      .on("click", () => { S.focus = S.focus === r.id ? null : r.id; S.tab = "S"; render(); })
      .bindTooltip(`${esc(r.name)}${n ? ` · ${n} today` : S.sessions[r.id] ? "" : " · not tracked yet"}`)
      .addTo(layer);
  }
  if (!S.fitted) { map.fitBounds(circle.getBounds(), { padding: [10, 10] }); S.fitted = true; }
  $("clearFocus").hidden = !S.focus;
}

function renderTabs() {
  $("tabS").setAttribute("aria-selected", S.tab === "S");
  $("tabR").setAttribute("aria-selected", S.tab === "R");
  $("panelS").hidden = S.tab !== "S";
  $("panelR").hidden = S.tab !== "R";
}

function render() { renderDays(); renderTypes(); renderList(); renderRinks(); renderMap(); renderTabs(); }

/* ---------- links ---------- */
function gcal(o) {
  const stamp = (m) => { const d = new Date(fromYmd(o.s.date).getTime() + m * 60000); return `${ymd(d).replace(/-/g, "")}T${pad(d.getHours())}${pad(d.getMinutes())}00`; };
  const title = `${o.s.title || TYPE[o.s.type].name} at ${o.r.name}`;
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${stamp(o.a)}/${stamp(o.b)}&ctz=${encodeURIComponent(o.r.tz || "America/New_York")}&location=${encodeURIComponent([o.r.name, o.r.addr, o.r.city, o.r.st].filter(Boolean).join(", "))}&details=${encodeURIComponent("Confirm with the rink before you go. Found on Rink Radar.")}`;
}
function issue(title, body) {
  const repo = CFG.repo && !/YOUR-GITHUB/.test(CFG.repo) ? CFG.repo : "";
  return repo ? `https://github.com/${repo}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}` : "#";
}

/* ---------- search ---------- */
async function search(origin) {
  $("msg").textContent = "Finding rinks…";
  S.origin = origin; S.focus = null; S.fitted = false;
  try { await load(); } catch (e) { $("msg").textContent = "Couldn't load rink data. Try again in a minute."; return; }
  $("msg").textContent = "";
  $("intro").hidden = true; $("results").hidden = false; $("bar").hidden = false;
  const q = new URLSearchParams(origin.zip ? { zip: origin.zip, r: S.radius } : { ll: `${origin.lat.toFixed(3)},${origin.lng.toFixed(3)}`, r: S.radius });
  history.replaceState(null, "", "?" + q);
  render();
  setTimeout(() => map && map.invalidateSize(), 50);
}

$("search").addEventListener("submit", async (e) => {
  e.preventDefault();
  const zip = $("zip").value.trim();
  S.radius = Number($("radius").value);
  if (!/^\d{5}$/.test(zip)) { $("msg").textContent = "Enter a 5-digit ZIP code."; $("zip").focus(); return; }
  try { const p = await zipToLatLng(zip); store.set("zip", zip); store.set("radius", S.radius); search({ ...p, zip }); }
  catch { $("msg").textContent = `Couldn't find ZIP ${zip}.`; }
});
$("locate").addEventListener("click", () => {
  if (!navigator.geolocation) { $("msg").textContent = "Your browser can't share location. Enter a ZIP instead."; return; }
  $("msg").textContent = "Getting your location…";
  navigator.geolocation.getCurrentPosition(
    (p) => { S.radius = Number($("radius").value); search({ lat: p.coords.latitude, lng: p.coords.longitude, label: "your location" }); },
    () => { $("msg").textContent = "Location was blocked. Enter a ZIP instead."; },
    { timeout: 10000 }
  );
});
$("radius").addEventListener("change", () => { if (S.origin) { S.radius = Number($("radius").value); store.set("radius", S.radius); search(S.origin); } });
document.addEventListener("click", (e) => {
  const b = e.target.closest("button,a"); if (!b) return;
  if (b.dataset.day) { S.day = b.dataset.day; render(); }
  else if (b.dataset.type) { const t = b.dataset.type; S.types.has(t) ? S.types.delete(t) : S.types.add(t); if (!S.types.size) S.types.add(t); store.set("types", [...S.types]); render(); }
  else if (b.dataset.focus) { e.preventDefault(); S.focus = b.dataset.focus; S.tab = "S"; render(); window.scrollTo({ top: 0, behavior: "smooth" }); }
  else if (b.id === "clearFocus") { S.focus = null; render(); }
  else if (b.id === "tabS" || b.id === "tabR") { S.tab = b.id.slice(3); renderTabs(); }
});
$("indoor").addEventListener("change", (e) => { S.indoor = e.target.checked; store.set("indoor", S.indoor); render(); });
if (CFG.repo && !/YOUR-GITHUB/.test(CFG.repo)) $("repoLink").href = `https://github.com/${CFG.repo}/issues`;

/* ---------- start ---------- */
const qs = new URLSearchParams(location.search);
const startRadius = Number(qs.get("r")) || store.get("radius", S.radius);
if ([...$("radius").options].some((o) => Number(o.value) === startRadius)) $("radius").value = String(startRadius);
S.radius = Number($("radius").value);
const startZip = qs.get("zip") || store.get("zip", "");
if (qs.get("ll")) { const [lat, lng] = qs.get("ll").split(",").map(Number); if (isFinite(lat) && isFinite(lng)) search({ lat, lng, label: "pinned spot" }); }
else if (/^\d{5}$/.test(startZip)) { $("zip").value = startZip; $("search").requestSubmit(); }
}
