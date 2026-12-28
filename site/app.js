{
const CFG = window.RR_CONFIG || {};
const TYPES = [
  { id: "skate", name: "Public Skate", color: "#3d8bff" },
  { id: "snp", name: "Stick & Puck", color: "#e0475b" },
  { id: "pickup", name: "Pickup Hockey", color: "#22a874" },
  { id: "freestyle", name: "Freestyle", color: "#8a6cf0" },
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
  venue: store.get("venue", "all"), focus: null, favs: new Set(store.get("favs", [])), onlyFav: false,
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
  // Normally only rinks listed in status.json have schedule files. If status.json is missing or
  // was reset, try every nearby rink so saved schedules still show.
  const noStatus = !Object.keys(S.status.rinks || {}).length;
  const tracked = S.near.filter((r) => (noStatus || S.status.rinks[r.id]) && !(r.id in S.sessions));
  await Promise.all(tracked.map(async (r) => { try { S.sessions[r.id] = await getJson(`data/sessions/${r.id}.json`); } catch { S.sessions[r.id] = null; } }));
}

function visibleRinks() { return S.near.filter((r) => (S.venue === "all" || (S.venue === "outdoor" ? r.outdoor : !r.outdoor)) && (!S.onlyFav || S.favs.has(r.id))); }
const fmtDay = (ymdStr) => { const d = fromYmd(ymdStr); return `${MON[d.getMonth()]} ${d.getDate()}`; };
/** Season label for outdoor rinks: null when not seasonal, else {open, text}. */
function seasonOf(r) {
  if (!r.season) return null;
  const today = ymd(new Date());
  if (r.season.from && today < r.season.from) return { open: false, text: `Opens ${fmtDay(r.season.from)}` };
  if (r.season.until && today > r.season.until) return { open: false, text: "Closed for the season" };
  return { open: true, text: r.season.until ? `Open thru ${fmtDay(r.season.until)}` : "Open for the season" };
}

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
  $("types").innerHTML = TYPES.map((t) => `<button class="chip" data-type="${t.id}" aria-pressed="${S.types.has(t.id)}" style="--c:${t.color}"><span class="dot" style="background:${t.color};color:${t.color}"></span><span>${t.name}</span></button>`).join("");
  document.querySelectorAll("#venue button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.venue === S.venue));
  $("favChip").setAttribute("aria-pressed", S.onlyFav);
}
function stateOf(r) { return S.status.rinks[r.id]?.state; }
function isStale(r) { const f = S.sessions[r.id]; const st = stateOf(r); return st === "stale" || (f && (Date.now() - new Date(f.updatedAt)) / 3600000 > 36); }

function renderList() {
  const d = fromYmd(S.day), today = S.day === ymd(new Date());
  $("dayTitle").textContent = `${today ? "Today, " : ""}${DOW[d.getDay()]} ${MON[d.getMonth()]} ${d.getDate()}`;
  const list = occ(S.day);
  const trackedCount = visibleRinks().filter((r) => S.sessions[r.id]).length;
  const newest = visibleRinks().map((r) => S.sessions[r.id]?.updatedAt).filter(Boolean).sort().pop();
  $("dayCount").textContent = `${list.length} session${list.length === 1 ? "" : "s"} · ${trackedCount} of ${visibleRinks().length} nearby rinks have live schedules${newest ? ` · times checked ${ago(newest)}` : ""}`;
  const now = new Date(), nowM = now.getHours() * 60 + now.getMinutes();
  if (!list.length) {
    $("list").innerHTML = `<div class="empty"><h3>No ice${S.focus ? " at this rink" : ""}</h3><p>${trackedCount ? "Try another day, more session types, or a bigger radius." : `We found ${visibleRinks().length} rink${visibleRinks().length === 1 ? "" : "s"} near you, but we aren't reading ${visibleRinks().length === 1 ? "its" : "their"} schedules yet. We're adding new rinks every week.`}</p>${trackedCount ? "" : `<p><button class="btn" data-nav="R">See these rinks and their websites</button></p>`}</div>`;
    return;
  }
  const PERIODS = [[0, "1st period", "Morning"], [720, "2nd period", "Afternoon"], [1020, "3rd period", "Evening"], [1290, "OT", "Late night"]];
  let lastP = -1;
  $("list").innerHTML = list.map((o) => {
    const t = TYPE[o.s.type], past = today && o.b < nowM;
    const p = PERIODS.reduce((k, x, i) => (o.a >= x[0] ? i : k), 0);
    const head = p !== lastP ? `<div class="period"><b><span>${PERIODS[p][1]}</span></b>${PERIODS[p][2]}</div>` : "";
    lastP = p;
    const link = okUrl(o.s.url) || okUrl(o.file.sourceUrl) || okUrl(o.r.website);
    const stale = isStale(o.r);
    const label = o.s.title && o.s.title.length < 34 && o.s.title.toLowerCase() !== t.name.toLowerCase() ? o.s.title : "";
    return `${head}<article class="card${past ? " past" : ""}" style="--c:${t.color}">
      <div class="clock"><b>${fmt(o.a)}<small>${ampm(o.a)}</small></b><span>to ${fmt(o.b)} ${ampm(o.b)} · ${o.b - o.a}m</span></div>
      <div class="body">
        <div class="row1"><span class="badge"><span>${t.name}</span></span>${o.r.outdoor ? `<span class="out"><span>Outdoor</span></span>` : ""}${label ? `<span class="sub">${esc(label)}</span>` : ""}${o.s.price ? `<span class="price">${esc(o.s.price)}</span>` : ""}</div>
        <h3>${esc(o.r.name)}</h3>
        <p class="meta"><span class="dist">${o.r.dist < 1 ? "<1" : Math.round(o.r.dist)} mi</span>${o.r.city ? `<span>${esc(o.r.city)}${o.r.st ? ", " + esc(o.r.st) : ""}</span>` : ""}<span class="fresh${stale ? " warn" : ""}">${stale ? "May be out of date · " : "Checked "}${ago(o.file.updatedAt)}</span></p>
        ${o.s.notes ? `<p class="note">${esc(o.s.notes)}</p>` : ""}${o.r.outdoor ? `<p class="note wx">Outdoor rink: rain, snow or warm weather can close it. Check before you go.</p>` : ""}
        <div class="acts">${link ? `<a class="btn primary" href="${esc(link)}" target="_blank" rel="noopener" data-out><span>Rink schedule ↗</span></a>` : ""}<a class="btn" href="${esc(gcal(o))}" target="_blank" rel="noopener"><span>Add to calendar</span></a><a class="btn ghost" href="${esc(issue(`Wrong time at ${o.r.name}`, `Session: ${o.s.date} ${o.s.start}-${o.s.end} ${t.name}\nRink: ${o.r.name} (${o.r.id})\nWhat's wrong:`))}" target="_blank" rel="noopener"><span>Report</span></a></div>
      </div></article>`;
  }).join("");
}

function renderRinks() {
  const hasTimes = (r) => (S.sessions[r.id]?.sessions?.length ? 1 : 0);
  const rs = visibleRinks().slice().sort((a, b) => hasTimes(b) - hasTimes(a) || a.dist - b.dist);
  const live = rs.filter((r) => S.sessions[r.id]).length;
  $("rinkCount").textContent = `(${rs.length})`;
  $("rinkSummary").textContent = `${rs.length} rinks within ${S.radius} mi · ${live} with live schedules on Rink Radar`;
  $("rinkList").innerHTML = rs.map((r) => {
    const f = S.sessions[r.id];
    const week = f ? f.sessions.filter((s) => S.types.has(s.type)).length : 0;
    const sea = seasonOf(r);
    const tag = r.closed ? `<span class="tag not">${esc(r.closed)}</span>` : sea && !sea.open ? `<span class="tag not">${sea.text}</span>` : f ? (isStale(r) ? `<span class="tag stale">Live · may be stale</span>` : f.sessions.length ? `<span class="tag live" title="Times checked ${esc(ago(f.updatedAt))}">Live · checked ${esc(ago(f.updatedAt))}</span>` : `<span class="tag not" title="Checked ${esc(ago(f.updatedAt))}">No public times posted</span>`) : `<span class="tag not">Times not on Rink Radar yet</span>`;
    const q = encodeURIComponent([r.name, r.addr, r.city, r.st].filter(Boolean).join(", "));
    const fav = S.favs.has(r.id);
    return `<div class="rink"><div><h3><button class="star" data-fav="${esc(r.id)}" aria-pressed="${fav}" aria-label="${fav ? "Remove from" : "Add to"} my rinks">${fav ? "★" : "☆"}</button>${esc(r.name)}</h3>
      <p class="meta"><span class="dist">${Math.round(r.dist)} mi</span>${r.outdoor ? `<span class="out"><span>Outdoor</span></span>` : ""}${sea && sea.open ? `<span>${sea.text}</span>` : ""}<span>${[r.addr, r.city, r.st].filter(Boolean).map(esc).join(", ")}</span>${f ? `<span>${week} sessions in the next 2 weeks</span>` : ""}</p>
      <div class="acts">${f ? `<a class="btn primary" href="#" data-focus="${esc(r.id)}"><span>See sessions</span></a><a class="btn" href="rinks/${esc(r.id)}.html"><span>Rink page &amp; calendar feed</span></a>` : ""}${okUrl(r.website) ? `<a class="btn" href="${esc(r.website)}" target="_blank" rel="noopener" data-out><span>Website ↗</span></a>` : ""}<a class="btn" href="https://www.google.com/maps/search/?api=1&query=${q}" target="_blank" rel="noopener"><span>Directions ↗</span></a>${!f && !r.closed ? `<a class="btn ghost" href="${esc(issue(`Add ${r.name}`, `Please track ${r.name} (${r.id}).\nSchedule page (if you know it):`))}" target="_blank" rel="noopener"><span>Request this rink</span></a>` : ""}</div></div>${tag}</div>`;
  }).join("") || `<div class="empty"><h3>No rinks in range</h3><p>Try a bigger radius.</p></div>`;
}

/* ---------- map loading, with fallbacks at every step ---------- */
const OSM = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const TILE_SOURCES = [
  // Dark basemap that matches the site; falls back to standard OpenStreetMap tiles (darkened by CSS).
  { url: "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", opts: { subdomains: "abcd", maxZoom: 19, attribution: OSM + ' © <a href="https://carto.com/attributions">CARTO</a>' }, cls: "" },
  { url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", opts: { maxZoom: 19, attribution: OSM }, cls: "osm" },
];
let leafletPromise = null, tileIndex = 0, tileLayer = null;
function ensureLeaflet() {
  if (window.L) return Promise.resolve();
  if (leafletPromise) return leafletPromise;
  // Main copy comes from cdnjs in index.html. If that was blocked, try a second CDN.
  leafletPromise = new Promise((resolve, reject) => {
    const css = document.createElement("link");
    css.rel = "stylesheet"; css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
    document.head.append(css);
    const js = document.createElement("script");
    js.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    js.onload = () => (window.L ? resolve() : reject());
    js.onerror = reject;
    document.head.append(js);
  });
  return leafletPromise;
}
function useTiles(i) {
  const src = TILE_SOURCES[i];
  if (!src) { mapNote("Map tiles couldn't load right now. Rink pins and the session list still work."); return; }
  tileIndex = i;
  if (tileLayer) map.removeLayer(tileLayer);
  $("map").classList.toggle("osm", src.cls === "osm");
  let loaded = 0, failed = 0;
  tileLayer = L.tileLayer(src.url, src.opts)
    .on("tileload", () => { loaded++; mapNote(""); })
    .on("tileerror", () => { failed++; if (!loaded && failed >= 4) useTiles(tileIndex + 1); })
    .addTo(map);
  tileLayer.bringToBack();
}
function mapNote(text) {
  let n = document.getElementById("mapNote");
  if (!n) { n = document.createElement("div"); n.id = "mapNote"; n.className = "mapnote"; $("map").parentElement.append(n); }
  n.textContent = text; n.hidden = !text;
}

function renderMap() {
  if (!window.L) {
    ensureLeaflet().then(renderMap).catch(() => mapNote("The map couldn't load. The session list still works."));
    return;
  }
  if (!map) {
    map = L.map("map", { scrollWheelZoom: false, zoomControl: true });
    useTiles(0);
    layer = L.layerGroup().addTo(map);
    // The map is created while the page is still laying out; keep its size in sync.
    if (window.ResizeObserver) new ResizeObserver(() => map.invalidateSize()).observe($("map"));
  }
  layer.clearLayers();
  const o = S.origin;
  const circle = L.circle([o.lat, o.lng], { radius: S.radius * 1609.34, color: "#e9ebee", weight: 1.5, dashArray: "6 6", fillColor: "#3d8bff", fillOpacity: 0.06 }).addTo(layer);
  L.marker([o.lat, o.lng], { icon: L.divIcon({ className: "", html: '<div class="you"></div>', iconSize: [18, 18] }), interactive: false }).addTo(layer);
  const counts = {};
  for (const x of occ(S.day, { ignoreFocus: true })) (counts[x.r.id] ??= []).push(x.s.type);
  for (const r of visibleRinks()) {
    const c = counts[r.id] || [], n = c.length, sz = n ? 26 + Math.min(n, 8) * 2 : 18;
    const col = n ? TYPE[c[0]].color : "#4a4d55";
    const html = `<div class="pin${n ? "" : " off"}${S.focus === r.id ? " focus" : ""}" style="width:${sz}px;height:${sz}px;background:${col};color:#fff">${n || ""}</div>`;
    L.marker([r.lat, r.lng], { icon: L.divIcon({ className: "", html, iconSize: [sz, sz] }), title: r.name, keyboard: true })
      .on("click", () => { S.focus = S.focus === r.id ? null : r.id; S.tab = "S"; render(); })
      .bindTooltip(`${esc(r.name)}${n ? ` · ${n} today` : S.sessions[r.id] ? "" : " · not tracked yet"}`)
      .addTo(layer);
  }
  if (!S.fitted) { map.invalidateSize(); map.fitBounds(circle.getBounds(), { padding: [10, 10] }); S.fitted = true; }
  $("clearFocus").hidden = !S.focus;
}

function renderNav() {
  const cur = $("results").hidden ? "home" : S.tab;
  document.querySelectorAll(".topnav button").forEach((b) => b.dataset.nav === cur ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
}
function renderTabs() {
  renderNav();
  $("tabS").setAttribute("aria-selected", S.tab === "S");
  $("tabR").setAttribute("aria-selected", S.tab === "R");
  $("panelS").hidden = S.tab !== "S";
  $("panelR").hidden = S.tab !== "R";
}

function render() { renderDays(); renderTypes(); renderList(); renderRinks(); renderMap(); renderTabs(); }

function alertFav() { const p = document.createElement("p"); p.className = "sub"; p.style.margin = "0 0 10px"; p.textContent = "Tap ☆ next to a rink to add it to My rinks."; const box = $("panelR"); if (!box.querySelector(".favhelp")) { p.classList.add("favhelp"); box.prepend(p); } }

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
  if ($("searchSlot").firstChild !== $("search")) { $("searchSlot").append($("search"), $("msg")); }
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
  try { const p = await zipToLatLng(zip); store.set("zip", zip); (window.rrTrack || (() => {}))("search/" + zip.slice(0, 3)); store.set("radius", S.radius); search({ ...p, zip }); }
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
  else if (b.dataset.fav) { const id = b.dataset.fav; S.favs.has(id) ? S.favs.delete(id) : S.favs.add(id); store.set("favs", [...S.favs]); if (S.onlyFav && !S.favs.size) S.onlyFav = false; render(); }
  else if (b.id === "favChip") { if (!S.favs.size) { S.tab = "R"; renderTabs(); $("msg").textContent = ""; alertFav(); return; } S.onlyFav = !S.onlyFav; S.focus = null; render(); }
  else if (b.dataset.nav) {
    if (b.dataset.nav === "home") { location.href = location.pathname; return; }
    if ($("results").hidden) { $("zip").focus(); $("msg").textContent = "Enter your ZIP code first."; return; }
    S.tab = b.dataset.nav; renderTabs(); window.scrollTo({ top: 0, behavior: "smooth" });
  }
  else if (b.dataset.venueStart) { S.venue = b.dataset.venueStart; store.set("venue", S.venue); if (/^\d{5}$/.test($("zip").value.trim())) $("search").requestSubmit(); else { $("zip").focus(); $("msg").textContent = "Enter your ZIP code to find outdoor rinks nearby."; } }
  else if (b.dataset.start) { S.types = new Set([b.dataset.start]); store.set("types", [...S.types]); if (/^\d{5}$/.test($("zip").value.trim())) $("search").requestSubmit(); else { $("zip").focus(); $("msg").textContent = "Enter your ZIP code to find " + TYPE[b.dataset.start].name.toLowerCase() + " nearby."; } }
  else if (b.id === "tabS" || b.id === "tabR") { S.tab = b.id.slice(3); renderTabs(); }
});
document.getElementById("venue").addEventListener("click", (e) => { const b = e.target.closest("button[data-venue]"); if (!b) return; S.venue = b.dataset.venue; store.set("venue", S.venue); S.focus = null; render(); });
if (CFG.repo && !/YOUR-GITHUB/.test(CFG.repo)) { $("repoLink").href = `https://github.com/${CFG.repo}/issues/new/choose`; $("coachLink").href = `https://github.com/${CFG.repo}/issues/new?template=coach-listing.yml`; $("coachLink").hidden = false; }

/* ---------- start ---------- */
const qs = new URLSearchParams(location.search);
const startRadius = Number(qs.get("r")) || store.get("radius", S.radius);
if ([...$("radius").options].some((o) => Number(o.value) === startRadius)) $("radius").value = String(startRadius);
S.radius = Number($("radius").value);
const startZip = qs.get("zip") || store.get("zip", "");
if (qs.get("ll")) { const [lat, lng] = qs.get("ll").split(",").map(Number); if (isFinite(lat) && isFinite(lng)) search({ lat, lng, label: "pinned spot" }); }
else if (/^\d{5}$/.test(startZip)) { $("zip").value = startZip; $("search").requestSubmit(); }
}
