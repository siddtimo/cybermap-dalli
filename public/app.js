/* CyberMap frontend — Leaflet, public data layers, efficient rendering:
   canvas renderer, marker clustering, stride-sampled flights, lazy layers. */
"use strict";
const $ = (s) => document.querySelector(s);
const state = { counts: {}, data: {}, layers: {}, cities: [] };
window.CyberMap = state; // Dalli reads/controls this

const map = L.map("map", { worldCopyJump: true, renderer: L.canvas(), minZoom: 2, maxZoom: 18 })
  .setView([20, 30], 3);
state.map = map;

// ---- basemaps (public tiles) ----
const yesterday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
const BASES = {
  dark: L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png",
    { attribution: "© OpenStreetMap © CARTO", subdomains: "abcd", maxZoom: 19 }),
  satellite: L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    { attribution: "Esri, Maxar, Earthstar Geographics", maxZoom: 18 }),
  nasa: L.tileLayer(`https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Terra_CorrectedReflectance_TrueColor/default/${yesterday}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg`,
    { attribution: "NASA GIBS / MODIS Terra", maxZoom: 9 }),
};
let base = BASES.dark.addTo(map);
document.querySelectorAll('input[name="base"]').forEach((r) =>
  r.addEventListener("change", () => { map.removeLayer(base); base = BASES[r.value].addTo(map); base.bringToBack(); }));
state.setBasemap = (name) => { const r = document.querySelector(`input[name="base"][value="${name}"]`); if (r) { r.checked = true; r.dispatchEvent(new Event("change")); } };

const api = async (p) => { const r = await fetch(p); const j = await r.json(); if (!j.ok) throw new Error(j.error || r.status); return j; };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// ---- layer definitions ----
const DEFS = [
  { id: "quakes", label: "🌋 Earthquakes M4.5+", on: true },
  { id: "flights", label: "✈️ Live Flights", on: false },
  { id: "iss", label: "🛰️ ISS Tracker", on: true },
  { id: "weather", label: "🌦️ City Weather", on: false },
  { id: "cameras", label: "📷 Public Cameras", on: false },
  { id: "threats", label: "⚡ Threat Arcs (sim)", on: true },
];
const togglesEl = $("#toggles");
for (const d of DEFS) {
  const lab = document.createElement("label");
  lab.innerHTML = `<input type="checkbox" id="tgl-${d.id}" ${d.on ? "checked" : ""}/> ${d.label} <span class="count" id="cnt-${d.id}"></span>`;
  togglesEl.appendChild(lab);
  lab.querySelector("input").addEventListener("change", (e) => toggleLayer(d.id, e.target.checked));
}
function setCount(id, n) { state.counts[id] = n; const el = $("#cnt-" + id); if (el) el.textContent = n != null ? n : ""; renderStats(); }
async function toggleLayer(id, on) {
  if (!on) { if (state.layers[id]) map.removeLayer(state.layers[id]); return; }
  if (!state.layers[id]) await LOADERS[id]();
  if (state.layers[id]) state.layers[id].addTo(map);
}
state.toggleLayer = (id, on) => { const c = $("#tgl-" + id); if (c) { c.checked = on; } return toggleLayer(id, on); };

// ---- loaders ----
const LOADERS = {
  async quakes() {
    const j = await api("/api/earthquakes"); state.data.quakes = j.earthquakes;
    const g = L.layerGroup(j.earthquakes.map((q) =>
      L.circleMarker([q.lat, q.lon], { radius: 4 + q.mag * 2.2, color: q.mag >= 6 ? "#ff2e88" : "#ffd166", weight: 1.5, fillOpacity: .55 })
        .bindPopup(`<b>M${q.mag}</b> — ${esc(q.place)}<br/>Depth ${q.depthKm} km · ${new Date(q.time).toLocaleString()}${q.tsunami ? "<br/>⚠️ Tsunami flag" : ""}<br/><a href="${q.url}" target="_blank" rel="noopener">USGS details</a>`)));
    state.layers.quakes = g; setCount("quakes", j.count);
    $("#topQuakes").innerHTML = j.earthquakes.slice(0, 6).map((q, i) =>
      `<li data-i="${i}"><b>M${q.mag}</b> ${esc(q.place)}</li>`).join("") || "<li>None M4.5+ today 🎉</li>";
    document.querySelectorAll("#topQuakes li[data-i]").forEach((li) =>
      li.addEventListener("click", () => { const q = j.earthquakes[+li.dataset.i]; map.flyTo([q.lat, q.lon], 6); }));
  },
  async flights() {
    const j = await api("/api/flights?limit=800"); state.data.flights = j;
    const cluster = L.markerClusterGroup({ chunkedLoading: true, maxClusterRadius: 55 });
    for (const f of j.flights) {
      const icon = L.divIcon({ className: "", html: `<div class="plane" style="transform:rotate(${(f.heading || 0) - 45}deg)">✈</div>`, iconSize: [18, 18] });
      cluster.addLayer(L.marker([f.lat, f.lon], { icon })
        .bindPopup(`<b>${esc(f.callsign || f.icao24)}</b> · ${esc(f.country)}<br/>Alt ${f.altitudeM ? Math.round(f.altitudeM) + " m" : "—"} · ${f.velocityMs ? Math.round(f.velocityMs * 3.6) + " km/h" : "—"}<br/>Heading ${f.heading ?? "—"}°`));
    }
    state.layers.flights = cluster; setCount("flights", j.count);
  },
  async iss() {
    const g = L.layerGroup(); state.layers.iss = g;
    const draw = async () => {
      try {
        const j = await api("/api/iss"); state.data.iss = j.iss; const s = j.iss;
        g.clearLayers();
        L.circle([s.lat, s.lon], { radius: (s.footprintKm || 4500) * 500, color: "#ffd166", weight: 1, fillOpacity: .06 }).addTo(g);
        L.marker([s.lat, s.lon], { icon: L.divIcon({ className: "", html: '<div class="issIcon">🛰️</div>', iconSize: [30, 30] }) })
          .bindPopup(`<b>ISS</b><br/>${s.lat.toFixed(2)}, ${s.lon.toFixed(2)}<br/>Alt ${Math.round(s.altitudeKm)} km · ${Math.round(s.velocityKmh).toLocaleString()} km/h · ${esc(s.visibility)}`)
          .addTo(g);
        setCount("iss", "live"); renderStats();
      } catch { setCount("iss", "—"); }
    };
    await draw(); setInterval(() => { if (map.hasLayer(g)) draw(); }, 15000);
  },
  async weather() {
    if (!state.cities.length) state.cities = (await api("/api/cities")).cities;
    const g = L.layerGroup(); state.layers.weather = g;
    const picks = state.cities.filter((_, i) => i % 1 === 0).slice(0, 24);
    await Promise.allSettled(picks.map(async (c) => {
      const j = await api(`/api/weather?lat=${c.lat}&lon=${c.lon}&name=${encodeURIComponent(c.name)}`);
      const cur = j.weather.current;
      L.marker([c.lat, c.lon], { icon: L.divIcon({ className: "", html: `<div class="wxIcon">${Math.round(cur.temperature_2m)}°</div>`, iconSize: [44, 22] }) })
        .bindPopup(`<b>${esc(c.name)}</b><br/>🌡️ ${cur.temperature_2m}°C (feels ${cur.apparent_temperature}°C)<br/>💧 Humidity ${cur.relative_humidity_2m}% · 🌬️ Wind ${cur.wind_speed_10m} km/h`)
        .addTo(g);
    }));
    setCount("weather", picks.length);
  },
  async cameras() {
    const j = await api("/api/cameras"); state.data.cameras = j.cameras;
    state.layers.cameras = L.layerGroup(j.cameras.map((c) =>
      L.marker([c.lat, c.lon], { icon: L.divIcon({ className: "", html: '<div class="camIcon">📷</div>', iconSize: [22, 22] }) })
        .bindPopup(`<b>${esc(c.name)}</b><br/>${esc(c.note)}<br/><a href="${c.url}" target="_blank" rel="noopener">Open public feed ↗</a>`)));
    setCount("cameras", j.count);
  },
  async threats() {
    const j = await api("/api/threats"); state.data.threats = j.arcs;
    const g = L.layerGroup();
    for (const a of j.arcs) {
      // quadratic-bezier arc, sampled — cheap & pretty
      const pts = [], mx = (a.from.lat + a.to.lat) / 2 + 12, my = (a.from.lon + a.to.lon) / 2;
      for (let t = 0; t <= 1.001; t += 0.05)
        pts.push([(1 - t) ** 2 * a.from.lat + 2 * (1 - t) * t * mx + t ** 2 * a.to.lat,
                  (1 - t) ** 2 * a.from.lon + 2 * (1 - t) * t * my + t ** 2 * a.to.lon]);
      L.polyline(pts, { color: a.severity >= 4 ? "#ff2e88" : "#00e5ff", weight: 1 + a.severity * .35, opacity: .55, dashArray: "5 6" })
        .bindPopup(`<b>${esc(a.type)}</b> · severity ${a.severity}/5<br/>${esc(a.from.name)} → ${esc(a.to.name)}<br/><i>Simulated visualisation data</i>`)
        .addTo(g);
    }
    state.layers.threats = g; setCount("threats", j.count);
  },
};

// ---- stats / legend / clock ----
function renderStats() {
  const c = state.counts, iss = state.data.iss;
  $("#stats").innerHTML = [
    [c.quakes ?? "…", "Quakes M4.5+ (24h)"], [state.data.flights?.totalAirborne?.toLocaleString() ?? c.flights ?? "…", "Flights airborne"],
    [iss ? Math.round(iss.altitudeKm) + " km" : "…", "ISS altitude"], [c.threats ?? "…", "Threat arcs (sim)"],
  ].map(([v, l]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`).join("");
}
$("#legend").innerHTML = "🌋 quake size = magnitude · ✈️ clustered flights · 🛰️ ISS + footprint · ⚡ dashed = simulated threat arc";
setInterval(() => { $("#clock").textContent = new Date().toUTCString().slice(17, 25) + " UTC"; }, 1000);

// ---- search: local cities first, then OpenStreetMap Nominatim (public) ----
state.flyToCity = async (q) => {
  if (!state.cities.length) state.cities = (await api("/api/cities")).cities;
  const hit = state.cities.find((c) => c.name.toLowerCase().includes(q.toLowerCase()));
  if (hit) { map.flyTo([hit.lat, hit.lon], 7); return hit; }
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`);
  const [place] = await r.json();
  if (!place) return null;
  map.flyTo([+place.lat, +place.lon], 8);
  return { name: place.display_name.split(",")[0], lat: +place.lat, lon: +place.lon };
};
const doSearch = async () => {
  const q = $("#search").value.trim(); if (!q) return;
  const hit = await state.flyToCity(q).catch(() => null);
  if (!hit) alert("Place not found — try a city name.");
};
$("#searchBtn").addEventListener("click", doSearch);
$("#search").addEventListener("keydown", (e) => { if (e.key === "Enter") doSearch(); });

// boot default-on layers (staggered so first paint is instant)
renderStats();
(async () => { for (const d of DEFS.filter((d) => d.on)) { try { await toggleLayer(d.id, true); } catch (e) { console.warn(d.id, e); } } })();
