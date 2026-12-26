// 🛰️ CyberMap + Dalli — public-data world intelligence map.
// PUBLIC / LEGAL DATA ONLY: Esri & NASA public tiles, USGS, OpenSky,
// Open-Meteo, wheretheiss.at, and links to public webcams. No private
// cameras, no credentials, no scraping behind logins. Cyber-threat arcs
// are clearly-labelled SIMULATED data for visualisation practice.
const express = require("express");
const path = require("path");
const zlib = require("zlib");

const app = express();
const PORT = process.env.PORT || 3000;
app.disable("x-powered-by");
app.use(express.json({ limit: "64kb" }));

// ---- tiny gzip + cache headers (efficiency without extra deps) ----
app.use((req, res, next) => {
  if (!/\bgzip\b/.test(req.headers["accept-encoding"] || "")) return next();
  const send = res.send.bind(res);
  res.send = (body) => {
    if (typeof body === "string" && body.length > 1024 && !res.get("Content-Encoding")) {
      res.set("Content-Encoding", "gzip");
      res.set("Vary", "Accept-Encoding");
      return send(zlib.gzipSync(body));
    }
    return send(body);
  };
  next();
});
app.use(express.static(path.join(__dirname, "public"), {
  maxAge: "1h", etag: true,
  setHeaders: (res, p) => { if (p.endsWith(".html")) res.set("Cache-Control", "no-cache"); },
}));

// ---- in-memory cache with TTL + stale-while-revalidate + in-flight dedupe ----
const cache = new Map(); // key -> {at, ttl, data}
const inflight = new Map();
async function cached(key, ttlMs, loader) {
  const hit = cache.get(key);
  const fresh = hit && Date.now() - hit.at < ttlMs;
  if (fresh) return { data: hit.data, cached: true, ageSec: Math.round((Date.now() - hit.at) / 1000) };
  if (!inflight.has(key)) {
    inflight.set(key, loader()
      .then((data) => { cache.set(key, { at: Date.now(), ttl: ttlMs, data }); return data; })
      .finally(() => inflight.delete(key)));
  }
  try {
    const data = await inflight.get(key);
    return { data, cached: false, ageSec: 0 };
  } catch (err) {
    if (hit) return { data: hit.data, cached: true, stale: true, ageSec: Math.round((Date.now() - hit.at) / 1000) };
    throw err;
  }
}
async function fetchJSON(url, timeoutMs = 9000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { "User-Agent": "CyberMap-Dalli/1.0 (public-data dashboard)" } });
    if (!r.ok) throw new Error(`upstream ${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}
const ok = (res, payload, meta = {}) =>
  res.set("Cache-Control", "public, max-age=30").json({ ok: true, generatedAt: new Date().toISOString(), ...meta, ...payload });
const fail = (res, err, source) =>
  res.status(502).json({ ok: false, source, error: String(err.message || err), hint: "Upstream public API unavailable — try again shortly. Cached/stale data is served automatically when available." });

// ============================ DATA ENDPOINTS ============================
app.get("/api/health", (_req, res) => ok(res, { service: "CyberMap + Dalli", uptimeSec: Math.round(process.uptime()), cacheEntries: cache.size }));

// Earthquakes — USGS public GeoJSON (M4.5+, past day)
app.get("/api/earthquakes", async (_req, res) => {
  try {
    const { data, ...meta } = await cached("quakes", 5 * 60e3, async () => {
      const g = await fetchJSON("https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson");
      return (g.features || []).map((f) => ({
        id: f.id, mag: f.properties.mag, place: f.properties.place,
        time: f.properties.time, tsunami: !!f.properties.tsunami, url: f.properties.url,
        lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], depthKm: f.geometry.coordinates[2],
      })).sort((a, b) => b.mag - a.mag);
    });
    ok(res, { source: "USGS", count: data.length, earthquakes: data }, meta);
  } catch (e) { fail(res, e, "USGS"); }
});

// Flights — OpenSky Network public states (anonymous, rate-limited upstream;
// we cache 60s and cap payload for map performance)
app.get("/api/flights", async (req, res) => {
  const limit = Math.min(1500, Math.max(50, parseInt(req.query.limit) || 600));
  try {
    const { data, ...meta } = await cached("flights", 60e3, async () => {
      const j = await fetchJSON("https://opensky-network.org/api/states/all", 12000);
      return (j.states || [])
        .filter((s) => s[5] != null && s[6] != null && !s[8]) // airborne with position
        .map((s) => ({
          icao24: s[0], callsign: (s[1] || "").trim(), country: s[2],
          lon: s[5], lat: s[6], altitudeM: s[7], velocityMs: s[9], heading: s[10], verticalRate: s[11],
        }));
    });
    // stride-sample so the subset is geographically spread, not one region
    const step = Math.max(1, Math.floor(data.length / limit));
    const sample = data.filter((_, i) => i % step === 0).slice(0, limit);
    ok(res, { source: "OpenSky Network (public, anonymous)", totalAirborne: data.length, count: sample.length, flights: sample }, meta);
  } catch (e) { fail(res, e, "OpenSky"); }
});

// ISS — wheretheiss.at public API
app.get("/api/iss", async (_req, res) => {
  try {
    const { data, ...meta } = await cached("iss", 10e3, async () => {
      const j = await fetchJSON("https://api.wheretheiss.at/v1/satellites/25544");
      return { name: j.name, lat: j.latitude, lon: j.longitude, altitudeKm: j.altitude, velocityKmh: j.velocity, visibility: j.visibility, footprintKm: j.footprint };
    });
    ok(res, { source: "wheretheiss.at", iss: data }, meta);
  } catch (e) { fail(res, e, "ISS"); }
});

// Weather — Open-Meteo public forecast (no key). /api/weather?lat=12.97&lon=77.59&name=Bengaluru
app.get("/api/weather", async (req, res) => {
  const lat = parseFloat(req.query.lat), lon = parseFloat(req.query.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)
    return res.status(400).json({ ok: false, error: "Provide valid ?lat=&lon=" });
  const key = `wx:${lat.toFixed(2)},${lon.toFixed(2)}`;
  try {
    const { data, ...meta } = await cached(key, 15 * 60e3, async () => {
      const u = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
        "&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m" +
        "&hourly=temperature_2m,precipitation_probability&forecast_days=1&timezone=auto";
      const j = await fetchJSON(u);
      return { lat, lon, timezone: j.timezone, current: j.current, units: j.current_units,
               nextHours: (j.hourly?.time || []).slice(0, 12).map((t, i) => ({ time: t, tempC: j.hourly.temperature_2m[i], rainProb: j.hourly.precipitation_probability[i] })) };
    });
    ok(res, { source: "Open-Meteo", name: req.query.name || null, weather: data }, meta);
  } catch (e) { fail(res, e, "Open-Meteo"); }
});

// Curated major cities (for weather pins + Dalli fly-to)
const CITIES = [
  ["Bengaluru", 12.97, 77.59], ["Mumbai", 19.08, 72.88], ["Delhi", 28.61, 77.21], ["Chennai", 13.08, 80.27],
  ["Kolkata", 22.57, 88.36], ["Hyderabad", 17.39, 78.49], ["Kathmandu", 27.71, 85.32], ["Singapore", 1.35, 103.82],
  ["Tokyo", 35.68, 139.69], ["Sydney", -33.87, 151.21], ["Dubai", 25.20, 55.27], ["London", 51.51, -0.13],
  ["Paris", 48.86, 2.35], ["Berlin", 52.52, 13.41], ["New York", 40.71, -74.01], ["San Francisco", 37.77, -122.42],
  ["Toronto", 43.65, -79.38], ["São Paulo", -23.55, -46.63], ["Cairo", 30.04, 31.24], ["Nairobi", -1.29, 36.82],
  ["Moscow", 55.76, 37.62], ["Beijing", 39.90, 116.40], ["Seoul", 37.57, 126.98], ["Jakarta", -6.21, 106.85],
].map(([name, lat, lon]) => ({ name, lat, lon }));
app.get("/api/cities", (_req, res) => ok(res, { count: CITIES.length, cities: CITIES }));

// Public cameras — curated LINKS to legally-public webcam pages only.
// We never embed or access private/non-public camera feeds.
const CAMERAS = [
  { name: "ISS Live (NASA)", lat: 0, lon: 0, kind: "space", url: "https://www.nasa.gov/live/", note: "NASA public live stream" },
  { name: "Times Square, New York", lat: 40.758, lon: -73.9855, kind: "city", url: "https://www.earthcam.com/usa/newyork/timessquare/", note: "EarthCam public webcam" },
  { name: "Abbey Road, London", lat: 51.532, lon: -0.177, kind: "city", url: "https://www.abbeyroad.com/crossing", note: "Abbey Road Studios public crossing cam" },
  { name: "Shibuya Crossing, Tokyo", lat: 35.6595, lon: 139.7005, kind: "city", url: "https://www.youtube.com/results?search_query=shibuya+crossing+live+camera", note: "Public live streams" },
  { name: "Windy Webcams — World", lat: 20, lon: 0, kind: "network", url: "https://www.windy.com/webcams", note: "Public webcam network map" },
  { name: "Bengaluru Traffic (public info)", lat: 12.97, lon: 77.59, kind: "traffic", url: "https://www.google.com/maps/@12.97,77.59,12z/data=!5m1!1e1", note: "Public traffic layer" },
  { name: "Niagara Falls", lat: 43.0962, lon: -79.0377, kind: "nature", url: "https://www.earthcam.com/world/canada/niagarafalls/", note: "EarthCam public webcam" },
  { name: "Venice Grand Canal", lat: 45.4408, lon: 12.3155, kind: "city", url: "https://www.earthcam.com/world/italy/venice/", note: "EarthCam public webcam" },
];
app.get("/api/cameras", (_req, res) => ok(res, { source: "Curated public webcam links", count: CAMERAS.length, cameras: CAMERAS }));

// Simulated cyber-threat arcs — DETERMINISTIC SIMULATION for visualisation.
// Clearly labelled; NOT real attack data.
const HUBS = CITIES.filter((_, i) => i % 2 === 0);
function seededRand(seed) { let s = seed; return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648); }
app.get("/api/threats", (_req, res) => {
  const hourSeed = Math.floor(Date.now() / 36e5);
  const rnd = seededRand(hourSeed * 7919 + 13);
  const types = ["DDoS (sim)", "Port scan (sim)", "Malware C2 (sim)", "Phishing wave (sim)", "Botnet probe (sim)"];
  const arcs = Array.from({ length: 28 }, () => {
    const a = HUBS[Math.floor(rnd() * HUBS.length)];
    let b = HUBS[Math.floor(rnd() * HUBS.length)]; if (b === a) b = HUBS[(HUBS.indexOf(a) + 3) % HUBS.length];
    return { from: { name: a.name, lat: a.lat, lon: a.lon }, to: { name: b.name, lat: b.lat, lon: b.lon },
             type: types[Math.floor(rnd() * types.length)], severity: 1 + Math.floor(rnd() * 5), simulated: true };
  });
  ok(res, { source: "SIMULATED — generated locally, not real threat intel", simulated: true, count: arcs.length, arcs });
});

// Layer catalogue — single source of truth the frontend + Dalli both read
app.get("/api/layers", (_req, res) => ok(res, { layers: [
  { id: "dark", name: "Dark Cyber Basemap", kind: "tiles", source: "CARTO / OpenStreetMap", public: true },
  { id: "satellite", name: "Satellite Imagery", kind: "tiles", source: "Esri World Imagery (public tiles)", public: true },
  { id: "nasa", name: "NASA True-Color (MODIS)", kind: "tiles", source: "NASA GIBS public WMTS", public: true },
  { id: "quakes", name: "Earthquakes M4.5+", kind: "data", source: "USGS public GeoJSON", endpoint: "/api/earthquakes", public: true },
  { id: "flights", name: "Live Flights", kind: "data", source: "OpenSky Network public", endpoint: "/api/flights", public: true },
  { id: "iss", name: "ISS Tracker", kind: "data", source: "wheretheiss.at public", endpoint: "/api/iss", public: true },
  { id: "weather", name: "City Weather", kind: "data", source: "Open-Meteo public", endpoint: "/api/weather", public: true },
  { id: "cameras", name: "Public Cameras (links)", kind: "data", source: "Curated public webcams", endpoint: "/api/cameras", public: true },
  { id: "threats", name: "Cyber Threat Arcs (SIMULATED)", kind: "data", source: "Local simulation", endpoint: "/api/threats", public: true, simulated: true },
]}));

app.get("/api/stats", (_req, res) => ok(res, {
  cache: [...cache.entries()].map(([k, v]) => ({ key: k, ageSec: Math.round((Date.now() - v.at) / 1000), ttlSec: v.ttl / 1000 })),
  note: "All upstream data is public; responses are cached + gzipped for efficiency.",
}));

app.use("/api", (_req, res) => res.status(404).json({ ok: false, error: "Unknown API route" }));
app.listen(PORT, () => console.log(`🛰️  CyberMap + Dalli → http://localhost:${PORT}`));
